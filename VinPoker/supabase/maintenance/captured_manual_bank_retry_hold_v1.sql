-- CRITICAL controlled hold for the exact original227-equivalent retry body.
-- Stop its service scheduling before applying. This suspends future retries;
-- it does not restore an older writer or undo any existing financial/seat fact.
-- Re-enable only through a reviewed forward grant after the cause is resolved.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
SET LOCAL search_path='';
DO $hold$
DECLARE target regprocedure:=pg_catalog.to_regprocedure('public.cashier_retry_paid_seating_v1(boolean,integer)');
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=target
  AND p.proowner='postgres'::regrole AND p.prokind='f' AND p.prosecdef AND p.provolatile='v'
  AND p.proconfig=ARRAY['search_path=public, pg_temp']::text[]
  AND p.proacl::text='{postgres=X/postgres,service_role=X/postgres}'
  AND pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),''))='cf481e985d741538e462d3113a7c1ff3')
 THEN RAISE EXCEPTION 'captured_bank_retry_hold_drift';END IF;
END $hold$;
REVOKE EXECUTE ON FUNCTION public.cashier_retry_paid_seating_v1(boolean,integer) FROM service_role;
COMMIT;
