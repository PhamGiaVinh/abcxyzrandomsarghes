-- CRITICAL draft on the 414 ticket-reversal classifier. Restore the original CTE plan.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $patch$
DECLARE
  fn regprocedure := 'floor_private.tour_revenue_live_source_v1(uuid)'::regprocedure;
  body text;
BEGIN
  SELECT replace(pg_get_functiondef(p.oid), chr(13), '') INTO body
  FROM pg_proc p
  WHERE p.oid = fn AND pg_get_userbyid(p.proowner) = 'postgres'
    AND p.prosecdef AND p.provolatile = 's'
    AND p.proconfig = ARRAY['search_path=""']::text[]
    AND p.proacl::text = '{postgres=X/postgres}';
  IF body IS NULL OR md5(body) <> '55384b220aa5983c6f949bc55dd23074' THEN
    RAISE EXCEPTION 'finance426_rollback_parent_drift';
  END IF;

  body := replace(body, 'WITH receipts AS MATERIALIZED (', 'WITH receipts AS (');
  body := replace(body, 'classified AS MATERIALIZED (', 'classified AS (');
  IF md5(body) <> '3002fb38096ee7248b00b115f9334f97' THEN
    RAISE EXCEPTION 'finance426_rollback_rewrite_drift';
  END IF;
  EXECUTE body;
  IF md5(replace(pg_get_functiondef(fn), chr(13), '')) <> '3002fb38096ee7248b00b115f9334f97' THEN
    RAISE EXCEPTION 'finance426_rollback_catalog_drift';
  END IF;
END $patch$;
COMMIT;
