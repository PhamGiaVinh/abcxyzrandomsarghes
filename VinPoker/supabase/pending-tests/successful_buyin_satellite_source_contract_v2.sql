-- Read-only postcheck of real Auth/SDK/PostgREST public preview/lock journey.
-- Owned TEST fixture: one seated560k V04 commit, one100k unallocated intent,
-- one refused late cash request and one verified late bank held unmatched.
-- psql -v source=... -v late_bank=... -f this-file
BEGIN READ ONLY;
SELECT set_config('test.source',:'source',true),set_config('test.late_bank',:'late_bank',true);
DO $test$
DECLARE tour uuid:=current_setting('test.source')::uuid; evidence jsonb;
 plan public.satellite_award_plans%ROWTYPE; gross bigint; allocated bigint;
BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data' THEN
  RAISE EXCEPTION 'requires_owned_native_test_target'; END IF;
 SELECT * INTO STRICT plan FROM public.satellite_award_plans WHERE source_tournament_id=tour;
 IF plan.source_pool_vnd<>500000 OR plan.source_fee_vnd<>60000
 OR plan.source_snapshot->>'state' IS DISTINCT FROM 'READY'
 OR plan.source_snapshot->>'previewRevision' IS DISTINCT FROM plan.source_preview_revision
 OR plan.source_snapshot->>'confirmedCount' IS DISTINCT FROM '1' THEN
  RAISE EXCEPTION 'immutable_lock_must_retain_actual_allocated_preview'; END IF;
 evidence:=private.satellite_v04_source_evidence_v1(tour);
 SELECT coalesce(sum((x->>'amount')::bigint),0) INTO gross
 FROM jsonb_array_elements(evidence->'evidence'->'deposits') x;
 SELECT coalesce(sum((x->>'amount')::bigint),0) INTO allocated
 FROM jsonb_array_elements(evidence->'evidence'->'allocations') x;
 IF gross<>660000 OR allocated<>560000 OR evidence->'unmatched'<>'[]'::jsonb THEN
  RAISE EXCEPTION 'allocation_and_unallocated_deposit_identity_must_remain_separate'; END IF;
 IF EXISTS(SELECT 1 FROM public.cashier_buyin_movements
           WHERE bank_transaction_id=current_setting('test.late_bank')::uuid)
 OR NOT EXISTS(SELECT 1 FROM public.bank_transactions
   WHERE id=current_setting('test.late_bank')::uuid AND status='unmatched') THEN
  RAISE EXCEPTION 'late_bank_must_remain_unmatched_without_money_movement'; END IF;
 IF has_function_privilege('anon','private.satellite_v04_source_evidence_v1(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','private.satellite_v04_source_evidence_v1(uuid)','EXECUTE')
 OR has_function_privilege('service_role','private.satellite_v04_source_evidence_v1(uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'source_evidence_helper_must_remain_private'; END IF;
END $test$;
SELECT 'SCOPED_PUBLIC_SOURCE_POSTCHECK_PASS_BROWSER_AND_BROADER_CASES_OPEN' AS result;
ROLLBACK;
