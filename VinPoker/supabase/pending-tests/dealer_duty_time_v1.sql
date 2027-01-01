\set ON_ERROR_STOP on
-- Isolated PG17 only, with authenticated, service_role and anon roles.
DO $$ BEGIN
 IF current_database() <> 'test_dealer_duty_time_v1' OR to_regclass('public.dealers') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE TABLE public.dealers(id uuid PRIMARY KEY,user_id uuid,club_id uuid,status text,deleted_at timestamptz);
CREATE TABLE public.table_sessions(id uuid PRIMARY KEY,club_id uuid,tournament_id uuid,closed_at timestamptz,game_table_id uuid);
CREATE TABLE public.tournaments(id uuid PRIMARY KEY,club_id uuid,name text,deleted_at timestamptz);
CREATE FUNCTION public.test_id(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
 SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
INSERT INTO public.dealers VALUES(public.test_id(1),public.test_id(2),public.test_id(3),'active',NULL);
INSERT INTO public.table_sessions VALUES(public.test_id(4),public.test_id(3),public.test_id(5),NULL,public.test_id(8));
INSERT INTO public.tournaments VALUES(public.test_id(5),public.test_id(3),'Main Event',NULL);
CREATE SCHEMA floor_private;
CREATE TABLE public.dealer_assignments(id uuid PRIMARY KEY, table_id uuid,table_session_id uuid,club_id uuid,assigned_at timestamptz,attendance_id uuid,
 pre_assigned_attendance_id uuid,pre_assigned_at timestamptz, status text,released_at timestamptz,dealer_id uuid);
CREATE TABLE public.dealer_attendance(id uuid PRIMARY KEY,dealer_id uuid,status text,check_out_time timestamptz,current_state text,pre_assigned_table_id uuid,pre_assigned_at timestamptz);
CREATE TABLE public.game_tables(id uuid,club_id uuid,table_name text);
CREATE TABLE public.swing_log(assignment_id uuid,club_id uuid,table_id uuid,outcome text,metadata jsonb);
INSERT INTO public.dealer_assignments VALUES(test_id(6),test_id(8),test_id(4),test_id(3),now(),NULL,test_id(7),'2026-12-29T12:00:00Z','assigned',NULL,NULL);
INSERT INTO public.game_tables VALUES(test_id(8),test_id(3),'Table 12');
INSERT INTO public.dealer_attendance VALUES(test_id(7),test_id(1),'checked_in',NULL,'pre_assigned',test_id(8),'2026-12-29T12:00:00Z');
ALTER TABLE dealer_assignments ADD COLUMN swing_processed_at timestamptz;
ALTER TABLE dealer_attendance ADD COLUMN check_in_time timestamptz;
CREATE TABLE dealer_breaks(id uuid, assignment_id uuid, attendance_id uuid, club_id uuid, break_start timestamptz, break_end timestamptz);
CREATE TABLE dealer_meal_breaks(attendance_id uuid, dealer_id uuid, club_id uuid, break_start timestamptz, break_end timestamptz, status text);
-- The harness loads the original arrival reader, never a synthetic success response.
\ir ../migrations/20261030050418_dealer_table_arrival_ack_v1.sql
\ir ../migrations/20270129004845_dealer_dispatch_notices_v1.sql
\ir ../migrations/20270129004847_dealer_duty_time_v1.sql
\if :{?dispatch_race}
\! node supabase/pending-tests/dealer_dispatch_race_v1.mjs
\if :SHELL_ERROR
 DO $$ BEGIN RAISE EXCEPTION 'dispatch race failed'; END $$;
\endif
\endif

SET test.actor='00000000-0000-4000-8000-000000000002';
SET ROLE authenticated;
DO $$ BEGIN
 IF has_function_privilege('anon','public.dealer_duty_time_v1(uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.dealer_duty_time_v1(uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected grant'; END IF;
 BEGIN
  PERFORM dealer_duty_time_v1(test_id(99),test_id(1));
  RAISE EXCEPTION 'wrong club accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
CREATE FUNCTION public.check_duty(expected text, mins int DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v jsonb := dealer_duty_time_v1(test_id(3),test_id(1));
BEGIN
 IF v->>'actor' IS DISTINCT FROM test_id(2)::text OR v->>'club' IS DISTINCT FROM test_id(3)::text
 OR v->>'dealer' IS DISTINCT FROM test_id(1)::text OR v->'rows' IS DISTINCT FROM dealer_get_table_arrivals_v1(test_id(1))
 OR v#>>'{duty,kind}' IS DISTINCT FROM expected OR (v#>>'{duty,minutes}')::int IS DISTINCT FROM mins
 THEN RAISE EXCEPTION 'wrong duty, expected % % got %', expected,mins,v; END IF;
END $$;
BEGIN;
UPDATE dealer_attendance SET check_in_time=now()-interval '2 hours';
SELECT check_duty(NULL);
UPDATE dealer_assignments SET attendance_id=test_id(7),assigned_at=now()-interval '23 min',pre_assigned_attendance_id=NULL;
UPDATE dealer_attendance SET current_state='assigned';
SELECT check_duty(NULL);
INSERT INTO floor_private.dealer_table_arrival_ack_v1
SELECT id,table_session_id,attendance_id,test_id(1),test_id(2),now()-interval '20 min 15 seconds',assigned_at,false,NULL FROM dealer_assignments;
SET LOCAL ROLE authenticated;
SELECT check_duty('table',20);
SELECT check_duty('table',20);
RESET ROLE;
SAVEPOINT handover;
-- Arrival at the next table before the actual switch is not table time.
UPDATE floor_private.dealer_table_arrival_ack_v1 SET incoming=true,handover_at=now()-interval '5 minutes 12 seconds';
UPDATE dealer_assignments SET status='completed',released_at=now()-interval '5 minutes 12 seconds';
INSERT INTO dealer_assignments(id,table_id,table_session_id,club_id,assigned_at,attendance_id,status,dealer_id)
VALUES(test_id(12),test_id(8),test_id(4),test_id(3),now()-interval '5 minutes 12 seconds',test_id(7),'assigned',test_id(1));
SELECT check_duty(NULL);
INSERT INTO swing_log VALUES(test_id(6),test_id(3),test_id(8),'swung',
 jsonb_build_object('type','pre_assigned_swing','new_assignment_id',test_id(12),'incoming_attendance_id',test_id(7)));
SELECT check_duty('table',5);
ROLLBACK TO handover;
UPDATE table_sessions SET closed_at=now();
SELECT check_duty(NULL);
UPDATE table_sessions SET closed_at=NULL;
UPDATE dealer_attendance SET current_state='on_break';
INSERT INTO dealer_breaks VALUES(test_id(23),test_id(6),NULL,test_id(3),now()-interval '17 min 10 sec',NULL);
SELECT check_duty(NULL);
UPDATE dealer_assignments SET status='completed',released_at=now()-interval '17 min 10 sec';
SELECT check_duty('rest',17);
UPDATE dealer_breaks SET club_id=test_id(22);
SELECT check_duty(NULL);
UPDATE dealer_breaks SET club_id=test_id(3);
INSERT INTO dealer_breaks SELECT * FROM dealer_breaks;
SELECT check_duty(NULL);
UPDATE dealer_breaks SET break_end=now();
SELECT check_duty(NULL);
INSERT INTO dealer_meal_breaks VALUES(test_id(7),test_id(1),test_id(3),now()-interval '8 minutes 20 sec',NULL,'active');
SELECT check_duty('meal',8);
UPDATE dealer_meal_breaks SET break_start=now()+interval '30 min';
SELECT check_duty(NULL);
UPDATE dealer_meal_breaks SET break_start=now()-interval '8 min';
UPDATE dealer_attendance SET check_out_time=now();
SELECT check_duty(NULL);
UPDATE dealer_attendance SET check_out_time=NULL;
INSERT INTO dealer_attendance(id,dealer_id,status,check_in_time) VALUES(test_id(10),test_id(1),'checked_in',now());
SELECT check_duty(NULL);
ROLLBACK;
DO $$ BEGIN
 PERFORM set_config('test.actor',test_id(5)::text,true);
 BEGIN
  PERFORM dealer_duty_time_v1(test_id(3),test_id(1));
  RAISE EXCEPTION 'wrong actor accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE dealers SET status='inactive';
DO $$ BEGIN
 BEGIN
  PERFORM dealer_duty_time_v1(test_id(3),test_id(1));
  RAISE EXCEPTION 'inactive dealer accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\ir ../pending-migrations/ROLLBACK_20270129004847_dealer_duty_time_v1.sql
DO $$ BEGIN
 IF to_regprocedure('public.dealer_duty_time_v1(uuid,uuid)') IS NOT NULL
 OR to_regprocedure('public.dealer_get_table_arrivals_v1(uuid)') IS NULL
 THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;
\echo PASS-duty-and-rollback
\if :{?dispatch_race}
-- Receipts now exist. Keep the dispatch schema as required by the rollback guard.
\else
\ir ../pending-migrations/ROLLBACK_20270129004845_dealer_dispatch_notices_v1.sql
\endif
