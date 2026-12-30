-- Validate the real scheduled row and a reversible correction before HTTP reads.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; first_report jsonb;
 req uuid:=gen_random_uuid(); corrected jsonb; v2 jsonb;
BEGIN
 SELECT business_day,digest_v2 INTO STRICT d,first_report FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND digest_v2 IS NOT NULL;
 IF first_report#>'{content_payload,metrics,dealer_payroll_outstanding_vnd}' IS DISTINCT FROM '{"state":"AVAILABLE","value":450000}'::jsonb
   OR first_report::text LIKE '%TEST private dealer%' OR first_report::text LIKE '%PAYROLL_AMOUNT_UNAVAILABLE%'
 THEN RAISE EXCEPTION 'scheduled payroll drift'; END IF;
 IF first_report#>>'{content_payload,metrics,payout_outstanding_vnd,value}' IS DISTINCT FROM '400000'
   OR NOT (first_report#>'{content_payload,warning_codes}' ? 'PAYOUT_OUTSTANDING')
 THEN RAISE EXCEPTION 'scheduled payout'; END IF;
 UPDATE public.tournament_prize_payments SET prize_amount=600001 WHERE club_id=a AND status='paid';
 IF public.assistant_digest_payout_due(a) IS NOT NULL THEN RAISE EXCEPTION 'overpayment masked'; END IF;
 UPDATE public.tournament_prize_payments SET prize_amount=600000 WHERE club_id=a AND status='paid';
 UPDATE public.tournament_prize_payments SET status='paid' WHERE club_id=a AND status='returned';
 IF public.assistant_digest_payout_due(a) IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'paid payout remains'; END IF;
 UPDATE public.payment_records SET total_net_vnd=449999 WHERE club_id=a;
 IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'unmatched payout'; END IF;
 UPDATE public.payment_records SET total_net_vnd=450000,dealer_count=2 WHERE club_id=a;
 IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'dealer count drift'; END IF;
 UPDATE public.payment_records SET dealer_count=1,status='paid',paid_at=now() WHERE club_id=a;
 UPDATE public.payroll_periods SET status='paid',paid_at=now() WHERE club_id=a;
 IF public.assistant_digest_dealer_due(a) IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'paid period counted'; END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','service_role','authenticated']) role_name
   WHERE has_function_privilege(role_name,'public.assistant_digest_metrics_v2(uuid,timestamptz,timestamptz)','EXECUTE')
   OR has_table_privilege(role_name,'public.assistant_owner_support_days','SELECT'))
 THEN RAISE EXCEPTION 'unexpected raw V2 access'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
   PERFORM public.assistant_owner_digest_v2(a,d);
   RAISE EXCEPTION 'cashier read V2';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_digest_v2(a,d,1) IS DISTINCT FROM first_report
   OR public.assistant_owner_digest_v2(a,d,2) IS NOT NULL
   OR public.get_latest_owner_daily_digest_artifact(a,d)#>>'{content_payload,metrics,registrations}' IS DISTINCT FROM '137'
 THEN RAISE EXCEPTION 'version drift'; END IF;
 corrected:=public.assistant_correct_support_day(a,d,1,req,'source_fix');
 v2:=public.assistant_owner_digest_v2(a,d);
 IF v2 IS NULL OR v2->>'snapshot_version' IS DISTINCT FROM '2'
   OR v2#>>'{content_payload,metrics,payout_outstanding_vnd,value}' IS DISTINCT FROM '0'
   OR v2#>'{content_payload,warning_codes}' ? 'PAYOUT_OUTSTANDING'
   OR v2#>>'{content_payload,metrics,dealer_payroll_outstanding_vnd,value}' IS DISTINCT FROM '0'
   OR v2->>'artifact_id'=first_report->>'artifact_id'
   OR v2->>'source_as_of' IS DISTINCT FROM corrected#>>'{crmSource,readAt}'
   OR public.assistant_correct_support_day(a,d,1,req,'source_fix') IS DISTINCT FROM corrected
   OR public.assistant_owner_digest_v2(a,d) IS DISTINCT FROM v2
   OR public.assistant_owner_digest_v2(a,d,1) IS DISTINCT FROM first_report
 THEN RAISE EXCEPTION 'correction, retry or prior V2 drift'; END IF;
 PERFORM public.assistant_daily_schedule(a,false);
 IF public.assistant_owner_digest_v2(a,d) IS NOT NULL THEN RAISE EXCEPTION 'disabled V2 read'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS V2 scheduled capture, cashier exclusion, V1 coexistence, historical correction replay and disable';
