-- Add two TEST receipts with adjacent paid intervals. Each overlaps the original,
-- one in multiple segments. Neither amount equals the other or the original.
BEGIN;
DO $$
DECLARE w public.dealer_pt_wage_payments; parts jsonb; journal jsonb; tour uuid; d date;
 p uuid:=gen_random_uuid(); month_start date;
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
 month_start:=date_trunc('month',w.covered_from AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
 INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status,locked_at)
 SELECT gen_random_uuid(),w.club_id,extract(year FROM dt),extract(month FROM dt),dt,
   (dt+interval '1 month - 1 day')::date,'locked',now()
 FROM (SELECT (month_start+interval '2 months')::date dt) x RETURNING id INTO p;
 INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,net_pay_vnd)
 VALUES(w.dealer_id,w.club_id,p,'part_time',90000);
 p:=gen_random_uuid();
 INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status,locked_at)
 VALUES(p,w.club_id,extract(year FROM month_start),extract(month FROM month_start),month_start,
   (month_start+interval '1 month - 1 day')::date,'locked',now());
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
   INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,net_pay_vnd)
   VALUES(w.dealer_id,w.club_id,p,'full_time',213003);
   SET LOCAL ROLE authenticated;
   IF public.assistant_tour_expense_groups(w.club_id,d,1,tour)->'ptMonths' IS DISTINCT FROM '[]'::jsonb
     THEN RAISE EXCEPTION 'unrelated payroll attributed'; END IF;
   RAISE SQLSTATE 'Z0081';
 EXCEPTION WHEN SQLSTATE 'Z0081' THEN NULL;
 END;
 INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,net_pay_vnd)
 VALUES(w.dealer_id,w.club_id,p,'part_time',213003);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 journal:=public.assistant_tour_expense_groups(w.club_id,d,1,tour);
 IF journal->>'ptPaid' IS DISTINCT FROM '213003' OR jsonb_array_length(journal->'ptReceipts') IS DISTINCT FROM 3
   OR jsonb_array_length(journal->'ptMonths') IS DISTINCT FROM 1
   OR journal#>>'{ptMonths,0,id}' IS DISTINCT FROM p::text
   OR journal#>>'{ptMonths,0,status}' IS DISTINCT FROM 'locked'
   OR journal#>'{ptMonths,0,receipts}' IS DISTINCT FROM
     (SELECT jsonb_agg(r->>'id' ORDER BY (r->>'id')::uuid) FROM jsonb_array_elements(journal->'ptReceipts') r)
   OR jsonb_array_length(journal->'ptOverlaps') IS DISTINCT FROM 2
   OR EXISTS(SELECT FROM jsonb_array_elements(journal->'ptOverlaps') pair WHERE NOT pair ? w.id::text)
   OR journal::text LIKE '%'||w.dealer_id::text||'%' OR journal::text LIKE '%attendance_id%'
   OR journal IS DISTINCT FROM public.assistant_tour_expense_groups(w.club_id,d,1,tour)
 THEN RAISE EXCEPTION 'PT conflict attribution or replay'; END IF;
END $$;
COMMIT;
