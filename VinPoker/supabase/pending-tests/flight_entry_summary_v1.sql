-- Disposable PostgreSQL only. Never run against a project database.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database() NOT IN ('test_flight_entry_summary_v1','test_flight_entry_detail_v1') OR to_regclass('public.clubs') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('fixture.actor',true)::uuid $$;
CREATE TABLE public.clubs(id uuid PRIMARY KEY, owner_id uuid);
CREATE TABLE public.tournaments(id uuid PRIMARY KEY, club_id uuid, event_id uuid, phase text);
CREATE TABLE public.tournament_entries(id uuid PRIMARY KEY, tournament_id uuid, player_id uuid, status text);
CREATE TABLE public.tournament_registrations(id uuid PRIMARY KEY, tournament_id uuid, club_id uuid, player_id uuid, status text, source_entry_id uuid, total_pay bigint,reference_code text);
CREATE TABLE public.cashier_refund_requests(registration_id uuid, status text);
INSERT INTO clubs VALUES (md5('club')::uuid,md5('owner')::uuid),(md5('other')::uuid,md5('otherowner')::uuid);
INSERT INTO tournaments SELECT md5(f)::uuid,md5('club')::uuid,md5('event')::uuid,CASE WHEN f='final' THEN 'final' ELSE 'flight' END FROM unnest(ARRAY['A','B','C','final']) f;
CREATE FUNCTION fixture_buy(f text, n int, pay int DEFAULT 100) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO tournament_entries VALUES(md5(f||n)::uuid,md5(f)::uuid,md5('person')::uuid,'busted');
 INSERT INTO tournament_registrations VALUES(md5(f||n)::uuid,md5(f)::uuid,md5('club')::uuid,md5('person')::uuid,'confirmed',CASE WHEN n>1 THEN md5(f||(n-1))::uuid END,pay,CASE WHEN n>1 THEN 'REENTRY-' ELSE 'CASH-' END||f||n);
END $$;
\ir ../migrations/20270129004831_flight_entry_summary_v1.sql
SELECT set_config('fixture.actor',md5('owner')::text,false);
CREATE FUNCTION verify(f text, buys int, again int, people int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE data jsonb;
BEGIN
 data:=public.get_flight_entry_summary_v1(md5('club')::uuid,md5('B')::uuid)->f;
 IF data IS DISTINCT FROM jsonb_build_object('buys',buys,'firstEntries',buys-again,'reentries',again,'uniquePlayers',people) THEN RAISE EXCEPTION 'bad summary %',data; END IF;
END $$;
SELECT fixture_buy('B',1),fixture_buy('B',2),fixture_buy('C',1);
SET ROLE authenticated;
BEGIN READ ONLY;
SELECT verify('flight',2,1,1),verify('event',3,1,1);
DO $$ DECLARE summary jsonb:=get_flight_entry_summary_v1(md5('club')::uuid,md5('C')::uuid); BEGIN
 IF summary->'flight' IS DISTINCT FROM '{"buys":1,"firstEntries":1,"reentries":0,"uniquePlayers":1}'::jsonb
 OR summary->'event' IS DISTINCT FROM '{"buys":3,"firstEntries":2,"reentries":1,"uniquePlayers":1}'::jsonb
 THEN RAISE EXCEPTION 'flight C must start a new buy sequence'; END IF;
END $$;
COMMIT;
\echo PASS B=2/1 C=1/0 event=3/1 one player
RESET ROLE;
SELECT fixture_buy('C',2),fixture_buy('C',3),fixture_buy('B',3);
SELECT verify('event',6,4,1);
TRUNCATE tournament_registrations,tournament_entries;
SELECT fixture_buy('A',1),fixture_buy('B',1),fixture_buy('C',1);
SELECT verify('event',3,0,1);
SELECT fixture_buy('final',1);
SELECT verify('event',3,0,1);
SELECT fixture_buy('A',2,0),fixture_buy('B',2),fixture_buy('C',2);
UPDATE tournament_registrations SET status='cancelled' WHERE id=md5('B2')::uuid;
INSERT INTO cashier_refund_requests VALUES(md5('C2')::uuid,'paid'),(md5('C2')::uuid,'paid');
SELECT verify('event',3,0,1);
UPDATE tournament_registrations SET source_entry_id=md5('C1')::uuid WHERE id=md5('B1')::uuid;
DO $$ BEGIN
 IF (public.get_flight_entry_summary_v1(md5('club')::uuid,md5('B')::uuid)->'event') IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'invalid origin'; END IF;
 IF has_function_privilege('anon','public.get_flight_entry_summary_v1(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon';END IF;
END $$;
SELECT set_config('fixture.actor',md5('otherowner')::text,false);
SET ROLE authenticated;
DO $$ BEGIN
 PERFORM public.get_flight_entry_summary_v1(md5('club')::uuid,md5('B')::uuid);
 RAISE EXCEPTION 'cross club allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004831_flight_entry_summary_v1.sql
DO $$ BEGIN IF to_regprocedure('public.get_flight_entry_summary_v1(uuid,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF; END $$;
