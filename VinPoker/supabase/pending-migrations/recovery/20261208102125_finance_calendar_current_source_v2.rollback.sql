-- Owner-approved rollback candidate only; preserves V1 and all business data.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $verified$ DECLARE p pg_catalog.pg_proc%ROWTYPE; BEGIN
 SELECT * INTO p FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.get_club_finance_summary_v2(date,date,uuid)');
 IF current_user<>'postgres' OR p.oid IS NULL
 OR pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),'')) IS DISTINCT FROM 'e6195e0be21c7bf8a684f12f8d39ca34'
 OR pg_catalog.pg_get_userbyid(p.proowner)<>'postgres' OR p.prosecdef
 OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
 THEN RAISE EXCEPTION 'finance_calendar_rollback_catalog_drift';END IF;
END $verified$;
DROP FUNCTION public.get_club_finance_summary_v2(date,date,uuid);
COMMIT;
