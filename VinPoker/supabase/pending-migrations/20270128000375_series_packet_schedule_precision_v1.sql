-- Series packet references use the existing millisecond canonical contract.
-- PostgreSQL schedules may retain microseconds; compare the same canonical unit
-- at create AND freeze. No schedule/snapshot/packet/financial rows are rewritten.
-- Owner-gated production migration. Local TEST qualification does not authorize apply.
-- ROLLBACK: stop the research build/packet writer; restore the two exact reviewed
-- pre375 function definitions from the release backup after verifying installed hashes.
-- Keep all snapshots/packets/audit and their readers. Old writers reject this edge
-- instead of corrupting receipts; do not delete or backfill already-saved records.
BEGIN;
DO $migration$
DECLARE item record; function_oid oid; definition text; observed_hash text; matching_count integer;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('series_create_decision_packet_v1','12895e84fd559a1e3841faedd56d9827','3cab1334309365c55868ef894d5c8012','v_target_event_ts IS DISTINCT FROM v_event.start_time','v_target_event_ts IS DISTINCT FROM pg_catalog.date_trunc(''milliseconds'', v_event.start_time)','postgres','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('series_freeze_decision_packet_v1','a6776ce95f55301237b45fe924acaa0e','c94efc8544c5af6a825d10c956550328','v_event.start_time IS DISTINCT FROM v_packet.target_event_ts','pg_catalog.date_trunc(''milliseconds'', v_event.start_time) IS DISTINCT FROM v_packet.target_event_ts','postgres','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 ) AS planned(function_name, before_hash, after_hash, before_expression, after_expression, expected_owner, expected_acl)
 LOOP
  SELECT count(*), min(p.oid::bigint)::oid INTO matching_count, function_oid
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname=item.function_name;
  IF matching_count<>1 THEN RAISE EXCEPTION 'series375_function_ambiguity:%',item.function_name; END IF;
  SELECT pg_catalog.pg_get_functiondef(function_oid) INTO definition;
  observed_hash:=pg_catalog.md5(definition);
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND pg_catalog.pg_get_userbyid(p.proowner)=item.expected_owner
   AND p.proacl::text IS NOT DISTINCT FROM item.expected_acl
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series375_owner_acl_security_mismatch:%',item.function_name;
  END IF;
  -- Idempotent only after the owner, ACL and security contract was checked.
  IF observed_hash=item.after_hash THEN CONTINUE; END IF;
  IF observed_hash<>item.before_hash THEN
   RAISE EXCEPTION 'series375_unreviewed_function:%',item.function_name;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series375_function_security_mismatch:%',item.function_name;
  END IF;
  IF pg_catalog.strpos(definition,item.before_expression)=0 THEN
   RAISE EXCEPTION 'series375_reference_guard_missing:%',item.function_name;
  END IF;
  EXECUTE pg_catalog.replace(definition,item.before_expression,item.after_expression);
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=function_oid
   AND pg_catalog.pg_get_userbyid(p.proowner)=item.expected_owner
   AND p.proacl::text IS NOT DISTINCT FROM item.expected_acl
   AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""']::text[]) THEN
   RAISE EXCEPTION 'series375_owner_acl_security_mismatch:%',item.function_name;
  END IF;
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef(function_oid))<>item.after_hash THEN
   RAISE EXCEPTION 'series375_replacement_hash_mismatch:%',item.function_name;
  END IF;
 END LOOP;
END
$migration$;
COMMIT;
