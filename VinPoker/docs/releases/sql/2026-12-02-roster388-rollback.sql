-- Scoped approved target only. Revert the query-local performance setting.
-- Retain function body, rights and all business facts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $guard$
DECLARE target regprocedure:=to_regprocedure('public.get_floor_tournament_table_roster_v7(uuid)');
BEGIN
 IF current_user<>'postgres' OR target IS NULL
 OR (SELECT proowner FROM pg_proc WHERE oid=target)<>'postgres'::regrole
 OR (SELECT proconfig FROM pg_proc WHERE oid=target) IS DISTINCT FROM ARRAY['search_path=""','jit=off']::text[]
 OR md5(replace(replace(pg_get_functiondef(target),chr(13),''),E' SET jit TO ''off''\n',''))<>'a4e83d95ef8e43fef6c1df46fabb1a40'
 THEN RAISE EXCEPTION 'floor388_rollback_drift';END IF;
 ALTER FUNCTION public.get_floor_tournament_table_roster_v7(uuid) RESET jit;
END $guard$;
COMMIT;
