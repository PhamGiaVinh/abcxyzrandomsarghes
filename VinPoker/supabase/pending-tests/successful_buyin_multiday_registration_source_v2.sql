-- Read-only native postcheck. Actual paid/seated V04 fixture from NH/NI;
-- no synthetic financial rows or qualification/finalization claim.
-- psql -v registration=<actual committed registration> -f this-file
BEGIN READ ONLY;
SELECT set_config('test.registration',:'registration',true);
DO $test$
DECLARE k uuid:=current_setting('test.registration')::uuid; actual record;
 legacy record; expected_net numeric; expected_rows jsonb; legacy_count integer:=0;
BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data'
 OR current_database() NOT LIKE 'vinpoker_v04_multiday_%' THEN
  RAISE EXCEPTION 'requires_owned_native_multiday_test_target'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tournament_registrations r
  JOIN private.v04_commits_v1 c ON c.registration_id=r.id
  JOIN public.tournament_entries e ON e.registration_id=r.id
  WHERE r.id=k AND r.status='confirmed' AND r.total_pay=560000
   AND e.status<>'cancelled') THEN
  RAISE EXCEPTION 'requires_actual_paid_seated_560k_fixture'; END IF;
 SELECT * INTO STRICT actual FROM private.multi_day_registration_funding_v2(k);
 IF actual.net_paid<>560000 OR jsonb_array_length(actual.movement_rows)<>1
 OR actual.movement_rows->0->>'fundingProtocol' IS DISTINCT FROM 'v04_allocations_v1'
 OR (actual.movement_rows->0->>'appliedVnd')::numeric<>560000
 OR (actual.movement_rows->0->>'grossVnd')::numeric<>560000 THEN
  RAISE EXCEPTION 'allocated_receipt_must_supply_exact_funding_source'; END IF;
 FOR legacy IN SELECT r.id FROM public.tournament_registrations r
  WHERE NOT EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
   AND r.price_snapshot->>'funding_protocol' IS DISTINCT FROM 'v04_allocations_v1'
 LOOP
  SELECT coalesce(sum(CASE WHEN m.direction='in' AND m.purpose='buyin'
   THEN m.applied_amount WHEN m.direction='out' AND m.purpose='refund'
   THEN -m.applied_amount ELSE 0 END),0) INTO expected_net
   FROM public.cashier_buyin_movements m WHERE m.registration_id=legacy.id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'purpose',m.purpose,
   'direction',m.direction,'appliedVnd',m.applied_amount) ORDER BY m.id),'[]'::jsonb)
   INTO expected_rows FROM public.cashier_buyin_movements m WHERE m.registration_id=legacy.id;
  SELECT * INTO STRICT actual FROM private.multi_day_registration_funding_v2(legacy.id);
  IF actual.net_paid IS DISTINCT FROM expected_net OR actual.movement_rows IS DISTINCT FROM expected_rows THEN
   RAISE EXCEPTION 'legacy_full_source_projection_changed'; END IF;
  legacy_count:=legacy_count+1;
 END LOOP;
 IF legacy_count<1 THEN RAISE EXCEPTION 'legacy_cohort_required'; END IF;
 IF has_function_privilege('anon','private.multi_day_registration_funding_v2(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','private.multi_day_registration_funding_v2(uuid)','EXECUTE')
 OR has_function_privilege('service_role','private.multi_day_registration_funding_v2(uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'funding_source_helper_must_remain_private'; END IF;
 RAISE NOTICE 'MULTIDAY_PRIVATE_ALLOCATED_SOURCE_AND_LEGACY_PARITY_PASS: % legacy rows',legacy_count;
END $test$;
ROLLBACK;
