-- CRITICAL draft on the 414 ticket-reversal classifier. Evaluate receipt validation and classification once per row across all aggregates.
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
  IF body IS NULL OR md5(body) <> '3002fb38096ee7248b00b115f9334f97' THEN
    RAISE EXCEPTION 'finance426_apply_parent_drift';
  END IF;

  body := replace(body, 'WITH receipts AS (', 'WITH receipts AS MATERIALIZED (');
  body := replace(body, 'classified AS (', 'classified AS MATERIALIZED (');
  IF md5(body) <> '55384b220aa5983c6f949bc55dd23074' THEN
    RAISE EXCEPTION 'finance426_apply_rewrite_drift';
  END IF;
  EXECUTE body;
  IF md5(replace(pg_get_functiondef(fn), chr(13), '')) <> '55384b220aa5983c6f949bc55dd23074' THEN
    RAISE EXCEPTION 'finance426_apply_catalog_drift';
  END IF;
END $patch$;
COMMIT;
