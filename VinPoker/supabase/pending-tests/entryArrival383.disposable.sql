\set ON_ERROR_STOP on
-- Never bootstrap over an existing installation.
DO $$
BEGIN
 IF current_database() <> 'vinpoker_e08_arrival383_ci'
    OR current_setting('server_version_num')::integer / 10000 <> 17
    OR to_regclass('public.clubs') IS NOT NULL OR to_regnamespace('floor_private') IS NOT NULL
 THEN RAISE EXCEPTION 'requires new disposable arrival CI database'; END IF;
END $$;

\ir ../../tests/floorTableControlV3/fastBust.disposable.sql
-- Extend the legacy TEST schema only. Sentinel rows detect side effects, not ledger correctness.
ALTER TABLE public.tournaments ADD COLUMN event_id uuid, ADD COLUMN phase text;
ALTER TABLE public.tournament_entries ADD COLUMN member_id uuid;
CREATE TABLE public.club_members(id uuid PRIMARY KEY, club_id uuid, player_user_id uuid);
CREATE TABLE public.tournament_events(id uuid PRIMARY KEY, club_id uuid);
CREATE TABLE public.cashier_buyin_movements(id uuid PRIMARY KEY, amount bigint);
CREATE TABLE public.dealer_pt_wage_payments(id uuid PRIMARY KEY, amount bigint);
INSERT INTO public.cashier_buyin_movements VALUES(gen_random_uuid(), 123456);
INSERT INTO public.dealer_pt_wage_payments VALUES(gen_random_uuid(), 78900);
\ir ../pending-migrations/20270128000383_floor_entry_arrival_v1.sql

CREATE FUNCTION fast_bust_test.arrival_payload() RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE c jsonb:=fast_bust_test.seed();
BEGIN
 UPDATE public.tournament_entries SET seat_id=(c->>'seat')::uuid, seat_number=1 WHERE id=(c->>'entry')::uuid;
 RETURN jsonb_build_object('tournament_id',c->'tour','entry_id',c->'entry','player_id',c->'player',
  'tournament_table_id',c->'table','table_session_id',c->'session','seat_id',c->'seat',
  'seat_number',c->'number','control_epoch',c->'epoch');
END $$;

DO $$
DECLARE p jsonb:=fast_bust_test.arrival_payload(); q jsonb:=fast_bust_test.arrival_payload();
 actor uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid();
 club uuid:='00000000-0000-0000-0000-000000000010';
BEGIN
 INSERT INTO public.club_floors(club_id,user_id) VALUES(club,actor),(club,peer);
 INSERT INTO public.club_cashiers(club_id,user_id) VALUES(club,cashier);
 INSERT INTO public.tournaments(id,club_id,status,live_status)
 VALUES(gen_random_uuid(),'00000000-0000-0000-0000-000000000020','active','playing');
 PERFORM set_config('vinpoker.test.arrival_fixture',jsonb_build_object(
  'actor',actor,'peer',peer,'cashier',cashier,'club',club,'tour',p->'tournament_id',
  'payload',p,'otherPayload',q)::text,false);
END $$;
SELECT count(*) AS original_count FROM public.table_operation_receipts \gset
\ir entryArrival383.existing.pg17.sql
SELECT public.floor_table_v3_assert(
 NOT EXISTS(SELECT FROM floor_private.entry_arrivals_v1)
 AND (SELECT count(*) FROM public.table_operation_receipts)=:original_count,
 'arrival test must roll back both attendance and operation receipts');

-- The previous suite deliberately rolls back. Exercise a real commit and a
-- separate read transaction as the browser role on the same disposable server.
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE f jsonb:=current_setting('vinpoker.test.arrival_fixture')::jsonb;
 p jsonb:=f->'payload'; actor uuid:=(f->>'actor')::uuid; req uuid:=gen_random_uuid(); result jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 -- A real session from a different table must not stand in for this seat.
 result:=public.resolve_floor_entry_arrival_v1(actor,gen_random_uuid(),
   p||jsonb_build_object('table_session_id',f#>>'{otherPayload,table_session_id}'),'confirm');
 IF result->>'status' IS DISTINCT FROM 'rejected' OR result->>'error' IS DISTINCT FROM 'seat_context_changed'
 THEN RAISE EXCEPTION 'wrong existing session was not rejected'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,req,p,'confirm');
 IF result->>'status' IS DISTINCT FROM 'confirmed' OR result->'already_confirmed' IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'first confirmation not accepted'; END IF;
 PERFORM set_config('vinpoker.test.arrival_result',result::text,false);
END $$;
COMMIT;

DO $$
DECLARE r jsonb:=current_setting('vinpoker.test.arrival_result')::jsonb;
BEGIN
 IF (SELECT count(*) FROM floor_private.entry_arrivals_v1)<>1
 OR (SELECT to_jsonb(a) FROM floor_private.entry_arrivals_v1 a LIMIT 1) IS DISTINCT FROM r->'attendance'
 THEN RAISE EXCEPTION 'stored attendance mismatch'; END IF;
END $$;

BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE f jsonb:=current_setting('vinpoker.test.arrival_fixture')::jsonb;
 r jsonb:=current_setting('vinpoker.test.arrival_result')::jsonb; result jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',f->>'peer',true);
 result:=public.get_floor_entry_arrival_v1((f->>'tour')::uuid,(f#>>'{payload,entry_id}')::uuid);
 IF result->>'status' IS DISTINCT FROM 'confirmed' OR result->'attendance' IS DISTINCT FROM r->'attendance'
 THEN RAISE EXCEPTION 'second Floor did not see the committed receipt'; END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'actor',true);
 result:=public.resolve_floor_entry_arrival_v1((f->>'actor')::uuid,(r->>'request_id')::uuid,f->'payload','read');
 IF result IS DISTINCT FROM r THEN RAISE EXCEPTION 'lost ACK read after commit changed'; END IF;
END $$;
COMMIT;

DELETE FROM public.club_floors WHERE user_id=(current_setting('vinpoker.test.arrival_fixture')::jsonb->>'actor')::uuid;
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE f jsonb:=current_setting('vinpoker.test.arrival_fixture')::jsonb;
 r jsonb:=current_setting('vinpoker.test.arrival_result')::jsonb; result jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',f->>'actor',true);
 result:=public.resolve_floor_entry_arrival_v1((f->>'actor')::uuid,(r->>'request_id')::uuid,f->'payload','read');
 IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' OR result ? 'attendance'
 THEN RAISE EXCEPTION 'replay disclosed receipt after revocation'; END IF;
 result:=public.get_floor_entry_arrival_v1((f->>'tour')::uuid,(f#>>'{payload,entry_id}')::uuid);
 IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' OR result ? 'attendance'
 THEN RAISE EXCEPTION 'reader disclosed receipt after revocation'; END IF;
END $$;
COMMIT;
SELECT public.floor_table_v3_assert(
 (SELECT count(*) FROM floor_private.entry_arrivals_v1)=1
 AND (SELECT count(*) FROM public.table_operation_receipts)=:original_count+2,
 'one attendance, one confirmation receipt, one rejected session receipt');
\echo PASS authenticated commit, exact peer read, foreign session rejection, recovery and revocation
