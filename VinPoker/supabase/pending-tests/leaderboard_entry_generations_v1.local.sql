-- Native regression after the owned V08 two-paid-entry move/bust fixture.
-- The caller must wrap setup, candidate and assertions in BEGIN ... ROLLBACK.
DO $context$ BEGIN
 IF current_database()<>'vinpoker_v09_forecast_20261209ab'
 OR current_setting('vinpoker.leaderboard_generation_test',true)IS DISTINCT FROM'owned-v1'
 OR nullif(current_setting('vinpoker.carry620_reentry_id',true),'')IS NULL
 OR (SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database())
   IS DISTINCT FROM'vinpoker-owned-v09-forecast-app-20261209' THEN
   RAISE EXCEPTION 'leaderboard_generation_test_requires_owned_rollback';
 END IF;
END $context$;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE result jsonb; players jsonb;
BEGIN
 result:=public.get_tournament_leaderboard('bdfa4455-37e3-4f1a-be8c-d5b0c129fdcc');
 players:=result->'players';
 IF jsonb_array_length(players)<>2
 OR(SELECT count(DISTINCT(row(p->>'player_id',p->>'entry_number')))
   FROM jsonb_array_elements(players)p)<>2
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(players)p WHERE p->>'entry_number'='1')
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(players)p WHERE p->>'entry_number'='2') THEN
   RAISE EXCEPTION 'leaderboard_two_generations_not_distinct';
 END IF;
 IF result->>'players_remaining'IS DISTINCT FROM'0'
 OR(result->>'average_stack')::numeric<>0
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(players)p
   WHERE p->>'is_active'IS DISTINCT FROM'false'OR(p->>'chip_count')::numeric<>0
      OR p->>'is_itm'IS DISTINCT FROM'false'OR(p->>'prize')::numeric<>0) THEN
   RAISE EXCEPTION 'leaderboard_busted_current_state_or_zero_itm_wrong';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(players)p
   JOIN public.tournament_entries e ON e.tournament_id='bdfa4455-37e3-4f1a-be8c-d5b0c129fdcc'
     AND e.player_id=(p->>'player_id')::uuid AND e.entry_no=(p->>'entry_number')::integer
   JOIN public.tournament_seats seat ON seat.id=e.seat_id
   WHERE p->>'table_id'IS DISTINCT FROM seat.table_id::text
     OR(p->>'seat_number')::integer IS DISTINCT FROM seat.seat_number) THEN
   RAISE EXCEPTION 'leaderboard_current_seat_identity_wrong';
 END IF;
END $test$;
RESET ROLE;

-- Read-model fixtures only, not operational seating/payment qualification.
-- Keep a chip-only legacy generation and a canonical generation with an old
-- moved seat. A historical completed hand supplies real FK context for results.
INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,
 buy_in,rake_amount,service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used,prize_pool)
VALUES('e1100000-0000-4000-8000-000000000001','af8ee4a3-1b26-47ff-8782-df855f4b3dbe',
 'Leaderboard legacy READ TEST','registering','registering',now(),500000,50000,10000,false,0,0,777.25);
INSERT INTO public.tournament_hands(id,tournament_id,hand_number,status)
VALUES('e1100001-0000-4000-8000-000000000001','e1100000-0000-4000-8000-000000000001',1,'completed');
INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,current_stack)
VALUES('e1100002-0000-4000-8000-000000000001','e1100000-0000-4000-8000-000000000001',
 'b6ffc03f-bb7b-438c-b931-e76918b465f7',1,'manual','registered',100);
INSERT INTO public.tournament_chip_counts(tournament_id,player_id,entry_number,chip_count)
VALUES('e1100000-0000-4000-8000-000000000001','bde76b07-6398-4cc3-87e5-74e352437ea2',7,101),
 ('e1100000-0000-4000-8000-000000000001','b6ffc03f-bb7b-438c-b931-e76918b465f7',1,100);
INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_number,entry_id,
 seat_number,chip_count,is_active,status)
VALUES
 ('e1100003-0000-4000-8000-000000000001','e1100000-0000-4000-8000-000000000001','bde76b07-6398-4cc3-87e5-74e352437ea2',7,NULL,3,222,false,'moved'),
 ('e1100003-0000-4000-8000-000000000002','e1100000-0000-4000-8000-000000000001','bde76b07-6398-4cc3-87e5-74e352437ea2',7,NULL,1,101,true,'active'),
 ('e1100003-0000-4000-8000-000000000003','e1100000-0000-4000-8000-000000000001','b6ffc03f-bb7b-438c-b931-e76918b465f7',1,'e1100002-0000-4000-8000-000000000001',4,200,false,'moved'),
 ('e1100003-0000-4000-8000-000000000004','e1100000-0000-4000-8000-000000000001','b6ffc03f-bb7b-438c-b931-e76918b465f7',1,'e1100002-0000-4000-8000-000000000001',2,100,true,'active');
UPDATE public.tournament_entries SET status='seated',seat_id='e1100003-0000-4000-8000-000000000004',seat_number=2
WHERE id='e1100002-0000-4000-8000-000000000001';
UPDATE public.tournaments SET players_remaining=2,average_stack=101,itm_places=1
WHERE id='e1100000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $legacy$
DECLARE r jsonb;
BEGIN
 r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 IF jsonb_array_length(r->'players')<>2 OR r->>'players_remaining'<>'2'
 OR r->>'average_stack'<>'101'OR(r->>'prize_pool')::numeric<>777.25
 OR r#>>'{players,0,entry_number}'<>'7'
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE p->>'player_id'='bde76b07-6398-4cc3-87e5-74e352437ea2'
     AND p->>'entry_number'='7'AND p->>'seat_number'='1'AND p->>'chip_count'='101')
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE p->>'player_id'='b6ffc03f-bb7b-438c-b931-e76918b465f7'
     AND p->>'seat_number'='2'AND p->>'chip_count'='100')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE p->>'is_active'IS DISTINCT FROM'true'OR p->>'is_itm'IS DISTINCT FROM'false') THEN
   RAISE EXCEPTION 'leaderboard_legacy_or_current_seat_wrong';
 END IF;
END $legacy$;
RESET ROLE;

-- Actual RLS is retained: authenticated public data remains readable by the
-- existing foreign-club identity; anon cannot obtain protected entry/chip rows.
SELECT set_config('request.jwt.claim.sub','937580a1-6388-400c-9f32-ea588c624564',true);
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"937580a1-6388-400c-9f32-ea588c624564"}',true);
SET LOCAL ROLE authenticated;
DO $foreign$ DECLARE r jsonb;BEGIN
 r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 IF jsonb_array_length(r->'players')<>2 OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE NOT((p->>'player_id'='bde76b07-6398-4cc3-87e5-74e352437ea2'AND p->>'entry_number'='7')
      OR(p->>'player_id'='b6ffc03f-bb7b-438c-b931-e76918b465f7'AND p->>'entry_number'='1'))) THEN
   RAISE EXCEPTION 'leaderboard_public_rls_or_tournament_scope_changed';END IF;
END $foreign$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $anon$DECLARE r jsonb;BEGIN
 r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 IF r->'players'IS DISTINCT FROM'[]'::jsonb OR r->>'players_remaining'<>'2'
 OR r->>'average_stack'<>'101'THEN RAISE EXCEPTION 'leaderboard_invoker_or_public_header_changed';END IF;
 IF public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000999')
   IS DISTINCT FROM jsonb_build_object('error','Tournament not found')THEN
   RAISE EXCEPTION 'leaderboard_missing_tournament_not_reported';END IF;
END $anon$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','4311e0bf-47a3-4af3-8816-bba6e61cd005',true);
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"4311e0bf-47a3-4af3-8816-bba6e61cd005"}',true);

-- Zero chips do not imply a bust; the explicit entry/seat state controls it.
UPDATE public.tournament_entries SET current_stack=0 WHERE id='e1100002-0000-4000-8000-000000000001';
UPDATE public.tournament_seats SET chip_count=0 WHERE id='e1100003-0000-4000-8000-000000000004';
UPDATE public.tournament_chip_counts SET chip_count=0 WHERE tournament_id='e1100000-0000-4000-8000-000000000001'
 AND player_id='b6ffc03f-bb7b-438c-b931-e76918b465f7'AND entry_number=1;
UPDATE public.tournaments SET average_stack=51 WHERE id='e1100000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $zero$DECLARE r jsonb;BEGIN
 r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 IF r->>'players_remaining'<>'2'OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE p->>'player_id'='b6ffc03f-bb7b-438c-b931-e76918b465f7'
     AND p->>'chip_count'='0'AND p->>'is_active'='true')THEN
   RAISE EXCEPTION 'leaderboard_zero_chip_player_inferred_busted';END IF;
END $zero$;
RESET ROLE;

-- Bagged writes require the canonical end-flight permit;do not fabricate one.
-- This independent finished-state read fixture preserves its positive stack.
UPDATE public.tournament_entries SET status='finished',current_stack=300
WHERE id='e1100002-0000-4000-8000-000000000001';
UPDATE public.tournament_seats SET is_active=false,status='moved'
WHERE id='e1100003-0000-4000-8000-000000000004';
UPDATE public.tournaments SET players_remaining=1,average_stack=101
WHERE id='e1100000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $finished$DECLARE r jsonb;BEGIN
 r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE p->>'player_id'='b6ffc03f-bb7b-438c-b931-e76918b465f7'
     AND p->>'chip_count'='300'AND p->>'is_active'='false'AND p->>'is_itm'='false')
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p
   WHERE p->>'entry_number'='7'AND p->>'is_itm'='true')THEN
   RAISE EXCEPTION 'leaderboard_finished_stack_or_live_itm_wrong';END IF;
END $finished$;
RESET ROLE;

-- Frozen prize values are read, never recalculated or settled by this test.
UPDATE public.tournaments SET status='completed',players_remaining=0,average_stack=888,itm_places=2
WHERE id='e1100000-0000-4000-8000-000000000001';
INSERT INTO public.tournament_eliminations(tournament_id,player_id,entry_number,hand_id,position,prize)
SELECT 'e1100000-0000-4000-8000-000000000001','b6ffc03f-bb7b-438c-b931-e76918b465f7',1,
 'e1100001-0000-4000-8000-000000000001',1,125.50 FROM generate_series(1,2);
SET LOCAL ROLE authenticated;
DO $prize$DECLARE r jsonb;BEGIN
 r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 IF jsonb_array_length(r->'players')<>2 OR r->>'average_stack'<>'0'
 OR(r#>>'{players,0,prize}')::numeric<>125.50 OR r#>>'{players,0,position}'<>'1'
 OR r#>>'{players,0,is_itm}'<>'true'OR(r->>'prize_pool')::numeric<>777.25
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'players')p WHERE p->>'is_active'<>'false')THEN
   RAISE EXCEPTION 'leaderboard_frozen_result_or_closed_state_wrong';END IF;
END $prize$;
RESET ROLE;
DO $conflict$DECLARE r jsonb;BEGIN
 BEGIN
   INSERT INTO public.tournament_eliminations(tournament_id,player_id,entry_number,hand_id,position,prize)
   VALUES('e1100000-0000-4000-8000-000000000001','b6ffc03f-bb7b-438c-b931-e76918b465f7',1,
     'e1100001-0000-4000-8000-000000000001',1,125.51);
   EXECUTE 'SET LOCAL ROLE authenticated';
   r:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
   RAISE EXCEPTION 'leaderboard_conflicting_prize_accepted' USING ERRCODE='P0098';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'leaderboard_generation_evidence_ambiguous'THEN RAISE;END IF;
 END;
END $conflict$;
RESET ROLE;
DO $restored$BEGIN
 IF(SELECT count(*)FROM public.tournament_eliminations WHERE tournament_id='e1100000-0000-4000-8000-000000000001')<>2
 THEN RAISE EXCEPTION 'leaderboard_conflict_test_did_not_rollback';END IF;
END $restored$;

CREATE FUNCTION pg_temp.leaderboard_read_facts()RETURNS jsonb LANGUAGE plpgsql AS $facts$
DECLARE r record; result jsonb:='{}'; digest text;
BEGIN
 FOR r IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relkind='r'AND n.nspname IN('auth','public','private','floor_private')ORDER BY 1,2 LOOP
   EXECUTE format('SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY to_jsonb(x)::text)::text,''[]''))FROM %I.%I x',r.nspname,r.relname)
     INTO digest;
   result:=result||jsonb_build_object(r.nspname||'.'||r.relname,digest);
 END LOOP;
 RETURN result;
END $facts$;
DO $save$BEGIN
 PERFORM set_config('vinpoker.leaderboard_read_facts',pg_temp.leaderboard_read_facts()::text,true);
END $save$;
SET LOCAL ROLE authenticated;
DO $repeat$DECLARE first_result jsonb;BEGIN
 first_result:=public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001');
 FOR i IN 1..20 LOOP
   IF public.get_tournament_leaderboard('e1100000-0000-4000-8000-000000000001')IS DISTINCT FROM first_result THEN
     RAISE EXCEPTION 'leaderboard_repeated_read_changed';END IF;
 END LOOP;
END $repeat$;
RESET ROLE;
DO $unchanged$BEGIN
 IF pg_temp.leaderboard_read_facts()IS DISTINCT FROM current_setting('vinpoker.leaderboard_read_facts')::jsonb THEN
   RAISE EXCEPTION 'leaderboard_read_wrote_source_facts';END IF;
END $unchanged$;
