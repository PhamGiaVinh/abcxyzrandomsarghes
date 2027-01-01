-- Management attribution only. Use stored FT base and elapsed, verified attendance.
BEGIN;
CREATE FUNCTION public.assistant_day_base_pay(p_club uuid,p_day date,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE lo timestamptz; hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT (report->>'start')::timestamptz,(report->>'endExclusive')::timestamptz INTO STRICT lo,hi
 FROM public.assistant_owner_support_days WHERE club_id=p_club AND business_day=p_day AND revision=p_revision;
 IF lo IS NULL OR hi IS NULL OR NOT isfinite(lo) OR hi<=lo OR hi>statement_timestamp() THEN RAISE no_data_found; END IF;

 WITH periods AS (
   SELECT p.id,p.period_start,p.period_end,p.status,p.locked_at,
     p.period_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS start_at,
     (p.period_end+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS end_at
   FROM public.payroll_periods p WHERE p.club_id=p_club AND p.status IS DISTINCT FROM 'rejected'
 ), wages AS (
   SELECT w.id,w.dealer_id,w.base_salary_vnd::numeric AS base,w.total_shifts,w.total_hours,
     p.id AS period,p.period_start,p.period_end,p.start_at,p.end_at,p.locked_at,
     (p.status IN ('locked','payment_prepared','paid','reconciled') AND p.locked_at<=statement_timestamp()
       AND p.end_at<=statement_timestamp() AND w.status='pending' AND w.base_salary_vnd>=0
       AND w.calculated_at<=p.locked_at AND w.club_id=p_club AND d.id IS NOT NULL
       AND NOT EXISTS(SELECT FROM periods q WHERE q.id<>p.id AND q.start_at<p.end_at AND q.end_at>p.start_at)
       AND NOT EXISTS(SELECT FROM public.dealer_pt_wage_payments pt WHERE pt.club_id=p_club
         AND pt.dealer_id=w.dealer_id AND pt.voided_at IS NULL
         AND pt.covered_from<p.end_at AND pt.covered_to>p.start_at)) IS TRUE AS valid
   FROM periods p JOIN public.dealer_payroll w ON w.period_id=p.id
   LEFT JOIN public.dealers d ON d.id=w.dealer_id AND d.club_id=p_club
   WHERE w.club_id=p_club AND p.start_at<hi AND p.end_at>lo AND w.employment_type='full_time' AND w.status IS DISTINCT FROM 'excluded'
 ), shifts AS (
   SELECT w.id,a.id AS attendance,a.dealer_id,greatest(a.check_in_time,w.start_at) AS started,
     least(a.check_out_time,w.end_at) AS ended,
     (a.status='checked_out' AND a.check_in_time<a.check_out_time AND a.check_out_time<=w.locked_at
       AND a.check_in_time IS NOT NULL AND a.check_out_time IS NOT NULL AND a.updated_at<=w.locked_at
       AND NOT EXISTS(SELECT FROM public.dealer_assignment_corrections c WHERE a.id=ANY(c.affected_attendance_ids))) IS TRUE AS valid
   FROM wages w JOIN public.dealer_attendance a ON a.dealer_id=w.dealer_id
   WHERE a.status IN ('checked_in','checked_out') AND a.check_in_time<w.end_at
     AND (a.check_out_time IS NULL OR a.check_out_time>w.start_at)
 ), spans AS (
   SELECT s.*,extract(epoch FROM ended-started)*1000000 AS us,
     lag(ended) OVER(PARTITION BY id ORDER BY started,attendance) AS prior_end
   FROM shifts s
 ), clocked AS (
   SELECT s.*,sum(us) OVER(PARTITION BY id ORDER BY started,attendance ROWS UNBOUNDED PRECEDING)-us AS offset_us
   FROM spans s
 ), verified AS (
   SELECT w.id,w.base,w.period,w.period_start,w.period_end,sum(s.us) AS total_us
   FROM wages w JOIN clocked s ON s.id=w.id WHERE w.valid
   GROUP BY w.id,w.base,w.period,w.period_start,w.period_end,w.total_hours,w.total_shifts
   HAVING bool_and(s.valid AND (s.prior_end IS NULL OR s.prior_end<=s.started))
     AND count(*)=w.total_shifts AND sum(s.us)>0 AND round(sum(s.us)/3600000000,2)=w.total_hours
 ), daily AS (
   SELECT c.*,v.base,v.total_us,greatest(c.started,lo) AS a,least(c.ended,hi) AS b
   FROM verified v JOIN clocked c ON c.id=v.id WHERE c.started<hi AND c.ended>lo
 ), work AS (
   SELECT d.id,d.attendance,x.id AS assignment,x.table_session_id AS session,CASE WHEN s.session_type='tournament' THEN t.id END AS tour,
     greatest(d.a,x.assigned_at) AS a,least(d.b,x.released_at) AS b,
     (x.club_id=p_club AND x.dealer_id=d.dealer_id AND x.status='completed'
       AND x.assigned_at<x.released_at AND x.assigned_at>=att.check_in_time AND x.released_at<=att.check_out_time
       AND s.opened_at<=x.assigned_at AND s.closed_at>=x.released_at AND s.closed_at<=statement_timestamp()
       AND g.id IS NOT NULL AND (s.session_type<>'tournament' OR t.id IS NOT NULL)
       AND NOT EXISTS(SELECT FROM public.dealer_assignments y WHERE y.id<>x.id
         AND (y.dealer_id=x.dealer_id OR y.table_id=x.table_id OR y.attendance_id=x.attendance_id)
         AND y.assigned_at<x.released_at AND (y.released_at IS NULL OR y.released_at>x.assigned_at))
       AND NOT EXISTS(SELECT FROM public.table_sessions z WHERE z.game_table_id=s.game_table_id AND z.id<>s.id
         AND z.opened_at<x.released_at AND (z.closed_at IS NULL OR z.closed_at>x.assigned_at))) IS TRUE AS valid
   FROM daily d JOIN public.dealer_attendance att ON att.id=d.attendance
   JOIN public.dealer_assignments x ON x.attendance_id=d.attendance AND x.assigned_at<d.b
     AND (x.released_at IS NULL OR x.released_at>d.a)
   LEFT JOIN public.table_sessions s ON s.id=x.table_session_id AND s.club_id=p_club AND s.game_table_id=x.table_id
   LEFT JOIN public.game_tables g ON g.id=s.game_table_id AND g.club_id=p_club
   LEFT JOIN public.tournaments t ON t.id=s.tournament_id AND t.club_id=p_club AND t.deleted_at IS NULL
 ), intervals AS (
   SELECT d.id,d.attendance,d.a,d.b,NULL::uuid AS assignment,NULL::uuid AS session,NULL::uuid AS tour FROM daily d
   UNION ALL SELECT id,attendance,a,b,assignment,session,tour FROM work WHERE valid
 ), priced AS (
   -- Differences of cumulative integer quotients telescope across all day and table boundaries.
   SELECT i.*,extract(epoch FROM i.b-i.a)*1000000 AS us,
     div(d.base*(d.offset_us+extract(epoch FROM i.b-d.started)*1000000),d.total_us)
     -div(d.base*(d.offset_us+extract(epoch FROM i.a-d.started)*1000000),d.total_us) AS cost
   FROM intervals i JOIN daily d USING(id,attendance)
   WHERE NOT EXISTS(SELECT FROM work bad WHERE bad.id=i.id AND NOT bad.valid)
 ), lines AS (
   SELECT id,sum(cost) FILTER(WHERE assignment IS NULL) AS amount,
     sum(us) FILTER(WHERE assignment IS NULL) AS duration,
     coalesce(sum(cost) FILTER(WHERE assignment IS NOT NULL),0) AS assigned,
     coalesce(sum(us) FILTER(WHERE assignment IS NOT NULL),0) AS assigned_us,
     coalesce(jsonb_agg(jsonb_build_object('assignment',assignment,'session',session,'tour',tour,
       'us',us,'amount',cost) ORDER BY a,assignment) FILTER(WHERE assignment IS NOT NULL),'[]'::jsonb) AS items
   FROM priced GROUP BY id
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'asOf',statement_timestamp(),
   'pending',count(*) FILTER(WHERE v.id IS NULL OR (l.id IS NULL AND EXISTS(SELECT FROM daily d WHERE d.id=w.id))),
   'rows',coalesce(jsonb_agg(jsonb_build_object('payroll',w.id,'period',w.period,'from',w.period_start,'to',w.period_end,
     'base',w.base,'periodUs',v.total_us,'dayUs',l.duration,'dayAmount',l.amount,
     'unassignedUs',l.duration-l.assigned_us,'unassigned',l.amount-l.assigned,'items',l.items)
     ORDER BY w.period,w.id) FILTER(WHERE l.id IS NOT NULL),'[]'::jsonb))
 INTO result FROM wages w LEFT JOIN verified v ON v.id=w.id LEFT JOIN lines l ON l.id=w.id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_day_base_pay(uuid,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_day_base_pay(uuid,date,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
