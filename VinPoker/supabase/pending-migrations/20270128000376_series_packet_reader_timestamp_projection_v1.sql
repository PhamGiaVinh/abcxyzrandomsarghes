-- Series packet reader: project server schedule/freeze timestamps in the existing
-- millisecond DTO format. Request validators and persisted raw timestamps stay unchanged.
-- Only the owner-scoped reader changes; no row, ACL, ownership or scoring-rule rewrite.
-- ROLLBACK: after packet adoption, keep this compatible reader while rolling back
-- the UI/research flag or writer. Do not restore a reader known to reject existing
-- microsecond server timestamps. If repair is needed, use a reviewed forward migration;
-- preserve every packet/snapshot/audit and the readable path. Owner-gated production.
BEGIN;
DO $migration$
DECLARE item record; function_oid oid; definition text; observed_hash text; matching_count integer;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('series_get_decision_event_state_v1','fda6b76ec6135f955dde7a266d5b2c84','265939e06cba3f08ee6bc3bbb1180450','public._series_canonical_timestamptz_v1(v_event.start_time)','public._series_canonical_timestamptz_v1(pg_catalog.date_trunc(''milliseconds'', v_event.start_time))','public._series_canonical_timestamptz_v1(p.frozen_at)','public._series_canonical_timestamptz_v1(pg_catalog.date_trunc(''milliseconds'', p.frozen_at))','postgres','{postgres=X/postgres,authenticated=X/postgres}')
 ) AS planned(function_name, before_hash, after_hash, before_expression, after_expression, before_expression_2, after_expression_2, expected_owner, expected_acl)
 LOOP
  SELECT count(*), min(p.oid::bigint)::oid INTO matching_count, function_oid
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname=item.function_name;
  IF matching_count<>1 THEN RAISE EXCEPTION 'series376_function_ambiguity:%',item.function_name; END IF;
  SELECT pg_catalog.pg_get_functiondef(function_oid) INTO definition;
  observed_hash:=pg_catalog.md5(definition);
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND pg_catalog.pg_get_userbyid(p.proowner)=item.expected_owner
   AND p.proacl::text IS NOT DISTINCT FROM item.expected_acl
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series376_owner_acl_security_mismatch:%',item.function_name;
  END IF;
  -- Idempotent only after the owner, ACL and security contract was checked.
  IF observed_hash=item.after_hash THEN CONTINUE; END IF;
  IF observed_hash<>item.before_hash THEN
   RAISE EXCEPTION 'series376_unreviewed_function:%',item.function_name;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series376_function_security_mismatch:%',item.function_name;
  END IF;
  IF pg_catalog.strpos(definition,item.before_expression)=0 OR pg_catalog.strpos(definition,item.before_expression_2)=0 THEN
   RAISE EXCEPTION 'series376_reference_guard_missing:%',item.function_name;
  END IF;
  EXECUTE pg_catalog.replace(pg_catalog.replace(definition,item.before_expression,item.after_expression),item.before_expression_2,item.after_expression_2);
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND pg_catalog.pg_get_userbyid(p.proowner)=item.expected_owner
   AND p.proacl::text IS NOT DISTINCT FROM item.expected_acl
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series376_owner_acl_security_mismatch:%',item.function_name;
  END IF;
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef(function_oid))<>item.after_hash THEN
   RAISE EXCEPTION 'series376_replacement_hash_mismatch:%',item.function_name;
  END IF;
 END LOOP;
END
$migration$;
COMMIT;
