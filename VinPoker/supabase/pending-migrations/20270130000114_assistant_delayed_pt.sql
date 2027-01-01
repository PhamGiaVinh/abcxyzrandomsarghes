-- Owner only. Combine verified base allocations with whole paid PT receipts.
-- No inference from the rate or amount. Never allocate idle time or write payroll.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
   FROM pg_proc WHERE oid='public.assistant_tour_dealer_days(uuid,date,integer,uuid)'::regprocedure)
   IS DISTINCT FROM '840f3137a6d07d85d720e2e172dff003fe588eb1faf76a633c62464392de1d19'
 THEN RAISE EXCEPTION 'dealer day reader drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_tour_dealer_days(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE base jsonb; result jsonb; hi timestamptz;
BEGIN
 -- Reuse the Owner, club, frozen registration and revision checks.
 base:=public.assistant_tour_base_days(p_club,p_day,p_revision,p_tour);
 hi:=(base->>'endExclusive')::timestamptz;
 WITH days AS (
   SELECT (d->>'day')::date AS day,(d->>'revision')::integer AS rev,d->'items' AS items,
     (d->>'start')::timestamptz AS lo,(d->>'endExclusive')::timestamptz AS stop_at
   FROM jsonb_array_elements(base->'days') d
 ), monthly AS (
   SELECT (i->>'assignment')::uuid AS assignment,(i->>'amount')::numeric AS amount
   FROM days CROSS JOIN LATERAL jsonb_array_elements(items) i
 ), windows AS (
   -- All attendance must fit a continuous union of non-overlapping frozen windows.
   SELECT range_agg(tstzrange(lo,stop_at,'[)')) AS spans FROM days
   HAVING NOT EXISTS(SELECT FROM days a JOIN days b ON a.day<b.day AND a.stop_at>b.lo)
 ), revisions AS (
   -- Keep the selected revision at the cutoff and the newest prior report per day.
   SELECT DISTINCT ON (business_day) business_day AS day,revision AS rev,report,
     (report->>'start')::timestamptz AS lo,(report->>'endExclusive')::timestamptz AS stop_at
   FROM public.assistant_owner_support_days
   WHERE club_id=p_club AND business_day>=(SELECT min(day) FROM days)
     AND (business_day<p_day OR (business_day=p_day AND revision=p_revision))
   ORDER BY business_day,revision DESC
 ), payable AS MATERIALIZED (
   -- A payment-only day is eligible only under the same frozen tournament link.
   SELECT s.* FROM revisions s
   WHERE s.lo<s.stop_at AND s.stop_at<=hi
     AND NOT EXISTS(SELECT FROM revisions other WHERE other.day<>s.day
       AND other.lo<s.stop_at AND other.stop_at>s.lo)
     AND EXISTS(SELECT FROM jsonb_each_text(s.report#>'{registrations,botTours}') b
       WHERE b.value=p_tour::text AND (s.report#>'{registrations,bot}') ? b.key)
 ), receipts AS MATERIALIZED (
   -- Apply the 081 shift checks to the entire attendance, grouping once by payment.
   SELECT p.day,p.rev,w.id,jsonb_build_object('id',w.id,'amount',w.amount_vnd,'at',w.paid_at,
     'sessions',array_agg(DISTINCT ref.sid ORDER BY ref.sid)) AS r
   FROM public.dealer_pt_wage_payments w
   JOIN public.dealers d ON d.id=w.dealer_id AND d.club_id=p_club
   JOIN payable p ON w.paid_at>=p.lo AND w.paid_at<p.stop_at
   CROSS JOIN LATERAL (SELECT w.accrual_policy_snapshot->'rate_segments' AS parts) f
   CROSS JOIN LATERAL (
     SELECT attendance,bool_and((started<ended AND started>=w.covered_from
         AND ended<=w.covered_to AND (prior_end IS NULL OR prior_end<=started)) IS TRUE) AS valid,
       range_agg(CASE WHEN started<ended THEN tstzrange(started,ended) END) AS paid_hours
     FROM (
       SELECT z.*,lag(ended) OVER(ORDER BY started,ended) AS prior_end
       FROM (
         SELECT r->>'attendance_id' AS attendance,
           CASE WHEN pg_input_is_valid(r->>'segment_start','timestamptz')
             THEN (r->>'segment_start')::timestamptz END AS started,
           CASE WHEN pg_input_is_valid(r->>'segment_end','timestamptz')
             THEN (r->>'segment_end')::timestamptz END AS ended
         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.parts)='array' THEN f.parts END) r
       ) z
     ) intervals
     GROUP BY attendance
   ) pay
   -- Preserve missing and invalid shifts through the final all-or-nothing check.
   LEFT JOIN public.dealer_attendance a ON a.id=CASE WHEN pg_input_is_valid(pay.attendance,'uuid')
     THEN pay.attendance::uuid END AND a.dealer_id=d.id
   LEFT JOIN LATERAL (
     SELECT array_agg(DISTINCT x.table_session_id ORDER BY x.table_session_id)
         FILTER(WHERE x.span && pay.paid_hours) AS sessions,
       range_agg(x.span) AS worked_hours
     FROM (
       SELECT da.*,lag(released_at) OVER(ORDER BY assigned_at,id) AS prior_release,
         CASE WHEN assigned_at<released_at THEN tstzrange(assigned_at,released_at) END AS span
       FROM public.dealer_assignments da WHERE da.attendance_id=a.id
     ) x
     LEFT JOIN public.table_sessions s ON s.id=x.table_session_id AND s.club_id=p_club AND s.game_table_id=x.table_id
     LEFT JOIN public.game_tables g ON g.id=s.game_table_id AND g.club_id=p_club
     HAVING bool_and((x.dealer_id=d.id AND x.club_id=p_club AND x.status='completed'
       AND s.session_type='tournament' AND s.tournament_id=p_tour AND g.id IS NOT NULL
       AND x.span IS NOT NULL AND (x.prior_release IS NULL OR x.prior_release<=x.assigned_at)
       AND x.assigned_at>=a.check_in_time AND x.released_at<=a.check_out_time
       AND x.assigned_at>=s.opened_at AND x.released_at<=s.closed_at) IS TRUE)
   ) work ON true
   LEFT JOIN LATERAL unnest(work.sessions) AS ref(sid) ON true
   WHERE w.club_id=p_club AND w.voided_at IS NULL AND w.voided_by IS NULL
     AND w.paid_at<hi AND w.covered_to<=w.paid_at
   GROUP BY w.id,p.day,p.rev
   HAVING bool_and((pay.valid AND ref.sid IS NOT NULL AND w.paid_at>=a.check_out_time
     AND a.status='checked_out' AND a.check_in_time<a.check_out_time AND a.check_out_time<=hi
     AND tstzrange(a.check_in_time,a.check_out_time,'[)') <@ (SELECT spans FROM windows)
     AND pay.paid_hours <@ work.worked_hours
     AND NOT EXISTS(SELECT FROM public.dealer_attendance other WHERE other.dealer_id=a.dealer_id
       AND other.id<>a.id AND other.status='checked_out' AND other.check_in_time<a.check_out_time
       AND other.check_out_time>a.check_in_time)
     AND NOT EXISTS(SELECT FROM public.dealer_assignment_corrections c WHERE a.id=ANY(c.affected_attendance_ids))) IS TRUE)
 ), segments AS (
   SELECT r.id,w.dealer_id,(part->>'attendance_id')::uuid AS attendance,
     tstzrange((part->>'segment_start')::timestamptz,(part->>'segment_end')::timestamptz,'[)') AS span
   FROM receipts r JOIN public.dealer_pt_wage_payments w ON w.id=r.id AND w.club_id=p_club
   CROSS JOIN LATERAL jsonb_array_elements(w.accrual_policy_snapshot->'rate_segments') part
   WHERE w.voided_at IS NULL AND w.voided_by IS NULL AND w.amount_vnd=(r.r->>'amount')::bigint
 ), pieces AS (
   SELECT s.id,x.id AS assignment,x.assigned_at,x.released_at,
     s.span * tstzrange(x.assigned_at,x.released_at,'[)') AS part
   FROM segments s JOIN public.dealer_assignments x ON x.club_id=p_club AND x.attendance_id=s.attendance
     AND x.dealer_id=s.dealer_id AND x.assigned_at<upper(s.span) AND x.released_at>lower(s.span)
   JOIN public.table_sessions t ON t.id=x.table_session_id AND t.club_id=p_club AND t.tournament_id=p_tour
   WHERE t.closed_at<=hi AND x.status='completed' AND x.released_at<=hi
     AND NOT EXISTS(SELECT FROM public.dealer_assignments y WHERE y.id<>x.id
       AND (y.dealer_id=x.dealer_id OR y.table_id=x.table_id)
       AND y.assigned_at<x.released_at AND (y.released_at IS NULL OR y.released_at>x.assigned_at))
 ), covered AS (
   SELECT assignment FROM pieces
   GROUP BY assignment,assigned_at,released_at
   HAVING range_agg(part)=tstzmultirange(tstzrange(assigned_at,released_at,'[)'))
      AND sum(upper(part)-lower(part))=released_at-assigned_at
 ), display_days AS (
   SELECT entry FROM jsonb_array_elements(base->'days') entry
   UNION ALL
   -- Keep a receipt under its payment date. Never invent a shift or move a wage.
   SELECT jsonb_build_object('day',p.day,'revision',p.rev,'start',p.lo,'endExclusive',p.stop_at,
     'pending',0,'items','[]'::jsonb)
   FROM payable p WHERE EXISTS(SELECT FROM receipts r WHERE r.day=p.day)
     AND NOT EXISTS(SELECT FROM days d WHERE d.day=p.day)
 ), totals AS (
   SELECT (SELECT sum(amount) FROM monthly) AS salary,
     (SELECT sum((r->>'amount')::numeric) FROM receipts) AS pt,
     (SELECT count(*) FROM covered) AS paid_count,
     (EXISTS(SELECT FROM segments a JOIN segments b ON a.id<b.id AND a.dealer_id=b.dealer_id
        AND a.attendance=b.attendance AND a.span && b.span)
      OR EXISTS(SELECT FROM segments s JOIN public.dealer_payroll dp ON dp.club_id=p_club AND dp.dealer_id=s.dealer_id
        JOIN public.payroll_periods pp ON pp.id=dp.period_id AND pp.club_id=dp.club_id
        WHERE dp.employment_type='part_time' AND dp.status IS DISTINCT FROM 'excluded'
          AND lower(s.span)<((pp.period_end+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
          AND upper(s.span)>(pp.period_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))) AS conflict
 )
 SELECT jsonb_build_object('base',jsonb_set(base,'{days}',
   coalesce((SELECT jsonb_agg(entry ORDER BY entry->>'day') FROM display_days),'[]'::jsonb)),'partTimeAssignments',paid_count,'conflict',conflict,
   'receipts',coalesce((SELECT jsonb_agg(r.r||jsonb_build_object('day',r.day,'revision',r.rev,
     'assignments',coalesce((SELECT jsonb_agg(DISTINCT p.assignment ORDER BY p.assignment) FROM pieces p WHERE p.id=r.id),'[]'::jsonb))
     ORDER BY r.day,r.id) FROM receipts r),'[]'::jsonb),
   'subtotal',CASE WHEN NOT conflict AND base->>'pendingDays'='0' AND (base->>'assignments')::bigint>0
     AND (base->>'verified')::bigint+paid_count=(base->>'assignments')::bigint
     AND (SELECT count(DISTINCT assignment) FROM monthly)=(base->>'verified')::bigint
     AND NOT EXISTS(SELECT FROM monthly JOIN pieces USING(assignment))
     AND NOT EXISTS(SELECT FROM pieces LEFT JOIN covered USING(assignment) WHERE covered.assignment IS NULL)
     AND (SELECT count(*) FROM receipts)=(SELECT count(DISTINCT id) FROM pieces)
     THEN (coalesce(salary,0)+coalesce(pt,0))::text END)
 INTO result FROM totals;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_dealer_days(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_dealer_days(uuid,date,integer,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
