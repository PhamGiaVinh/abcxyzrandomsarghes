\set ON_ERROR_STOP on
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'vinpoker_ops_manual_bank_20261130'
 OR current_setting('data_directory')<>'/tmp/vinpoker-l02-closed-20261126.eX6eAP'
 OR current_setting('port')<>'5548'
 OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN
  RAISE EXCEPTION 'isolated canonical FNB fixture required';
 END IF;
END $guard$;
DO $case$
DECLARE actor uuid:=gen_random_uuid();player uuid:=gen_random_uuid();club uuid:=gen_random_uuid();
 tour uuid;reg uuid;game uuid;seat uuid;entry uuid;r jsonb;targets jsonb;
BEGIN
 INSERT INTO auth.users(id)VALUES(actor),(player);
 INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES(club,actor,'FNB canonical targets TEST','TEST','approved');
 INSERT INTO public.club_dealer_controls(club_id,user_id)VALUES(club,actor);
 INSERT INTO public.cashier_tour_settings(club_id,enabled)VALUES(club,true);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.create_tournament_with_levels_v1(club,jsonb_build_object('name','FNB canonical target tour TEST',
  'start_time',now()+interval '1 hour','buy_in',80000,'rake_amount',20000,'service_fee_amount',0,
  'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
  '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),actor);
 ASSERT r->>'ok'='true',r::text;tour:=(r->>'tournament_id')::uuid;
 PERFORM set_config('role','none',true);
 SELECT id INTO game FROM public.game_tables WHERE club_id=club ORDER BY table_number LIMIT 1;
 PERFORM set_config('role','authenticated',true);
 r:=public.floor_open_tournament_table_v3(tour,game,'manual',gen_random_uuid());ASSERT r->>'ok'='true',r::text;
 r:=public.cashier_open_shift_v1(club,0);ASSERT r->>'ok'='true',r::text;
 PERFORM set_config('role','none',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 r:=public.cashier_create_app_registration_v1(tour,player);ASSERT r->>'ok'='true',r::text;reg:=(r->>'registration_id')::uuid;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.cashier_record_cash_buyin_v1(reg,100000,gen_random_uuid());ASSERT r->>'ok'='true',r::text;
 PERFORM set_config('role','none',true);
 SELECT id,seat_id INTO entry,seat FROM public.tournament_entries WHERE registration_id=reg;
 ASSERT seat IS NOT NULL AND entry IS NOT NULL,'real public seating required';
 ASSERT(SELECT status='inactive' AND operational_status='available' FROM public.game_tables WHERE id=game),
  'fixture must preserve canonical manual open with inactive legacy marker';
 PERFORM set_config('role','authenticated',true);
 targets:=public.fnb_list_link_targets(club);
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(targets->'tables') t WHERE t->>'id'=game::text),
  'canonical manual Floor table must be available to FNB without a dealer assignment';
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(targets->'players') p
  WHERE p->>'entry_id'=entry::text AND p->>'seat_id'=seat::text AND p->>'player_id'=player::text),targets::text;
 ASSERT targets->>'unavailable_table_count'='0' AND targets->>'unavailable_player_count'='0',targets::text;
 PERFORM set_config('role','none',true);
 UPDATE public.game_tables SET operational_status='maintenance' WHERE id=game;
 PERFORM set_config('role','authenticated',true);
 targets:=public.fnb_list_link_targets(club);
 ASSERT jsonb_array_length(targets->'tables')=0 AND jsonb_array_length(targets->'players')=0,targets::text;
 ASSERT targets->>'unavailable_table_count'='1' AND targets->>'unavailable_player_count'='1',targets::text;
 PERFORM set_config('role','none',true);
 UPDATE public.game_tables SET operational_status='available' WHERE id=game;
 UPDATE public.tournament_seats SET table_session_id=NULL WHERE id=seat;
 PERFORM set_config('role','authenticated',true);
 targets:=public.fnb_list_link_targets(club);
 ASSERT jsonb_array_length(targets->'tables')=1 AND jsonb_array_length(targets->'players')=0,targets::text;
 ASSERT targets->>'unavailable_player_count'='1',targets::text;
 targets:=public.fnb_list_link_targets(gen_random_uuid());ASSERT targets->>'error'='Forbidden',targets::text;
END $case$;
SELECT 'FNB_CANONICAL_MANUAL_TABLE_PLAYER_TARGETS_PASS';
ROLLBACK;
