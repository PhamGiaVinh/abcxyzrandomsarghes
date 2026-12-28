BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'empty local archive required'; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS net;
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}',params jsonb DEFAULT '{}',
 headers jsonb DEFAULT '{}',timeout_milliseconds integer DEFAULT 1000)
 RETURNS bigint LANGUAGE sql AS 'SELECT 1::bigint';
DO $$
DECLARE
 staff uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid();
 tour uuid; reg uuid; physical uuid; r jsonb; src record; dst record;
 ref text; sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 INSERT INTO auth.users(id) VALUES(staff),(guest);
 INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES(cid,staff,'AI Floor TEST','TEST','approved');
 INSERT INTO public.club_cashiers(club_id,user_id) VALUES(cid,staff);
 INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES(cid,staff);
 INSERT INTO public.cashier_tour_settings(club_id,enabled) VALUES(cid,true);
 PERFORM set_config('request.jwt.claim.sub',staff::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.create_tournament_with_levels_v1(cid,jsonb_build_object('name','AI Floor TEST',
   'start_time',now()+interval '1 hour','buy_in',100000,'rake_amount',0,'service_fee_amount',0,
   'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
   '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),staff);
 tour:=(r->>'tournament_id')::uuid;
 IF tour IS NULL THEN RAISE EXCEPTION 'create %',r; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 r:=public.cashier_create_app_registration_v1(tour,guest);
 reg:=(r->>'registration_id')::uuid;
 IF reg IS NULL OR (r->>'total_pay')::int IS DISTINCT FROM 100000 THEN RAISE EXCEPTION 'registration %',r; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.cashier_open_shift_v1(cid,0);
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'shift %',r; END IF;
 RESET ROLE;
 FOR physical IN SELECT id FROM public.game_tables WHERE club_id=cid ORDER BY table_number LIMIT 2 LOOP
   SET LOCAL ROLE authenticated;
   r:=public.floor_open_tournament_table_v3(tour,physical,'manual',gen_random_uuid());
   IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'open %',r; END IF;
   RESET ROLE;
 END LOOP;
 SET LOCAL ROLE authenticated;
 r:=public.resolve_cashier_cash_buyin_intent_v1(jsonb_build_object('actor_id',staff,'club_id',cid,'tournament_id',tour,
  'registration_id',reg,'amount',100000,'request_id',gen_random_uuid()),'record');
 IF r#>>'{result,seating_state}' IS DISTINCT FROM 'seated' THEN RAISE EXCEPTION 'payment %',r; END IF;
 RESET ROLE;
 SELECT t.id,t.table_session_id,s.revision,s.control_epoch,p.entry_id INTO STRICT src
 FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
 JOIN public.tournament_seats p ON p.tournament_table_id=t.id AND p.is_active WHERE t.tournament_id=tour;
 SELECT t.id,t.table_session_id,s.revision,s.control_epoch,t.table_number INTO STRICT dst
 FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
 WHERE t.tournament_id=tour AND t.id<>src.id;
 SET LOCAL ROLE authenticated;
 r:=public.move_player_seat_v4(src.entry_id,src.id,src.table_session_id,dst.id,dst.table_session_id,3,
   src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST move',gen_random_uuid());
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'move %',r; END IF;
 PERFORM set_config('request.jwt.claim.sub',guest::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',guest)::text,true);
 r:=public.assistant_my_registration(cid,reg);
 IF (r @> jsonb_build_object('seat','current','payment','confirmed','collection','matched','tableNumber',dst.table_number,'seatNumber',3))
 IS NOT TRUE THEN RAISE EXCEPTION 'read %',r; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.tournament_seats WHERE entry_id=src.entry_id AND is_active)<>1
 OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=reg)<>1
 OR (SELECT count(*) FROM public.seat_draw_receipts WHERE entry_id=src.entry_id AND cancelled_at IS NULL)<>1
 OR NOT EXISTS(SELECT FROM public.seat_draw_receipts WHERE entry_id=src.entry_id AND cancelled_at IS NOT NULL)
 THEN RAISE EXCEPTION 'duplicate or missing payment or seat proof'; END IF;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(cid,guest,111,81,statement_timestamp()-interval '20 seconds');
 SELECT upper(reference_code) INTO STRICT ref FROM public.tournament_registrations WHERE id=reg;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF public.assistant_ticket(cid,111,81,ref,sent) IS DISTINCT FROM r
 OR public.assistant_ticket(cid,111,82,ref,sent) IS NOT NULL
 THEN RAISE EXCEPTION 'linked ticket mismatch'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS native Cashier payment and Floor move, unique proof and linked ticket';
