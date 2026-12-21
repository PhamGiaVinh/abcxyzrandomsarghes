-- V06 mixed settlement. Run as a read-only catalog query before reviewing a target.
-- Match checks to the deployed handler before classifying a release blocker.
-- intent_route_service_only is required for the VINQ routing candidate. The
-- verified sepay-reconcile v44 does not call that RPC. Recheck after any change
-- to Edge source. Do not deploy routing v2 solely to satisfy the v44 check.
-- Even all true cannot prove delivery, authorize a rollout or replace runtime tests.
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
), expected(signature, body_md5) AS (
  -- LF-normalized prosrc in migration 20261103040730. No function text is returned.
  VALUES
    ('public.fn_dispatch_push()', 'b5b21ca914a975e2a9866286b43c4dfd'),
    ('private.notification_push_payload_v1(public.notifications)', '4f0eb2d54f9249df470cc9dc0709522d'),
    ('public.claim_notification_push_v1(uuid)', 'ce5acd34b088955c8dac71108dfa2010'),
    ('public.finish_notification_push_v1(uuid,uuid,text,uuid)', '7f111cca3161f637fe57bd3b9ec4d4b8')
), dispatch_checks AS (
  SELECT EXISTS (
    SELECT FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = to_regclass('public.notifications')
      AND t.tgname = 'trg_dispatch_push' AND t.tgfoid = to_regprocedure('public.fn_dispatch_push()')
      AND t.tgenabled IN ('O','A') AND t.tgtype = 5 AND NOT t.tgisinternal
  ) AS push_after_insert,
  EXISTS (
    SELECT FROM supabase_migrations.schema_migrations
    WHERE version = '20261103040730' AND name = 'notification_push_outbox_actual_predecessor_v1'
  ) AS outbox_ledger,
  EXISTS (
    SELECT FROM pg_catalog.pg_class c
    WHERE c.oid = to_regclass('private.notification_push_outbox_v1')
      AND c.relkind = 'r' AND c.relrowsecurity
  ) AS outbox_rls,
  NOT EXISTS (
    SELECT FROM expected e
    LEFT JOIN pg_catalog.pg_proc p ON p.oid = to_regprocedure(e.signature)
    WHERE md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM e.body_md5
  ) AS outbox_bodies,
  EXISTS (
    SELECT FROM pg_catalog.pg_proc p
    WHERE p.oid = to_regprocedure('public.cashier_route_verified_intent_bank_v2(uuid,boolean)')
      AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
  ) AS intent_route_service_only
)
SELECT to_jsonb(f) || to_jsonb(d) AS dependency_checks
FROM floor_checks f CROSS JOIN dispatch_checks d;
