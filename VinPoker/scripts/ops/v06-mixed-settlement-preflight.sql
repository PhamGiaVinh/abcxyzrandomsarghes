-- V06 mixed settlement. Run as a read-only catalog query before reviewing a target.
-- Any false value requires investigation. Even all true cannot prove delivery,
-- authorize a rollout or replace the runtime seat/receipt checks.
WITH floor_checks AS (
  SELECT EXISTS (
    SELECT FROM supabase_migrations.schema_migrations WHERE version = '20270128000013'
  ) AS floor_ledger,
  EXISTS (
    SELECT FROM pg_catalog.pg_class c
    WHERE c.oid = to_regclass('floor_private.table_mode_requests_v1')
      AND c.relkind = 'r' AND c.relrowsecurity
  ) AS floor_table_rls,
  EXISTS (
    SELECT FROM pg_catalog.pg_index i
    WHERE i.indexrelid = to_regclass('floor_private.table_mode_requests_one_pending_v1')
      AND i.indrelid = to_regclass('floor_private.table_mode_requests_v1')
      AND i.indisunique AND i.indisvalid AND i.indisready AND i.indpred IS NOT NULL
  ) AS floor_pending_index,
  to_regprocedure('floor_private.resolve_table_mode_request_v1(uuid)') IS NOT NULL AS floor_resolver,
  EXISTS (
    SELECT FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = to_regclass('public.tournament_hands')
      AND t.tgname = 'trg_mode_before_new_hand_v1'
      AND t.tgfoid = to_regprocedure('floor_private.table_mode_boundary_v1()')
      AND t.tgenabled IN ('O','A') AND t.tgtype = 7 AND NOT t.tgisinternal
  ) AS floor_before_insert
), dispatch_checks AS (
  SELECT EXISTS (
    SELECT FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = to_regclass('public.notifications')
      AND t.tgname = 'trg_dispatch_push' AND p.proname = 'fn_dispatch_push'
      AND t.tgenabled IN ('O','A') AND (t.tgtype & 5) = 5 AND NOT t.tgisinternal
      AND position('net.http_post' IN p.prosrc) > 0
  ) AS push_insert_hook,
  EXISTS (
    SELECT FROM pg_catalog.pg_depend d
    JOIN pg_catalog.pg_extension e ON e.oid = d.refobjid
    WHERE d.classid = 'pg_catalog.pg_proc'::regclass
      AND d.objid = to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)')
      AND d.refclassid = 'pg_catalog.pg_extension'::regclass
      AND d.deptype = 'e' AND e.extname = 'pg_net'
  ) AS http_post_owned_by_pg_net
)
SELECT to_jsonb(f) || to_jsonb(d) AS dependency_checks
FROM floor_checks f CROSS JOIN dispatch_checks d;
