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
 IF public.assistant_digest_payroll_sources(a) IS NOT NULL THEN RAISE EXCEPTION 'partial payroll sources'; END IF;
 UPDATE public.payment_records SET total_net_vnd=450000,dealer_count=2 WHERE club_id=a;
 IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'dealer count drift'; END IF;
 -- A terminal status alone cannot prove that no wages remain outstanding.
 DECLARE payer uuid:='91000000-0000-4000-8000-000000000001';
   reviewer uuid:='91000000-0000-4000-8000-000000000002';
   stage text;
 BEGIN
   UPDATE public.payment_records SET dealer_count=1,status='paid',paid_at=now(),paid_by=payer,
     payment_ref='TEST-PAID-01' WHERE club_id=a;
   UPDATE public.payroll_periods SET status='paid',paid_at=now(),paid_by=payer WHERE club_id=a;
   BEGIN
   FOREACH stage IN ARRAY ARRAY['paid','reconciled'] LOOP
     IF stage='reconciled' THEN
       UPDATE public.payment_records SET status=stage,reconciled_by=reviewer,reconciled_at=now() WHERE club_id=a;
       UPDATE public.payroll_periods SET status=stage,reconciled_by=reviewer,reconciled_at=now() WHERE club_id=a;
     END IF;
     IF public.assistant_digest_dealer_due(a) IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'valid %',stage; END IF;
     BEGIN
       UPDATE public.payment_records SET total_net_vnd=449999 WHERE club_id=a;
       IF public.assistant_digest_payroll_sources(a) IS NOT NULL THEN RAISE EXCEPTION 'amount drift %',stage; END IF;
       SET LOCAL ROLE authenticated;
       PERFORM set_config('request.jwt.claim.sub',payer::text,true);
       PERFORM public.assistant_correct_support_day(a,d,1,gen_random_uuid(),'source_fix');
       v2:=public.assistant_owner_digest_v2(a,d,2);
       IF v2#>>'{content_payload,metrics,dealer_payroll_outstanding_vnd,state}' IS DISTINCT FROM 'UNAVAILABLE'
          OR NOT coalesce(v2#>'{content_payload,warning_codes}' ? 'PAYROLL_AMOUNT_UNAVAILABLE',false)
          OR public.assistant_owner_payroll_sources(a,d,2) IS NOT NULL
          OR public.assistant_owner_digest_v2(a,d,1) IS DISTINCT FROM first_report
       THEN RAISE EXCEPTION 'conflicting % leaked a total or changed original',stage; END IF;
       RAISE SQLSTATE 'Z0080';
     EXCEPTION WHEN SQLSTATE 'Z0080' THEN NULL; END;
     BEGIN
       UPDATE public.payment_records SET dealer_count=2 WHERE club_id=a;
       IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'count drift %',stage; END IF;
       UPDATE public.payment_records SET dealer_count=1,paid_at=now()-interval '1 minute' WHERE club_id=a;
       IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'time drift %',stage; END IF;
       UPDATE public.payment_records SET paid_at=now(),paid_by=reviewer WHERE club_id=a;
       IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'payer drift %',stage; END IF;
       UPDATE public.payment_records SET paid_by=payer,payment_ref=' ' WHERE club_id=a;
       IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'blank payment ref %',stage; END IF;
       UPDATE public.payment_records SET payment_ref='TEST-PAID-01',reconciled_by=payer,reconciled_at=now() WHERE club_id=a;
       UPDATE public.payroll_periods SET reconciled_by=payer,reconciled_at=now() WHERE club_id=a;
       IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'self reconciliation %',stage; END IF;
       RAISE SQLSTATE 'Z0080';
     EXCEPTION WHEN SQLSTATE 'Z0080' THEN NULL; END;
   END LOOP;
   -- Roll back the simulated reconciliation for the original paid revision checks.
   RAISE SQLSTATE 'Z0081';
   EXCEPTION WHEN SQLSTATE 'Z0081' THEN NULL; END;
 END;
 IF public.assistant_digest_dealer_due(a) IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'paid period counted'; END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','service_role','authenticated']) role_name
   WHERE has_function_privilege(role_name,'public.assistant_digest_metrics_v2(uuid,timestamptz,timestamptz)','EXECUTE')
   OR has_function_privilege(role_name,'public.assistant_digest_payout_sources(uuid)','EXECUTE')
   OR has_function_privilege(role_name,'public.assistant_digest_payroll_sources(uuid)','EXECUTE')
   OR has_function_privilege(role_name,'public.assistant_digest_operating_projection(uuid,timestamptz,timestamptz)','EXECUTE')
   OR has_table_privilege(role_name,'public.assistant_owner_support_days','SELECT'))
 THEN RAISE EXCEPTION 'unexpected raw V2 access'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
   PERFORM public.assistant_owner_digest_v2(a,d);
   RAISE EXCEPTION 'cashier read V2';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.assistant_owner_payroll_sources(a,d,1);
   RAISE EXCEPTION 'cashier read payroll evidence';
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
 DECLARE prior jsonb:=public.assistant_owner_payroll_sources(a,d,1);
   current_rows jsonb:=public.assistant_owner_payroll_sources(a,d,2);
 BEGIN
   IF prior->'artifact' IS DISTINCT FROM first_report->'artifact_id'
     OR prior->>'total' IS DISTINCT FROM '450000' OR prior#>>'{rows,0,due}' IS DISTINCT FROM '450000'
     OR prior#>>'{rows,0,status}' IS DISTINCT FROM 'payment_prepared'
     OR prior#>>'{rows,0,receipt}' IS NULL OR prior::text LIKE '%dealer_id%' OR prior::text LIKE '%TEST private%'
     OR current_rows->'artifact' IS DISTINCT FROM v2->'artifact_id'
     OR current_rows#>>'{rows,0,receipt}' IS DISTINCT FROM prior#>>'{rows,0,receipt}'
     OR current_rows#>>'{rows,0,status}' IS DISTINCT FROM 'paid' OR current_rows->>'total' IS DISTINCT FROM '0'
     OR public.assistant_owner_payroll_sources(a,d,3) IS NOT NULL
   THEN RAISE EXCEPTION 'payroll evidence revision drift'; END IF;
 END;
 PERFORM public.assistant_daily_schedule(a,false);
 IF public.assistant_owner_operating_sources(a,d,1) IS NOT NULL THEN RAISE EXCEPTION 'disabled operations read'; END IF;
 IF public.assistant_owner_payroll_sources(a,d,1) IS NOT NULL THEN RAISE EXCEPTION 'disabled payroll read'; END IF;
 IF public.assistant_owner_payout_sources(a,d,1) IS NOT NULL THEN RAISE EXCEPTION 'disabled payout read'; END IF;
 IF public.assistant_owner_digest_v2(a,d) IS NOT NULL THEN RAISE EXCEPTION 'disabled V2 read'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS V2 scheduled capture, cashier exclusion, V1 coexistence, historical correction replay and disable';
SELECT 'PASS paid and reconciled payroll conflicts withheld in V2, old artifact retained';
SELECT 'PASS payroll evidence frozen at preparation, same receipt paid in revision two, cashier and disabled reads refused';

BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; p uuid:=gen_random_uuid(); evidence jsonb;
BEGIN
 INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status)
 VALUES(p,a,2026,10,'2026-10-01','2026-10-31','submitted');
 INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,net_pay_vnd)
 SELECT dealer_id,a,p,'full_time',100000 FROM public.dealer_payroll WHERE club_id=a LIMIT 1;
 evidence:=public.assistant_digest_payroll_sources(a);
 IF evidence->>'total' IS DISTINCT FROM '550000' OR jsonb_array_length(evidence->'rows') IS DISTINCT FROM 2
   OR evidence#>>'{rows,1,id}' IS DISTINCT FROM p::text OR evidence#>'{rows,1,receipt}' IS DISTINCT FROM 'null'::jsonb
   OR evidence#>>'{rows,1,due}' IS DISTINCT FROM '100000'
 THEN RAISE EXCEPTION 'submitted and prepared period rollup'; END IF;
 UPDATE public.payment_records SET total_net_vnd=449999 WHERE club_id=a;
 IF public.assistant_digest_payroll_sources(a) IS NOT NULL THEN RAISE EXCEPTION 'partial payroll after mismatch'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS two outstanding periods, pending approval without receipt and no partial total on mismatch';

-- A synthetic finalized source, not a simulation of tournament close or disbursement.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 actor uuid:='91000000-0000-4000-8000-000000000001';
 ev uuid:=gen_random_uuid(); tour uuid:=gen_random_uuid(); h text:=repeat('a',32);
 d date; original jsonb; revised jsonb; ledger jsonb;
BEGIN
 SELECT business_day,digest_v2 INTO STRICT d,original FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND digest_v2 IS NOT NULL;
 INSERT INTO public.tournament_events(id,club_id,name) VALUES(ev,a,'TEST multi-day');
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status,event_id,phase)
 VALUES(tour,a,'TEST final',now()-interval '12 days',150000,'finished',ev,'final');
 UPDATE public.tournament_events SET final_tournament_id=tour WHERE id=ev;
 INSERT INTO public.multi_day_payout_finalizations_v1(event_id,club_id,final_tournament_id,
   request_id,actor_id,request_hash,rules_version,funding_revision,qualification_revision,payout_input_hash,
   direct_pool_vnd,transfer_pool_vnd,fee_vnd,recorded_overlay_vnd,unpaid_obligation_vnd,
   club_retained_tie_vnd,unallocated_pool_vnd,obligations,tie_batches,source_snapshot,receipt)
 VALUES(ev,a,tour,gen_random_uuid(),actor,h,h,h,h,h,400000,300000,0,50000,750000,0,0,
   jsonb_build_array(jsonb_build_object('playerId',actor,'participationId',gen_random_uuid(),
     'totalVnd',750000,'paidVnd',0)),'[]','{}','{}');
 ledger:=private.multi_day_unified_obligation_accounting_v1(ev);
 IF ledger->>'liabilityBasis' IS DISTINCT FROM 'GLOBAL'
   OR ledger->>'unpaidObligationVnd' IS DISTINCT FROM '750000'
   OR public.assistant_digest_payout_due(a) IS DISTINCT FROM 1150000
   OR public.assistant_digest_payout_due(b) IS NOT NULL
 THEN RAISE EXCEPTION 'mixed ledger totals'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM public.assistant_correct_support_day(a,d,1,gen_random_uuid(),'source_fix');
 revised:=public.assistant_owner_digest_v2(a,d,2);
 IF revised#>'{content_payload,metrics,payout_outstanding_vnd}' IS DISTINCT FROM '{"state":"AVAILABLE","value":1150000}'::jsonb
   OR (revised#>'{content_payload,warning_codes}' ? 'PAYOUT_OUTSTANDING') IS NOT TRUE
   OR public.assistant_owner_digest_v2(a,d,1) IS DISTINCT FROM original
 THEN RAISE EXCEPTION 'mixed obligation snapshot'; END IF;
 DECLARE sources jsonb:=public.assistant_owner_payout_sources(a,d,2);
 BEGIN
   IF sources->'artifact' IS DISTINCT FROM revised->'artifact_id' OR sources->>'total' IS DISTINCT FROM '1150000'
     OR jsonb_array_length(sources->'rows') IS DISTINCT FROM 2
     OR (sources->'rows' @> jsonb_build_array(jsonb_build_object('basis','global','event',ev,'tour',tour,
       'overlay',50000,'due',750000))) IS NOT TRUE
     OR public.assistant_owner_payout_sources(a,d,1)->>'total' IS DISTINCT FROM '400000'
     OR public.assistant_owner_payout_sources(a,d,3) IS NOT NULL
   THEN RAISE EXCEPTION 'wrong payout source revision'; END IF;
   RESET ROLE;
   ev:=gen_random_uuid(); tour:=gen_random_uuid();
   INSERT INTO public.tournament_events(id,club_id,name) VALUES(ev,a,'TEST inconsistent obligation');
   INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status,event_id,phase)
     VALUES(tour,a,'TEST inconsistent final',now()-interval '11 days',150000,'finished',ev,'final');
   UPDATE public.tournament_events SET final_tournament_id=tour WHERE id=ev;
   INSERT INTO public.multi_day_payout_finalizations_v1(event_id,club_id,final_tournament_id,
     request_id,actor_id,request_hash,rules_version,funding_revision,qualification_revision,payout_input_hash,
     direct_pool_vnd,transfer_pool_vnd,fee_vnd,recorded_overlay_vnd,unpaid_obligation_vnd,
     club_retained_tie_vnd,unallocated_pool_vnd,obligations,tie_batches,source_snapshot,receipt)
   VALUES(ev,a,tour,gen_random_uuid(),actor,h,h,h,h,h,150000,0,0,0,150000,0,0,
     jsonb_build_array(jsonb_build_object('playerId',actor,'participationId',gen_random_uuid(),
       'totalVnd',150001,'paidVnd',0)),'[]','{}','{}');
   BEGIN
     PERFORM private.multi_day_unified_obligation_accounting_v1(ev);
     RAISE EXCEPTION 'native imbalance not detected';
   EXCEPTION WHEN check_violation THEN
     IF SQLERRM<>'multi_day_payout_correction_unreconciled' THEN RAISE; END IF;
   END;
   SET LOCAL ROLE authenticated;
   PERFORM public.assistant_correct_support_day(a,d,2,gen_random_uuid(),'source_fix');
   revised:=public.assistant_owner_digest_v2(a,d,3);
   IF revised#>>'{content_payload,metrics,payout_outstanding_vnd,state}' IS DISTINCT FROM 'UNAVAILABLE'
     OR revised#>>'{content_payload,metrics,dealer_payroll_outstanding_vnd,value}' IS DISTINCT FROM '450000'
     OR public.assistant_owner_payout_sources(a,d,3) IS NOT NULL
     OR public.assistant_owner_payout_sources(a,d,2) IS DISTINCT FROM sources
   THEN RAISE EXCEPTION 'unbalanced payout must not suppress digest or change prior evidence'; END IF;
 END;
END $$;
ROLLBACK;
SELECT 'PASS V2 ordinary plus global multi-day obligations, frozen overlay, native imbalance and unchanged prior report';

-- Native counter operations now, synthetic historical receipts at the business-day edges.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 actor uuid:='91000000-0000-4000-8000-000000000001';
 tea uuid:=gen_random_uuid(); oid uuid; d date; original jsonb; revised jsonb;
 lo timestamptz; hi timestamptz; sales jsonb; req uuid:=gen_random_uuid();
BEGIN
 SELECT business_day,digest_v2 INTO STRICT d,original FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND digest_v2 IS NOT NULL;
 lo:=(original#>>'{content_payload,window_start_utc}')::timestamptz;
 hi:=(original#>>'{content_payload,window_end_utc}')::timestamptz;
 IF original#>>'{content_payload,freshness_state}' IS DISTINCT FROM 'PARTIAL'
   OR original#>>'{content_payload,metrics,fnb_net_revenue_vnd,state}' IS DISTINCT FROM 'UNAVAILABLE'
 THEN RAISE EXCEPTION 'unconfigured food source'; END IF;
 INSERT INTO public.fnb_settings(club_id,fnb_in_club_net) VALUES(a,true),(b,true)
 ON CONFLICT(club_id) DO UPDATE SET fnb_in_club_net=true;
 INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)
 VALUES(tea,a,'TEST tea',15000,false);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 oid:=(public.fnb_create_order(a,'counter',NULL,NULL,NULL,
   jsonb_build_array(jsonb_build_object('menu_item_id',tea,'qty',2)),req::text)->>'order_id')::uuid;
 IF oid IS NULL OR public.fnb_mark_paid(oid)->>'status' IS DISTINCT FROM 'ok'
 THEN RAISE EXCEPTION 'native counter payment'; END IF;
 IF public.fnb_mark_paid(oid)->>'idempotent' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'counter retry'; END IF;
 RESET ROLE;
 sales:=public.assistant_digest_metrics_v2(a,hi,clock_timestamp());
 IF sales#>>'{fnb_net_revenue_vnd,value}' IS DISTINCT FROM '30000' THEN RAISE EXCEPTION 'counter net'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.fnb_cancel_order(oid,'TEST') ->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'native cancellation'; END IF;
 IF public.fnb_cancel_order(oid,'TEST')->>'idempotent' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'cancel retry'; END IF;
 RESET ROLE;
 IF public.assistant_digest_metrics_v2(a,hi,clock_timestamp())#>>'{fnb_net_revenue_vnd,value}' IS DISTINCT FROM '0'
   OR (SELECT count(*) FROM floor_private.fnb_shift_order_events_v1 WHERE order_id=oid)<>2
 THEN RAISE EXCEPTION 'counter refund or receipt'; END IF;
 PERFORM floor_private.fnb_cash_event_gate_v1(a);
 PERFORM floor_private.fnb_cash_event_gate_v1(b);
 INSERT INTO public.fnb_orders(club_id,source,status,subtotal_vnd,paid_at,created_at)
 VALUES(a,'counter','paid',45000,lo,lo),(a,'counter','paid',5000,hi,hi),
   (a,'counter','paid',70000,lo-interval '1 hour',lo-interval '2 hours'),
   (b,'counter','paid',99000,lo,lo);
 UPDATE public.fnb_orders SET status='cancelled',cancelled_at=hi-interval '1 microsecond',cancelled_by=actor
 WHERE club_id=a AND paid_at=lo-interval '1 hour';
 IF public.assistant_digest_metrics_v2(b,lo,hi)#>>'{fnb_net_revenue_vnd,value}' IS DISTINCT FROM '99000'
   OR public.assistant_digest_metrics_v2(a,lo,hi)#>'{fnb_net_revenue_vnd}' IS DISTINCT FROM '{"state":"AVAILABLE","value":-25000}'::jsonb
 THEN RAISE EXCEPTION 'historical refund, boundary or club'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_correct_support_day(a,d,1,gen_random_uuid(),'source_fix');
 revised:=public.assistant_owner_digest_v2(a,d,2);
 IF revised#>>'{content_payload,metrics,fnb_net_revenue_vnd,value}' IS DISTINCT FROM '-25000'
   OR revised#>>'{content_payload,money_state}' IS DISTINCT FROM 'PROVISIONAL'
   OR revised#>'{content_payload,warning_codes}' ? 'FNB_SOURCE_UNAVAILABLE'
   OR NOT (revised#>'{content_payload,warning_codes}' ? 'PAYOUT_OUTSTANDING')
   OR public.assistant_owner_digest_v2(a,d,1) IS DISTINCT FROM original
 THEN RAISE EXCEPTION 'corrected food snapshot'; END IF;
 sales:=public.assistant_owner_operating_sources(a,d,2);
 IF sales->'artifact' IS DISTINCT FROM revised->'artifact_id'
   OR jsonb_array_length(sales->'food') IS DISTINCT FROM 2
   OR (sales->'food' @> '[{"paid":45000,"cancelled":0},{"paid":0,"cancelled":70000}]') IS NOT TRUE
   OR public.assistant_owner_operating_sources(a,d,1)->'food' IS DISTINCT FROM 'null'::jsonb
   OR public.assistant_owner_operating_sources(a,d,3) IS NOT NULL
 THEN RAISE EXCEPTION 'operating evidence correction drift'; END IF;
 IF revised#>>'{content_payload,freshness_state}' IS DISTINCT FROM 'FRESH'
 THEN RAISE EXCEPTION 'complete digest marked partial'; END IF;
 PERFORM set_config('fixture.corrected_digest',revised::text,true);
END $$;
SELECT current_setting('fixture.corrected_digest');
ROLLBACK;
SELECT 'PASS V2 counter sale, cancellation, signed refund, exact cutoff, two clubs and complete correction';
