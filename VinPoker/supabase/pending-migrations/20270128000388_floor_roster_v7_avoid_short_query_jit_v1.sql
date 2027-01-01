-- CLI scaffold: 20261201193412; checked forward388 follows387.
-- TEST paired profile: identical53-table roster, JIT on534-843ms vs off39-42ms; same payload hash.
-- Scope: only this short read RPC opts out of compilation; no body/ACL/data change.
-- ROLLBACK: after verifying this exact function body/ACL and jit=off,
-- ALTER FUNCTION public.get_floor_tournament_table_roster_v7(uuid) RESET jit;
-- Production application/rollback require the reviewed release runbook and GO.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $guard$
DECLARE
 target regprocedure := to_regprocedure('public.get_floor_tournament_table_roster_v7(uuid)');
 before_row record;
 after_row record;
 definition_hash text;
BEGIN
 IF target IS NULL OR current_user <> 'postgres' THEN
  RAISE EXCEPTION 'floor388_missing_function_or_wrong_operator';
 END IF;
 SELECT * INTO STRICT before_row FROM pg_catalog.pg_proc WHERE oid=target;
 -- Strip only the exact desired function-local setting for safe idempotent replay.
 SELECT md5(replace(replace(pg_get_functiondef(target),chr(13),''),
   E' SET jit TO ''off''\n','')) INTO definition_hash;
 IF definition_hash <> 'a4e83d95ef8e43fef6c1df46fabb1a40'
  OR array_remove(before_row.proconfig,'jit=off') IS DISTINCT FROM ARRAY['search_path=""']::text[]
  OR before_row.proowner <> 'postgres'::regrole
  OR NOT has_function_privilege('authenticated',target,'EXECUTE')
  OR has_function_privilege('anon',target,'EXECUTE')
  OR has_function_privilege('service_role',target,'EXECUTE')
 THEN
  RAISE EXCEPTION 'floor388_definition_or_config_drift';
 END IF;
 ALTER FUNCTION public.get_floor_tournament_table_roster_v7(uuid) SET jit TO off;
 SELECT * INTO STRICT after_row FROM pg_catalog.pg_proc WHERE oid=target;
 IF (to_jsonb(after_row)-'proconfig') IS DISTINCT FROM (to_jsonb(before_row)-'proconfig')
  OR array_remove(after_row.proconfig,'jit=off') IS DISTINCT FROM array_remove(before_row.proconfig,'jit=off')
  OR NOT after_row.proconfig @> ARRAY['jit=off']::text[]
 THEN
  RAISE EXCEPTION 'floor388_unexpected_metadata_change';
 END IF;
END $guard$;
COMMIT;
