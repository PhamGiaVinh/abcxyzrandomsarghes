-- Live, read-only journal scoped by a frozen owner report. No allocation or P&L.
BEGIN;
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
 -- Only one frozen pay segment, one completed assignment and a closed attendance.
 -- No proration, rate arithmetic, employee identity or netting against the journal.
 WITH receipts AS (
   SELECT w.id,w.amount_vnd,w.paid_at,x.table_session_id
   FROM public.dealer_pt_wage_payments w
   JOIN public.dealers d ON d.id=w.dealer_id AND d.club_id=p_club
   CROSS JOIN LATERAL (SELECT w.accrual_policy_snapshot->'rate_segments' AS parts) f
   JOIN public.dealer_attendance a ON a.id::text=f.parts#>>'{0,attendance_id}' AND a.dealer_id=d.id
   JOIN public.dealer_assignments x ON x.attendance_id=a.id AND x.dealer_id=d.id AND x.club_id=p_club
   JOIN public.table_sessions s ON s.id=x.table_session_id AND s.club_id=p_club AND s.game_table_id=x.table_id
     AND s.session_type='tournament' AND s.tournament_id=p_tour
   JOIN public.game_tables g ON g.id=s.game_table_id AND g.club_id=p_club
   CROSS JOIN LATERAL (SELECT
     CASE WHEN pg_input_is_valid(f.parts#>>'{0,segment_start}','timestamptz')
       THEN (f.parts#>>'{0,segment_start}')::timestamptz END AS started,
     CASE WHEN pg_input_is_valid(f.parts#>>'{0,segment_end}','timestamptz')
       THEN (f.parts#>>'{0,segment_end}')::timestamptz END AS ended) seg
   WHERE w.club_id=p_club AND w.voided_at IS NULL AND w.voided_by IS NULL
     AND w.paid_at>=lo AND w.paid_at<hi AND w.paid_at>=a.check_out_time
     AND f.parts=jsonb_build_array(f.parts->0)
     AND a.status='checked_out' AND a.check_in_time>=lo AND a.check_out_time<=hi
     AND x.status='completed' AND x.assigned_at>=a.check_in_time AND x.released_at<=a.check_out_time
     AND x.assigned_at>=s.opened_at AND x.released_at<=s.closed_at
     AND seg.started>=x.assigned_at AND seg.ended<=x.released_at AND seg.started<seg.ended
     AND seg.started>=w.covered_from AND seg.ended<=w.covered_to AND w.covered_to<=w.paid_at
     AND NOT EXISTS(SELECT FROM public.dealer_assignments other WHERE other.attendance_id=a.id AND other.id<>x.id)
     AND NOT EXISTS(SELECT FROM public.dealer_assignment_corrections c WHERE a.id=ANY(c.affected_attendance_ids))
 )
 SELECT result||jsonb_build_object('ptPaid',sum(amount_vnd),'ptReceipts',
   coalesce(jsonb_agg(jsonb_build_object('id',id,'session',table_session_id,'at',paid_at,'amount',amount_vnd)
     ORDER BY paid_at,id),'[]'::jsonb)) INTO result FROM receipts;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_expenses(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_expenses(uuid,date,integer,uuid) TO authenticated;
COMMIT;
