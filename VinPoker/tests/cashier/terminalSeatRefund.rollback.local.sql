-- Local isolated TEST only. Run between a manual Floor bust and clearance.
-- One V04 allocated buy-in with a pending refund and a historical positive seat.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL plpgsql.check_asserts=on;
DO $test$
DECLARE
 x record; reply jsonb;
BEGIN
 IF current_database() !~ '^vinpoker_test_v11_' OR inet_server_port() IS DISTINCT FROM 5589
    OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname IN ('pg_net','pg_cron','http'))
    OR EXISTS(SELECT 1 FROM public.club_payment_config WHERE is_active) THEN
  RAISE EXCEPTION 'isolated local V11 fixture required';
 END IF;
 SELECT f.id,f.requested_by,e.id AS entry,e.player_id,s.id AS seat,c.owner_id
 INTO STRICT x
 FROM public.cashier_refund_requests f
 JOIN public.clubs c ON c.id=f.club_id
 JOIN private.v04_commits_v1 k ON k.registration_id=f.registration_id
 JOIN public.tournament_entries e ON e.registration_id=f.registration_id
 JOIN public.tournament_seats s ON s.id=e.seat_id AND s.entry_id=e.id
 WHERE c.name LIKE 'CLB TEST %' AND f.status='requested' AND f.amount=510000
   AND e.status='busted' AND e.current_stack=0 AND e.busted_at IS NOT NULL
   AND NOT s.is_active AND s.status='busted' AND s.chip_count=20000;
 PERFORM set_config('request.jwt.claim.sub',x.player_id::text,true);
 reply:=public.cashier_floor_clear_refund_v1(x.id);
 ASSERT reply->>'error'='actor_not_allowed',reply::text;
 PERFORM set_config('request.jwt.claim.sub',x.requested_by::text,true);
 reply:=public.cashier_complete_refund_v1(x.id,510000,0,NULL,'TEST before clearance');
 ASSERT reply->>'error'='floor_clearance_required',reply::text;
 PERFORM set_config('request.jwt.claim.sub',x.owner_id::text,true);
 BEGIN
  UPDATE public.tournament_entries SET current_stack=1 WHERE id=x.entry;
  reply:=public.cashier_floor_clear_refund_v1(x.id);
  ASSERT reply->>'error'='floor_must_clear_chips_and_entry',reply::text;
  RAISE EXCEPTION USING ERRCODE='VT787';
 EXCEPTION WHEN SQLSTATE 'VT787' THEN NULL;
 END;
 reply:=public.cashier_floor_clear_refund_v1(x.id);
 ASSERT reply->>'status'='floor_cleared',reply::text;
 PERFORM set_config('request.jwt.claim.sub',x.requested_by::text,true);
 UPDATE public.tournament_entries SET current_stack=1 WHERE id=x.entry;
 reply:=public.cashier_complete_refund_v1(x.id,510000,0,NULL,'TEST stale clearance');
 ASSERT reply->>'error'='active_seat_or_chips',reply::text;
 ASSERT NOT EXISTS(SELECT FROM public.cashier_buyin_movements WHERE refund_id=x.id);
 ASSERT EXISTS(SELECT FROM public.tournament_seats WHERE id=x.seat AND NOT is_active AND chip_count=20000);
END $test$;
ROLLBACK;
