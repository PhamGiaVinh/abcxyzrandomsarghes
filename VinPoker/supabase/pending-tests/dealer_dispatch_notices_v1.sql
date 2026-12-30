\set ON_ERROR_STOP on
-- Isolated PG17 only, with authenticated, service_role and anon roles.
DO $$ BEGIN
 IF current_database() <> 'test_dealer_dispatch_notices_v1' OR to_regclass('public.dealers') IS NOT NULL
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
-- BEGIN LOCAL ARRIVAL FIXTURE
CREATE FUNCTION public.dealer_get_table_arrivals_v1(p_dealer_id uuid) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_array(jsonb_build_object('assignment_id',public.test_id(6),'table_session_id',public.test_id(4),
 'attendance_id',public.test_id(7),'dispatch_at','2026-12-29T12:00:00Z','table_name','Table 12','incoming',true))
$$;
-- END LOCAL ARRIVAL FIXTURE
\ir ../migrations/20270129004845_dealer_dispatch_notices_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004845_dealer_dispatch_notices_v1.sql
\ir ../migrations/20270129004845_dealer_dispatch_notices_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000002';
DO $$
DECLARE notices jsonb; seen timestamptz; ts timestamptz:='2026-12-29T12:00:00Z'; i int;
BEGIN
 IF has_function_privilege('anon','public.dealer_dispatch_notices_v1(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon'; END IF;
 notices:=public.dealer_dispatch_notices_v1(public.test_id(3),public.test_id(1));
 IF notices#>>'{rows,0,tournament}' IS DISTINCT FROM 'Main Event' OR notices#>>'{rows,0,table}' IS DISTINCT FROM 'Table 12'
 OR notices#>>'{rows,0,seen}' IS NOT NULL THEN RAISE EXCEPTION 'scope'; END IF;
 FOR i IN 1..7 LOOP
   BEGIN
     PERFORM public.dealer_dispatch_seen_v1(
      public.test_id(CASE WHEN i=1 THEN 20 ELSE 3 END),public.test_id(CASE WHEN i=2 THEN 20 ELSE 1 END),
      public.test_id(CASE WHEN i=3 THEN 20 ELSE 6 END),public.test_id(CASE WHEN i=4 THEN 20 ELSE 4 END),
      public.test_id(CASE WHEN i=5 THEN 20 ELSE 7 END),CASE WHEN i=6 THEN ts+interval '1 second' ELSE ts END,i<>7);
     RAISE EXCEPTION 'wrong dispatch %',i;
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 seen:=public.dealer_dispatch_seen_v1(public.test_id(3),public.test_id(1),public.test_id(6),public.test_id(4),public.test_id(7),ts,true);
 IF seen IS NULL OR seen IS DISTINCT FROM public.dealer_dispatch_seen_v1(public.test_id(3),public.test_id(1),public.test_id(6),public.test_id(4),public.test_id(7),ts,true)
 THEN RAISE EXCEPTION 'duplicate'; END IF;
 PERFORM set_config('test.actor',public.test_id(9)::text,false);
 BEGIN PERFORM public.dealer_dispatch_notices_v1(public.test_id(3),public.test_id(1)); RAISE EXCEPTION 'wrong actor';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.tournaments SET club_id=public.test_id(9);
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF public.dealer_dispatch_notices_v1(public.test_id(3),public.test_id(1))#>>'{rows,0,tournament}' IS NOT NULL THEN RAISE EXCEPTION 'foreign tournament'; END IF;
 IF public.dealer_dispatch_notices_v1(public.test_id(3),public.test_id(1))#>>'{rows,0,seen}' IS NULL THEN RAISE EXCEPTION 'receipt missing'; END IF;
END $$;
RESET ROLE;
UPDATE public.table_sessions SET closed_at=now();
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.dealer_dispatch_seen_v1(public.test_id(3),public.test_id(1),public.test_id(6),public.test_id(4),public.test_id(7),'2026-12-29T12:00:00Z',true); RAISE EXCEPTION 'closed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.dealers SET status='inactive';
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.dealer_dispatch_notices_v1(public.test_id(3),public.test_id(1)); RAISE EXCEPTION 'inactive';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM private.dealer_dispatch_reads_v1)<>1 THEN RAISE EXCEPTION 'extra rows'; END IF;
END $$;
