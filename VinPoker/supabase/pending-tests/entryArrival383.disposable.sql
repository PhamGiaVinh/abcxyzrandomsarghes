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
