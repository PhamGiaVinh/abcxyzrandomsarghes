-- Add two TEST receipts with adjacent paid intervals. Each overlaps the original,
-- one in multiple segments. Neither amount equals the other or the original.
BEGIN;
DO $$
DECLARE w public.dealer_pt_wage_payments; parts jsonb; journal jsonb; tour uuid; d date;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet THEN RAISE EXCEPTION 'isolated fixture required'; END IF;
 SELECT * INTO STRICT w FROM public.dealer_pt_wage_payments WHERE idempotency_key='test-pt-0'
   AND club_id='92000000-0000-4000-8000-000000000001';
 parts:=w.accrual_policy_snapshot->'rate_segments';
 SELECT tournament_id INTO STRICT tour FROM public.tournament_registrations
   WHERE club_id=w.club_id AND reference_code='TESTFEE0';
 SELECT business_day INTO STRICT d FROM public.assistant_owner_support_days
   WHERE club_id=w.club_id AND revision=1 AND w.paid_at>=(report->>'start')::timestamptz
     AND w.paid_at<(report->>'endExclusive')::timestamptz;
 INSERT INTO public.dealer_pt_wage_payments(dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
    covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,accrual_policy_snapshot)
 SELECT w.dealer_id,w.club_id,71000+n,55,w.hourly_rate_vnd_snapshot,w.covered_from,w.covered_to,
   w.paid_at,w.paid_by,w.created_by,'test-pair-'||n,jsonb_build_object('rate_segments',
     CASE n WHEN 1 THEN jsonb_build_array(parts->1,parts->2) ELSE jsonb_build_array(parts->0) END)
 FROM generate_series(1,2) n;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 journal:=public.assistant_tour_expense_groups(w.club_id,d,1,tour);
 IF journal->>'ptPaid' IS DISTINCT FROM '213003' OR jsonb_array_length(journal->'ptReceipts') IS DISTINCT FROM 3
   OR jsonb_array_length(journal->'ptOverlaps') IS DISTINCT FROM 2
   OR EXISTS(SELECT FROM jsonb_array_elements(journal->'ptOverlaps') pair WHERE NOT pair ? w.id::text)
   OR journal::text LIKE '%'||w.dealer_id::text||'%' OR journal::text LIKE '%attendance_id%'
   OR journal IS DISTINCT FROM public.assistant_tour_expense_groups(w.club_id,d,1,tour)
 THEN RAISE EXCEPTION 'PT conflict attribution or replay'; END IF;
END $$;
COMMIT;
