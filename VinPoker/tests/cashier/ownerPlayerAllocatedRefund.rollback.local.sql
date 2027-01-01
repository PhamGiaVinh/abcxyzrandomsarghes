-- Isolated V11 TEST fixture: one split, fully allocated, unseated buy-in
-- in a dedicated club with an open cash shift and no prior refund.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL plpgsql.check_asserts=on;
DO $test$
DECLARE
 sample record; customer uuid; reply jsonb; refund uuid; report jsonb;
 fact jsonb; paid boolean; expected_cost bigint; attempt integer; summary jsonb;
BEGIN
 IF current_database() !~ '^vinpoker_test_v11_' OR inet_server_port() IS DISTINCT FROM 5589
    OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname IN ('pg_net','pg_cron','http'))
    OR EXISTS(SELECT 1 FROM public.club_payment_config WHERE is_active) THEN
  RAISE EXCEPTION 'isolated local V11 fixture required';
 END IF;
 SELECT r.id,r.club_id,r.tournament_id,r.player_id,r.total_pay,c.owner_id,
        m.actor_id AS cashier,m.shift_id,t.free_rake_used
 INTO STRICT sample
 FROM private.v04_commits_v1 k
 JOIN public.tournament_registrations r ON r.id=k.registration_id
 JOIN public.clubs c ON c.id=r.club_id
 JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=c.id
 JOIN private.v04_allocations_v1 a ON a.intent_id=k.intent_id
 JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
 JOIN public.cashier_till_shifts s ON s.id=m.shift_id AND s.closed_at IS NULL
 WHERE c.name LIKE 'CLB TEST %' AND r.status='pending' AND r.cashier_paid_at IS NOT NULL
  AND k.free_rake_awarded AND r.total_pay=510000 AND m.method='cash'
  AND NOT EXISTS(SELECT 1 FROM public.tournament_entries e WHERE e.registration_id=r.id)
  AND NOT EXISTS(SELECT 1 FROM public.cashier_refund_requests f WHERE f.registration_id=r.id)
 GROUP BY r.id,c.owner_id,m.actor_id,m.shift_id,t.free_rake_used
 HAVING array_agg(a.amount ORDER BY a.amount)=ARRAY[200000,310000]::bigint[];
 customer:=sample.player_id;
 PERFORM set_config('request.jwt.claim.sub',sample.cashier::text,true);
 reply:=public.cashier_request_refund_v1(sample.id,'TEST unseated refund');
 ASSERT reply->>'status'='requested' AND (reply->>'amount')::bigint=sample.total_pay;
 refund:=(reply->>'refund_id')::uuid;
 PERFORM set_config('request.jwt.claim.sub',customer::text,true);
 reply:=public.cashier_complete_refund_v1(refund,sample.total_pay,0,NULL,'TEST denied actor');
 ASSERT reply->>'error'='actor_not_allowed';
 PERFORM set_config('request.jwt.claim.sub',sample.cashier::text,true);
 reply:=public.cashier_complete_refund_v1(refund,sample.total_pay-1,0,NULL,'TEST amount mismatch');
 ASSERT reply->>'error'='refund_amount_or_status_invalid';

 -- Read at request, after payment, and after a repeated acknowledgement.
 FOR attempt IN 0..2 LOOP
  paid:=attempt>0;
  expected_cost:=CASE WHEN paid THEN 0 ELSE sample.total_pay END;
  PERFORM set_config('request.jwt.claim.sub',sample.cashier::text,true);
  IF paid THEN
   reply:=public.cashier_complete_refund_v1(refund,sample.total_pay,0,NULL,'TEST synthetic till');
   ASSERT (reply->>'ok')::boolean;
   IF attempt=2 THEN ASSERT (reply->>'already_paid')::boolean; END IF;
  END IF;
  summary:=public.cashier_shift_summary_v1(sample.shift_id);
  ASSERT (summary#>>'{totals,cash_in}')::bigint=sample.total_pay;
  ASSERT (summary#>>'{totals,cash_out}')::bigint=sample.total_pay-expected_cost;
  ASSERT (SELECT count(*) FROM public.cashier_buyin_movements WHERE refund_id=refund)=paid::integer;
  PERFORM set_config('request.jwt.claim.sub',sample.owner_id::text,true);
  report:=public.get_owner_player_financial_report_v1(sample.club_id,customer);
  ASSERT jsonb_array_length(report->'history')=1;
  fact:=report#>'{history,0}';
  ASSERT fact->>'id'=sample.id::text AND (fact->>'verified')::boolean;
  ASSERT (fact->>'grossPaid')::bigint=sample.total_pay;
  ASSERT (fact->>'refunded')::bigint=sample.total_pay-expected_cost;
  ASSERT (fact->>'cost')::bigint=expected_cost AND (fact->>'rake')::bigint=0;
  ASSERT jsonb_array_length(fact->'movements')=2+paid::integer;
  ASSERT (report#>>'{selected,cost}')::bigint=expected_cost;
  ASSERT (report#>>'{selected,profit}')::bigint=-expected_cost;
  IF paid THEN ASSERT report#>'{selected,roi}'='null'::jsonb;
  ELSE ASSERT (report#>>'{selected,roi}')::numeric=-100; END IF;
  ASSERT (SELECT free_rake_used FROM public.tournaments WHERE id=sample.tournament_id)=sample.free_rake_used;
 END LOOP;
END $test$;
ROLLBACK;
