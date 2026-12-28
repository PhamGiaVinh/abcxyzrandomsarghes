-- Invoked from operationsWithoutAssistant on an isolated PG17 fixture only.
-- Cashier migration 20270115000003 with the disposable seating adapter.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='10s';
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 owner_id_test uuid:='91000000-0000-4000-8000-000000000001';
 player uuid:=gen_random_uuid();
 tour uuid:=gen_random_uuid(); desk uuid:=gen_random_uuid(); rid uuid;
 first_req uuid:=gen_random_uuid(); last_req uuid:=gen_random_uuid(); r jsonb;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483 THEN
   RAISE EXCEPTION 'local only';
 END IF;
 INSERT INTO auth.users(id) VALUES(player);
 IF public.is_club_cashier(player,a) IS NOT FALSE THEN RAISE EXCEPTION 'fixture role collision'; END IF;
 INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,
  service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used)
 VALUES(tour,a,'TEST outage','scheduled','registering',now()+interval '1 day',1000000,100000,0,true,1,0);
 INSERT INTO public.cashier_tour_settings(club_id,enabled) VALUES(a,true)
 ON CONFLICT(club_id) DO UPDATE SET enabled=true;
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 r:=public.cashier_create_app_registration_v1(tour,player);
 rid:=(r->>'registration_id')::uuid;
 IF rid IS NULL OR r->>'total_pay' IS DISTINCT FROM '1000000' THEN RAISE EXCEPTION 'registration %',r; END IF;
 r:=public.cashier_create_app_registration_v1(tour,player);
 IF (r->>'registration_id')::uuid IS DISTINCT FROM rid OR r->>'already_registered' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'registration retry'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',player::text,true);
 IF public.cashier_record_cash_buyin_v1(rid,400000,first_req)->>'error' IS DISTINCT FROM 'actor_not_allowed'
 THEN RAISE EXCEPTION 'player collected'; END IF;
 PERFORM set_config('request.jwt.claim.sub',owner_id_test::text,true);
 PERFORM public.cashier_open_shift_v1(a,0);
 r:=public.cashier_record_cash_buyin_v1(rid,400000,first_req);
 IF r->>'payment_state' IS DISTINCT FROM 'partial' OR r->>'remaining' IS DISTINCT FROM '600000'
 THEN RAISE EXCEPTION 'partial %',r; END IF;
 IF public.cashier_record_cash_buyin_v1(rid,400000,first_req)->>'already_recorded' IS DISTINCT FROM 'true'
 OR public.cashier_record_cash_buyin_v1(rid,600000,first_req)->>'error' IS DISTINCT FROM 'request_id_reused'
 THEN RAISE EXCEPTION 'receipt replay'; END IF;
 r:=public.cashier_record_cash_buyin_v1(rid,600000,last_req);
 IF r->>'payment_state' IS DISTINCT FROM 'paid' OR r->>'seating_state' IS DISTINCT FROM 'waiting'
 THEN RAISE EXCEPTION 'paid but waiting %',r; END IF;
 IF public.cashier_record_cash_buyin_v1(rid,1,gen_random_uuid())->>'error' IS DISTINCT FROM 'amount_exceeds_remaining'
 THEN RAISE EXCEPTION 'extra collection'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.seat_draw_receipts WHERE registration_id=rid)
 OR NOT EXISTS(SELECT FROM public.tournament_registrations WHERE id=rid AND status='pending' AND cashier_paid_at IS NOT NULL)
 THEN RAISE EXCEPTION 'premature seating'; END IF;
 INSERT INTO public.game_tables(id,club_id,table_name,status) VALUES(desk,a,'TEST','active');
 INSERT INTO public.tournament_tables(tournament_id,table_id,table_number) VALUES(tour,desk,7);
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 r:=public.cashier_retry_paid_seating_v1(false,100);
 IF r->>'seated' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'seat recovery %',r; END IF;
 PERFORM public.cashier_retry_paid_seating_v1(false,100);
 RESET ROLE;
 IF (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=rid)<>2
 OR (SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE registration_id=rid AND club_id=a
   AND tournament_id=tour AND actor_id=owner_id_test) IS DISTINCT FROM 1000000
 OR (SELECT count(*) FROM public.seat_draw_receipts WHERE registration_id=rid)<>1
 OR NOT EXISTS(SELECT FROM public.seat_draw_receipts WHERE registration_id=rid AND player_id=player
   AND tournament_id=tour AND table_id=desk AND table_number=7 AND seat_number=1)
 OR NOT EXISTS(SELECT FROM public.tournament_registrations WHERE id=rid AND status='confirmed')
 OR (SELECT free_rake_used FROM public.tournaments WHERE id=tour) IS DISTINCT FROM 1
 THEN RAISE EXCEPTION 'cashier or seat mismatch'; END IF;
END $$;
ROLLBACK;
