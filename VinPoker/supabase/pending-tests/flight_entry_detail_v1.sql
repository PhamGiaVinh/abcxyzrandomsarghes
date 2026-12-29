-- Disposable PG17 only. Inherit the existing 4831 test fixture and eligibility checks.
\set ON_ERROR_STOP on
\ir flight_entry_summary_v1.sql
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
ALTER TABLE public.tournaments ADD COLUMN name text DEFAULT 'Flight';
ALTER TABLE public.tournament_registrations ADD COLUMN created_at timestamptz DEFAULT '2026-12-29T09:00:00Z';
TRUNCATE tournament_entries,tournament_registrations,cashier_refund_requests;
\ir ../pending-migrations/20270129004831_flight_entry_summary_v1.sql
\ir ../pending-migrations/20270129004846_flight_entry_detail_v1.sql
CREATE FUNCTION detail(f text DEFAULT NULL,k text DEFAULT 'all',stamp timestamptz DEFAULT NULL,cursor_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.get_flight_entry_detail_v1(md5('club')::uuid,md5('B')::uuid,md5('event')::uuid,md5(f)::uuid,k,stamp,cursor_id)
$$;
SELECT set_config('fixture.actor',md5('owner')::text,false);
SELECT fixture_buy('B',1),fixture_buy('B',2),fixture_buy('C',1),fixture_buy('final',1),fixture_buy('A',1,0);
SET ROLE authenticated;
DO $$
DECLARE result jsonb:=detail();
BEGIN
 IF (result->>'count')::int IS DISTINCT FROM 3 OR (result#>>'{summary,event,uniquePlayers}')::int IS DISTINCT FROM 1
  OR jsonb_array_length(result->'flights')<>3 OR (detail('B')->>'count')::int<>2
  OR detail('B','again')#>>'{rows,0,code}' IS DISTINCT FROM 'REENTRY-B2'
  OR (detail('C','again')->>'count')::int<>0 OR detail('C','first')#>>'{rows,0,code}' IS DISTINCT FROM 'CASH-C1'
  OR detail('final') IS NOT NULL OR detail('other') IS NOT NULL
  OR result::text LIKE '%'||md5('person')::uuid::text||'%' THEN RAISE EXCEPTION 'bad drill'; END IF;
 IF has_function_privilege('anon','public.get_flight_entry_detail_v1(uuid,uuid,uuid,uuid,text,timestamptz,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'anon'; END IF;
 BEGIN PERFORM detail(NULL,'bad'); RAISE EXCEPTION 'invalid filter'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM detail(NULL,'all',now()); RAISE EXCEPTION 'partial cursor'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
INSERT INTO cashier_refund_requests VALUES(md5('B2')::uuid,'paid');
DO $$ BEGIN IF detail('B','again')->>'count' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'refund'; END IF; END $$;
INSERT INTO tournament_registrations(id,tournament_id,club_id,player_id,status,total_pay,reference_code)
 SELECT md5('receipt'||i)::uuid,md5('C')::uuid,md5('club')::uuid,md5('extra'||i)::uuid,'confirmed',9007199254740993,'CASH-X'||i
 FROM generate_series(1,25) i;
SET ROLE authenticated;
DO $$
DECLARE first_page jsonb:=detail('C'); last_page jsonb;
BEGIN
 last_page:=detail('C','all',(first_page#>>'{rows,24,created}')::timestamptz,(first_page#>>'{rows,24,id}')::uuid);
 IF first_page->>'more' IS DISTINCT FROM 'true' OR last_page->>'more' IS DISTINCT FROM 'false'
 OR jsonb_array_length(last_page->'rows')<>1 OR first_page::text NOT LIKE '%"9007199254740993"%'
 OR (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements((first_page->'rows')||(last_page->'rows')) x)<>26
 THEN RAISE EXCEPTION 'keyset'; END IF;
END $$;
RESET ROLE;
UPDATE tournament_registrations SET source_entry_id=md5('C1')::uuid WHERE id=md5('B1')::uuid;
DO $$ BEGIN IF detail() IS NOT NULL THEN RAISE EXCEPTION 'bad lineage'; END IF; END $$;
SELECT set_config('fixture.actor',md5('otherowner')::text,false);
SET ROLE authenticated;
DO $$ BEGIN PERFORM detail();RAISE EXCEPTION 'owner';EXCEPTION WHEN insufficient_privilege THEN NULL;END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004846_flight_entry_detail_v1.sql
DO $$ BEGIN IF to_regprocedure('public.get_flight_entry_detail_v1(uuid,uuid,uuid,uuid,text,timestamptz,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF; END $$;
