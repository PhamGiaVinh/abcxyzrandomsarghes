-- V06: inspect the 373 parent before the amendment and waste reporting stages.
-- Metadata only. These checks do not approve migration or enable source capture.
WITH expected(signature, definition_hash, acl) AS (VALUES
  ('public.fnb_get_report(timestamptz,timestamptz,uuid)','c0bf4dc05d64f951a551f5778a5d9ba9','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public.fnb_create_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,uuid,uuid)','e20111c84f735ba2c5b730240b93eafc','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public.fnb_create_comp_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,text)','0e6668213a67172a6fc0eefe41f7f5b9','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('floor_private.fnb_cancel_cogs_reversal_v1(uuid,bigint,timestamptz)','82f7b9c2d61876c03f2cb74133a85bec','{postgres=X/postgres}')
), parents AS (
 SELECT e.signature, p.oid IS NOT NULL AS present,
   p.proowner IS NOT DISTINCT FROM 'postgres'::regrole AS owner_matches,
   md5(replace(pg_get_functiondef(p.oid),chr(13),'')) IS NOT DISTINCT FROM e.definition_hash AS body_matches,
   p.proacl::text IS NOT DISTINCT FROM e.acl AS acl_matches
 FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid = to_regprocedure(e.signature)
), checks AS (
 SELECT NOT EXISTS (
   SELECT FROM supabase_migrations.schema_migrations WHERE version = '20270128000373'
 ) AS slot_free,
 EXISTS (
   SELECT FROM pg_catalog.pg_namespace WHERE nspname = 'floor_private' AND nspowner = 'postgres'::regrole
 ) AS private_owner,
 to_regclass('floor_private.fnb_order_source_snapshot_v1') IS NULL AS snapshot_free,
 NOT EXISTS (
   SELECT FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE (n.nspname = 'floor_private' AND p.proname IN ('fnb_source_immutable_v1',
     'fnb_source_setting_guard_v1','capture_fnb_order_source_v1','fnb_recognition_facts_v1'))
     OR (n.nspname = 'public' AND p.proname = 'fnb_get_source_attribution_v1')
 ) AS functions_free,
 to_regclass('public.fnb_settings') IS NOT NULL AND NOT EXISTS (
   SELECT FROM pg_catalog.pg_attribute WHERE attrelid = to_regclass('public.fnb_settings')
     AND attname = 'source_snapshot_enabled' AND NOT attisdropped
 ) AS settings_ready
)
SELECT to_jsonb(c) AS catalog,
 (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.signature) FROM parents p) AS parents
FROM checks c;
