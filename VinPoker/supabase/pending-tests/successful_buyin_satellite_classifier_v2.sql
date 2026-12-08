-- Owned native TEST only. Fixture IDs must be actual paid/seated cohorts from
-- SDK/PostgREST/Floor, never direct fabricated paid/confirmed markers.
-- psql -v classifier=satellite_registration_pool_row_v2
--       -v v04_registration=... -v legacy_registration=... -f this-file
-- RED: select classifier=satellite_registration_pool_row_v1 on the same fixture.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public;
SELECT set_config('test.v04_registration',:'v04_registration',true),
       set_config('test.legacy_registration',:'legacy_registration',true),
       set_config('test.classifier',:'classifier',true);
DO $test$
DECLARE actual jsonb; legacy jsonb; expected jsonb; target regprocedure;
BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data' THEN
   RAISE EXCEPTION 'requires_owned_native_test_target';
 END IF;
 target:=to_regprocedure('private.'||quote_ident(current_setting('test.classifier'))||'(uuid)');
 EXECUTE format('SELECT private.%I($1)',current_setting('test.classifier'))
 INTO actual USING current_setting('test.v04_registration')::uuid;
 IF actual->>'state' IS DISTINCT FROM 'READY'
 OR actual->>'buy_in_vnd' IS DISTINCT FROM '500000'
 OR actual->>'fee_vnd' IS DISTINCT FROM '60000' THEN
   RAISE EXCEPTION 'paid_seated_v04_must_contribute_allocated_economics: %',actual;
 END IF;
 EXECUTE format('SELECT private.%I($1)',current_setting('test.classifier'))
 INTO legacy USING current_setting('test.legacy_registration')::uuid;
 expected:=private.satellite_registration_pool_row_v1(current_setting('test.legacy_registration')::uuid);
 IF legacy IS DISTINCT FROM expected OR legacy->>'state' IS DISTINCT FROM 'READY'
 OR legacy->>'buy_in_vnd' IS DISTINCT FROM '500000'
 OR legacy->>'fee_vnd' IS DISTINCT FROM '10000' THEN
   RAISE EXCEPTION 'legacy_promised_free_must_retain_exact_classification: %',legacy;
 END IF;
 IF has_function_privilege('anon',target,'EXECUTE')
 OR has_function_privilege('authenticated',target,'EXECUTE')
 OR has_function_privilege('service_role',target,'EXECUTE') THEN
   RAISE EXCEPTION 'private_classifier_must_not_be_executable_by_api_roles';
 END IF;
 IF md5(replace(pg_get_functiondef('private.satellite_registration_pool_row_v1(uuid)'::regprocedure),chr(13),''))
      <>'e117d779d3fadcd2216c6bc5e1bfa8ac' THEN
   RAISE EXCEPTION 'legacy_classifier_must_remain_unchanged';
 END IF;
END $test$;
SELECT 'SCOPED_CLASSIFIER_PASS_PUBLIC_CONSUMERS_NOT_PROMOTED' AS result;
ROLLBACK;
