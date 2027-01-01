\set ON_ERROR_STOP on
-- Only run in a fresh disposable local PostgreSQL 17 cluster.
CREATE DATABASE vinpoker_test_arrival_508;
\connect vinpoker_test_arrival_508
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA floor_private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
$$ SELECT current_setting('test.actor')::uuid $$;
CREATE TABLE dealers(id uuid PRIMARY KEY, user_id uuid, club_id uuid, deleted_at timestamptz, status text);
CREATE TABLE dealer_attendance(id uuid PRIMARY KEY, dealer_id uuid, status text, check_out_time timestamptz,
  current_state text, pre_assigned_table_id uuid, pre_assigned_at timestamptz);
CREATE TABLE table_sessions(id uuid PRIMARY KEY, game_table_id uuid, club_id uuid, closed_at timestamptz);
CREATE TABLE game_tables(id uuid PRIMARY KEY, club_id uuid, table_name text);
CREATE TABLE dealer_assignments(id uuid PRIMARY KEY, club_id uuid, table_id uuid, table_session_id uuid,
  attendance_id uuid, assigned_at timestamptz, pre_assigned_attendance_id uuid, pre_assigned_at timestamptz,
  dealer_id uuid, status text, released_at timestamptz, swing_processed_at timestamptz);
CREATE TABLE swing_log(assignment_id uuid, club_id uuid, table_id uuid, outcome text, metadata jsonb);
CREATE TABLE dealer_swing_operator_requests(club_id uuid, table_id uuid, table_session_id uuid,
  assignment_id uuid, completed_at timestamptz, response jsonb);
\ir ../supabase/migrations/20261030050418_dealer_table_arrival_ack_v1.sql
CREATE FUNCTION fixture(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(n::text)::uuid $$;
SELECT set_config('test.actor',fixture(1)::text,false);
INSERT INTO dealers VALUES (fixture(2),fixture(1),fixture(3),null,'active');
INSERT INTO dealer_attendance VALUES (fixture(4),fixture(2),'checked_in');
INSERT INTO game_tables VALUES (fixture(5),fixture(3),'TEST');
INSERT INTO table_sessions VALUES (fixture(6),fixture(5),fixture(3));
INSERT INTO dealer_assignments VALUES (fixture(7),fixture(3),fixture(5),fixture(6),null,now(),fixture(4),'2026-01-01');
INSERT INTO floor_private.dealer_table_arrival_ack_v1 VALUES
  (fixture(7),fixture(6),fixture(4),fixture(2),fixture(1),'2026-01-02','2026-01-01',true);
UPDATE dealer_assignments SET released_at='2026-01-03', swing_processed_at='2026-01-03';
INSERT INTO dealer_assignments VALUES (fixture(8),fixture(3),fixture(5),fixture(6),fixture(4),
  '2026-01-03',null,null,fixture(2),'assigned');
INSERT INTO dealer_swing_operator_requests VALUES (fixture(3),fixture(5),fixture(6),fixture(7),now(),
  jsonb_build_object('outcome','swung','new_assignment_id',fixture(8)));
CREATE FUNCTION check_arrival(expected boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE rows_json jsonb := dealer_get_table_arrivals_v1(fixture(2));
BEGIN
  IF jsonb_array_length(rows_json) <> 1 OR (rows_json->0->>'acknowledged_at')::timestamptz
    IS DISTINCT FROM (CASE WHEN expected THEN '2026-01-02'::timestamptz END)
  THEN RAISE EXCEPTION 'Unexpected arrival %',rows_json; END IF;
END $$;
SELECT check_arrival(false);
\ir ../supabase/pending-migrations/20270128000508_dealer_arrival_manual_receipt_v1.sql
SELECT md5(replace(pg_get_functiondef('public.dealer_get_table_arrivals_v1(uuid)'::regprocedure),chr(13),''));
SELECT check_arrival(true);
DO $$
DECLARE field text;
BEGIN
  FOREACH field IN ARRAY ARRAY['club_id','table_id','table_session_id','assignment_id','completed_at','response']
  LOOP
    BEGIN
      EXECUTE format('UPDATE dealer_swing_operator_requests SET %I = NULL',field);
      PERFORM check_arrival(false);
      RAISE SQLSTATE 'Z0001';
    EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
    END;
  END LOOP;
  PERFORM set_config('test.actor',fixture(99)::text,true);
  BEGIN
    PERFORM dealer_get_table_arrivals_v1(fixture(2));
    RAISE EXCEPTION 'Wrong dealer allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
BEGIN;
UPDATE dealer_swing_operator_requests SET response = response || '{"outcome":"failed"}';
SELECT check_arrival(false);
UPDATE dealer_swing_operator_requests SET response = jsonb_build_object('outcome','swung','new_assignment_id',fixture(9));
SELECT check_arrival(false);
INSERT INTO swing_log VALUES (fixture(7),fixture(3),fixture(5),'swung',
  jsonb_build_object('type','pre_assigned_swing','new_assignment_id',fixture(8),'incoming_attendance_id',fixture(4)));
SELECT check_arrival(true);
ROLLBACK;
\ir ../supabase/pending-migrations/ROLLBACK_20270128000508_dealer_arrival_manual_receipt_v1.sql
SELECT check_arrival(false);
\echo arrival-508-rollback-ok
