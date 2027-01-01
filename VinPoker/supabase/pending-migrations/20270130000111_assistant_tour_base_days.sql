-- Reconcile the base wages of this tournament through one frozen Owner cutoff.
-- No payroll or journal writes. Keep unassigned time at club-day level.
BEGIN;
CREATE FUNCTION public.assistant_tour_base_days(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT (s.report->>'endExclusive')::timestamptz INTO STRICT hi
 FROM public.assistant_owner_support_days s
 JOIN public.tournaments t ON t.club_id=s.club_id AND t.id=p_tour AND t.deleted_at IS NULL
 WHERE s.club_id=p_club AND s.business_day=p_day AND s.revision=p_revision
   AND EXISTS(SELECT FROM jsonb_each_text(s.report#>'{registrations,botTours}') b
     WHERE b.value=t.id::text AND (s.report#>'{registrations,bot}') ? b.key);
 IF hi IS NULL OR NOT isfinite(hi) OR hi>statement_timestamp() THEN RAISE no_data_found; END IF;

 WITH assignments AS MATERIALIZED (
   SELECT x.id,s.id AS session,x.assigned_at AS a,least(x.released_at,hi) AS b,
     (x.club_id=p_club AND x.status='completed' AND x.released_at IS NOT NULL
       AND x.released_at>x.assigned_at AND x.released_at<=hi AND s.closed_at IS NOT NULL
       AND s.closed_at<=hi) IS TRUE AS valid
   FROM public.table_sessions s JOIN public.dealer_assignments x ON x.table_session_id=s.id
   WHERE s.club_id=p_club AND x.club_id=p_club AND s.tournament_id=p_tour AND s.session_type='tournament' AND x.assigned_at<hi
 ), snapshots AS (
   SELECT DISTINCT ON (business_day) business_day AS day,revision,
     (report->>'start')::timestamptz AS lo,(report->>'endExclusive')::timestamptz AS stop_at
   FROM public.assistant_owner_support_days WHERE club_id=p_club
     AND (business_day<p_day OR (business_day=p_day AND revision=p_revision))
   ORDER BY business_day,revision DESC
 ), days AS MATERIALIZED (
   SELECT d.*,public.assistant_day_base_pay(p_club,d.day,d.revision) AS pay
   FROM snapshots d WHERE d.stop_at<=hi AND d.lo<d.stop_at
     AND EXISTS(SELECT FROM assignments a WHERE a.a<d.stop_at AND a.b>d.lo)
 ), pieces AS (
   SELECT a.id,a.session,d.day,greatest(a.a,d.lo) AS a,least(a.b,d.stop_at) AS b
   FROM assignments a JOIN days d ON a.a<d.stop_at AND a.b>d.lo
 ), expected AS (
   SELECT p.*,lag(b) OVER(PARTITION BY id ORDER BY a,day) AS prior FROM pieces p
 ), actual AS (
   SELECT d.day,(i->>'assignment')::uuid AS id,(i->>'session')::uuid AS session,
     w->>'payroll' AS payroll,w->>'period' AS period,(i->>'us')::numeric AS us,(i->>'amount')::numeric AS amount
   FROM days d CROSS JOIN LATERAL jsonb_array_elements(d.pay->'rows') w
   CROSS JOIN LATERAL jsonb_array_elements(w->'items') i WHERE i->>'tour'=p_tour::text
 ), verified AS (
   SELECT a.id FROM assignments a LEFT JOIN expected e ON e.id=a.id
   LEFT JOIN actual v ON v.day=e.day AND v.id=e.id AND v.session=e.session
   WHERE a.valid GROUP BY a.id,a.a,a.b
   HAVING min(e.a)=a.a AND max(e.b)=a.b AND bool_and((e.prior IS NULL OR e.prior=e.a)
     AND v.id IS NOT NULL AND v.us=extract(epoch FROM e.b-e.a)*1000000)
     AND sum(v.us)=extract(epoch FROM a.b-a.a)*1000000
 ), totals AS (
   SELECT (SELECT count(*) FROM assignments) AS n,(SELECT count(*) FROM verified) AS checked,
     (SELECT count(*) FROM days WHERE pay->>'pending' IS DISTINCT FROM '0') AS pending
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,'endExclusive',hi,
   'asOf',statement_timestamp(),'assignments',n,'verified',checked,'pendingDays',pending,
   'amount',CASE WHEN n=checked AND n>0 AND pending=0 THEN (SELECT sum(amount)::text FROM actual) END,
   'days',coalesce((SELECT jsonb_agg(jsonb_build_object('day',day,'revision',revision,'start',lo,'endExclusive',stop_at,
     'pending',pay->'pending','items',coalesce((SELECT jsonb_agg(jsonb_build_object('assignment',v.id,
       'session',v.session,'period',v.period,'payroll',v.payroll,'us',v.us,'amount',v.amount)
       ORDER BY v.id,v.payroll) FROM actual v WHERE v.day=d.day),'[]'::jsonb)) ORDER BY day) FROM days d),'[]'::jsonb))
 INTO result FROM totals;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_base_days(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_base_days(uuid,date,integer,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
