-- Read only. No changes to payroll, paid totals, journals or attribution.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_tour_expenses(uuid,date,integer,uuid)'::regprocedure)
     IS DISTINCT FROM '1b8f9ef0e1723e0b2a513e3c83fb781ccf98aeef536a82e5e22cb6744071ce47'
 THEN RAISE EXCEPTION 'tour expense reader drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_tour_expenses(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE lo timestamptz; hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT (s.report->>'start')::timestamptz,(s.report->>'endExclusive')::timestamptz INTO STRICT lo,hi
 FROM public.assistant_owner_support_days s
 JOIN public.tournaments t ON t.club_id=s.club_id AND t.id=p_tour AND t.deleted_at IS NULL
 WHERE s.club_id=p_club AND s.business_day=p_day AND s.revision=p_revision
   AND EXISTS(SELECT FROM jsonb_each_text(s.report#>'{registrations,botTours}') b
     WHERE b.value=t.id::text AND (s.report#>'{registrations,bot}') ? b.key);
 IF lo IS NULL OR hi IS NULL OR hi<=lo OR hi>statement_timestamp() THEN RAISE no_data_found; END IF;
 WITH journal AS (
   SELECT e.id,e.category,e.amount_vnd,e.payment_status='paid' AS paid,e.incurred_at,e.adjusts_id,
     e.adjusts_id IS NULL OR EXISTS(SELECT FROM public.club_expenses prior
       WHERE prior.id=e.adjusts_id AND prior.club_id=p_club AND prior.tournament_id=p_tour
         AND prior.series_id IS NULL AND prior.id<>e.id) AS scoped
   FROM public.club_expenses e
   WHERE e.club_id=p_club AND e.tournament_id=p_tour AND e.series_id IS NULL
     AND e.incurred_at>=lo AND e.incurred_at<hi
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,'asOf',statement_timestamp(),
   'paid',CASE WHEN count(*)>0 THEN coalesce(sum(amount_vnd) FILTER(WHERE paid),0) END,
   'unpaid',CASE WHEN count(*)>0 THEN coalesce(sum(amount_vnd) FILTER(WHERE NOT paid),0) END,
   'rows',coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'category',category,
     'amount',amount_vnd,'paid',paid,'at',incurred_at,'adjusts',adjusts_id)) ORDER BY incurred_at,id),'[]'::jsonb))
 INTO result FROM journal HAVING count(*)=0 OR bool_and(scoped);
 IF result IS NULL THEN RAISE no_data_found; END IF;
 -- Every frozen interval must be covered. Never split a payment or sum per join row.
 WITH receipts AS (
   SELECT w.id,w.amount_vnd,w.paid_at,array_agg(DISTINCT ref.sid ORDER BY ref.sid) AS sessions
   FROM public.dealer_pt_wage_payments w
   JOIN public.dealers d ON d.id=w.dealer_id AND d.club_id=p_club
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
     AND w.paid_at>=lo AND w.paid_at<hi AND w.covered_to<=w.paid_at
   GROUP BY w.id
   HAVING bool_and((pay.valid AND ref.sid IS NOT NULL AND w.paid_at>=a.check_out_time
     AND a.status='checked_out' AND a.check_in_time>=lo AND a.check_out_time<=hi
     AND pay.paid_hours <@ work.worked_hours
     AND NOT EXISTS(SELECT FROM public.dealer_attendance other WHERE other.dealer_id=a.dealer_id
       AND other.id<>a.id AND other.status='checked_out' AND other.check_in_time<a.check_out_time
       AND other.check_out_time>a.check_in_time)
     AND NOT EXISTS(SELECT FROM public.dealer_assignment_corrections c WHERE a.id=ANY(c.affected_attendance_ids))) IS TRUE)
 ), segments AS MATERIALIZED (
   -- Only expand fully attributed, non-voided receipts from this same statement.
   SELECT r.id,w.dealer_id,(part->>'attendance_id')::uuid AS attendance,
     tstzrange((part->>'segment_start')::timestamptz,(part->>'segment_end')::timestamptz,'[)') AS span
   FROM receipts r JOIN public.dealer_pt_wage_payments w ON w.id=r.id AND w.club_id=p_club
   CROSS JOIN LATERAL jsonb_array_elements(w.accrual_policy_snapshot->'rate_segments') part
 ), monthly AS (
   -- Mirror the native PT guard's half-open Vietnam calendar interval.
   SELECT pp.id,pp.period_start,pp.period_end,pp.status,array_agg(DISTINCT s.id ORDER BY s.id) receipts
   FROM segments s JOIN public.dealer_payroll dp ON dp.club_id=p_club AND dp.dealer_id=s.dealer_id
   JOIN public.payroll_periods pp ON pp.id=dp.period_id AND pp.club_id=dp.club_id
   WHERE dp.employment_type='part_time' AND dp.status IS DISTINCT FROM 'excluded'
     AND lower(s.span)<((pp.period_end+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
     AND upper(s.span)>(pp.period_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
   GROUP BY pp.id
 ), pairs AS (
   SELECT DISTINCT a.id AS first_id,b.id AS second_id
   FROM segments a JOIN segments b ON a.dealer_id=b.dealer_id AND a.attendance=b.attendance
     AND a.id<b.id AND a.span && b.span
 )
 -- Keep each paid receipt once. Overlap is evidence for review, not a deduction.
 SELECT result||jsonb_build_object('ptOverlaps',
   coalesce((SELECT jsonb_agg(jsonb_build_array(first_id,second_id) ORDER BY first_id,second_id) FROM pairs),'[]'::jsonb),
   'ptMonths',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'from',period_start,'to',period_end,
     'status',status,'receipts',receipts) ORDER BY period_start,id) FROM monthly),'[]'::jsonb),
   'ptPaid',sum(amount_vnd),'ptReceipts',
   coalesce(jsonb_agg(jsonb_build_object('id',id,'sessions',sessions,'at',paid_at,'amount',amount_vnd)
     ORDER BY paid_at,id),'[]'::jsonb)) INTO result FROM receipts;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_expenses(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_expenses(uuid,date,integer,uuid) TO authenticated;
COMMIT;
