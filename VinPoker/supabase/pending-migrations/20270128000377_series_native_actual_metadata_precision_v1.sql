-- Native actual fingerprint metadata uses the existing millisecond contract.
-- Source/capture clocks already use milliseconds. Counts, prize contribution,
-- fee exclusion, status, authorization and availability rules stay unchanged.
-- No stored rows are rewritten; already-millisecond inputs retain their fingerprints.
-- ROLLBACK: stop affected native promotions before restoring the exact reviewed
-- pre377 producer; it rejects microsecond sources rather than duplicating results.
-- Keep native revisions/source audits and compatible readers, including reader376.
-- Repair forward if needed; never delete/recompute saved results. Owner-gated production.
BEGIN;
DO $migration$
DECLARE item record; function_oid oid; definition text; observed_hash text; matching_count integer;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('series_promote_native_event_actual_v1','85c297e2f9a460c5cfa45dab03967ac4','d730f585fb8ae714b075589f940fbbec','public._series_canonical_timestamptz_v1(v_event.updated_at)','public._series_canonical_timestamptz_v1(pg_catalog.date_trunc(''milliseconds'', v_event.updated_at))','public._series_canonical_timestamptz_v1(tr.updated_at)','public._series_canonical_timestamptz_v1(pg_catalog.date_trunc(''milliseconds'', tr.updated_at))','postgres','{postgres=X/postgres,authenticated=X/postgres}')
 ) AS planned(function_name, before_hash, after_hash, before_expression, after_expression, before_expression_2, after_expression_2, expected_owner, expected_acl)
 LOOP
  SELECT count(*), min(p.oid::bigint)::oid INTO matching_count, function_oid
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname=item.function_name;
  IF matching_count<>1 THEN RAISE EXCEPTION 'series377_function_ambiguity:%',item.function_name; END IF;
  SELECT pg_catalog.pg_get_functiondef(function_oid) INTO definition;
  observed_hash:=pg_catalog.md5(definition);
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND pg_catalog.pg_get_userbyid(p.proowner)=item.expected_owner
   AND p.proacl::text IS NOT DISTINCT FROM item.expected_acl
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series377_owner_acl_security_mismatch:%',item.function_name;
  END IF;
  -- Idempotent only after the owner, ACL and security contract was checked.
  IF observed_hash=item.after_hash THEN CONTINUE; END IF;
  IF observed_hash<>item.before_hash THEN
   RAISE EXCEPTION 'series377_unreviewed_function:%',item.function_name;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series377_function_security_mismatch:%',item.function_name;
  END IF;
  IF pg_catalog.strpos(definition,item.before_expression)=0 OR pg_catalog.strpos(definition,item.before_expression_2)=0 THEN
   RAISE EXCEPTION 'series377_reference_guard_missing:%',item.function_name;
  END IF;
  EXECUTE pg_catalog.replace(pg_catalog.replace(definition,item.before_expression,item.after_expression),item.before_expression_2,item.after_expression_2);
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND pg_catalog.pg_get_userbyid(p.proowner)=item.expected_owner
   AND p.proacl::text IS NOT DISTINCT FROM item.expected_acl
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series377_owner_acl_security_mismatch:%',item.function_name;
  END IF;
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef(function_oid))<>item.after_hash THEN
   RAISE EXCEPTION 'series377_replacement_hash_mismatch:%',item.function_name;
  END IF;
 END LOOP;
END
$migration$;
COMMIT;
