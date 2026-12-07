-- Owned native metadata preflight BEFORE V04 DDL. No data/secret/function-body output.
-- A matching legacy contract is NOT successful-buyin quota runtime acceptance.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL statement_timeout='15s';
DO $environment$ BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data' THEN
  RAISE EXCEPTION 'v04_preflight_requires_owned_native_target';
 END IF;
END $environment$;
DO $contract$
DECLARE expected jsonb:=$expected${"functions":[{"signature":"private.multi_day_payout_source_fence_v1()","hash":"226bce3124c885a53c18edbb1bb1ecbc"},{"signature":"private.multi_day_payout_unverified_v1(uuid)","hash":"09d301c7f6f8630e09c493586bfd4107"},{"signature":"private.satellite_mode_source_guard_v1()","hash":"979f15d42be1ef84953277cdd13cbef5"},{"signature":"private.satellite_registration_pool_row_v1(uuid)","hash":"e117d779d3fadcd2216c6bc5e1bfa8ac"},{"signature":"private.satellite_source_funding_preview_legacy_v2(uuid,uuid,jsonb)","hash":"d4951129077db4666e9bae70eb4b32e1"},{"signature":"private.satellite_source_rules_fixed_v1()","hash":"2c77fdd1d64ffa98fd8702e63cc8bf13"},{"signature":"public.cashier_adjust_shift_v1(uuid,text,bigint,text,uuid)","hash":"843431bee8d4b42a96a01000ca11a718"},{"signature":"public.cashier_cashflow_range_v1(uuid,timestamp with time zone,timestamp with time zone)","hash":"df88ce23a1ea0e832402e0fe51867375"},{"signature":"public.cashier_close_shift_v1(uuid,bigint)","hash":"2432a36259f97658343a743c3f0e714e"},{"signature":"public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)","hash":"98fdd7970373578cd0b9f2be09a8f3b2"},{"signature":"public.cashier_create_app_registration_v1(uuid,uuid)","hash":"39980168a154cbbb2f4e603bbb47c8a3"},{"signature":"public.cashier_lookup_tour_v1(uuid,uuid,text)","hash":"b2468f326e42ea26116a5a372dba7521"},{"signature":"public.cashier_paid_registration_guard_v1()","hash":"8d3e54ad9e74157ca30557c7754d1979"},{"signature":"public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)","hash":"13580e9dadd30cce072c016ef0da6cda"},{"signature":"public.cashier_record_verified_bank_v1(uuid,boolean)","hash":"fc30f66519e45823ef05eff4e5cf8a96"},{"signature":"public.cashier_registration_columns_guard_v1()","hash":"3ed6f2376faf506cfff9456f2919144b"},{"signature":"public.cashier_request_refund_v1(uuid,text)","hash":"da7ad1b447fe0fa6b799600c8a589eb0"},{"signature":"public.cashier_retry_paid_seating_v1(boolean,integer)","hash":"25ae96f3423e89b39e563b710648f6a3"},{"signature":"public.cashier_shift_summary_v1(uuid)","hash":"ad021d45ad8b85ae145675e567cba18f"},{"signature":"public.cashier_tour_issues_v1(uuid,uuid)","hash":"e89a33e4cf3358a66502255a33862190"},{"signature":"public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)","hash":"177b8926583317e1a33348954cc27089"},{"signature":"public.cashier_try_seat_paid_v1(uuid,uuid)","hash":"c317ad63daac351d4a54de10b5da23f6"},{"signature":"public.multi_day_payout_preview_v1(uuid)","hash":"c9f4ef527e800314de5380224de84340"},{"signature":"public.multi_day_record_overlay_v1(uuid,text,bigint,text,text,uuid,uuid,uuid,uuid)","hash":"e5ffbefedde5e227c34fcd93f6b9330c"},{"signature":"public.satellite_source_funding_preview_v1(uuid,uuid,jsonb)","hash":"5b37eae653d280f1f36357ecfe34f23f"},{"signature":"public.satellite_source_funding_preview_v2(uuid,uuid,jsonb)","hash":"46757e137b7b71f5e30e6d7901c62c43"}],"constraints":[{"name":"cashier_buyin_movements_amount_check","definitionMd5":"9df63ccf21ac06a68877d7847b1a14db"},{"name":"cashier_buyin_movements_bank_transaction_id_fkey","definitionMd5":"c6aa37a88df1fa1b3ae5fef43e052bb8"},{"name":"cashier_buyin_movements_check","definitionMd5":"1119974a9b5e53e7b11d47f175b5337b"},{"name":"cashier_buyin_movements_club_id_fkey","definitionMd5":"960608ae0abcec467f9676dd2889ca3d"},{"name":"cashier_buyin_movements_direction_check","definitionMd5":"cc2f39653bf349dab6cfeb2cacf83a94"},{"name":"cashier_buyin_movements_method_check","definitionMd5":"72fac19a3e8221edb1c1213e724fc1f5"},{"name":"cashier_buyin_movements_pkey","definitionMd5":"4c6419b3704337bbfe50f018842a9ad3"},{"name":"cashier_buyin_movements_purpose_check","definitionMd5":"431e6da4151e757082580b15d9957848"},{"name":"cashier_buyin_movements_refund_id_fkey","definitionMd5":"d2a06dde93886d0c4ce6fad6051533f9"},{"name":"cashier_buyin_movements_registration_id_fkey","definitionMd5":"2fc54c9faea60d528f03f1e70092f924"},{"name":"cashier_buyin_movements_shift_id_fkey","definitionMd5":"a863a2c2fe6bcda17de2d2d84f2a7985"},{"name":"cashier_buyin_movements_tournament_id_fkey","definitionMd5":"c67242c9156e672b9f2766c3484ef647"},{"name":"cashier_movement_shape","definitionMd5":"e4a58d9baaba2d68e7127e222f8c1bbc"},{"name":"cashier_satellite_funding_phase_v1","definitionMd5":"c04ff4b1370437e01841a9fa17f6db96"}]}$expected$::jsonb; item jsonb; actual text;
BEGIN
 FOR item IN SELECT value FROM jsonb_array_elements(expected->'functions') LOOP
  SELECT md5(replace(pg_get_functiondef(p.oid),chr(13),'')) INTO actual
   FROM pg_proc p WHERE p.oid=to_regprocedure(item->>'signature');
  IF actual IS DISTINCT FROM item->>'hash' THEN
   RAISE EXCEPTION 'v04_preflight_function_contract_drift: %',item->>'signature';
  END IF;
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(expected->'constraints') LOOP
  SELECT md5(pg_get_constraintdef(c.oid)) INTO actual FROM pg_constraint c
   WHERE c.conrelid='public.cashier_buyin_movements'::regclass AND c.conname=item->>'name';
  IF actual IS DISTINCT FROM item->>'definitionMd5' THEN
   RAISE EXCEPTION 'v04_preflight_movement_constraint_drift: %',item->>'name';
  END IF;
 END LOOP;
END $contract$;
SELECT jsonb_build_object('status','LEGACY_CONTRACT_MATCH_NEW_V04_NOT_INSTALLED',
 'database',current_database(),'functionContracts',26,'movementConstraints',14,
 'readOnly',current_setting('transaction_read_only'),'production',false);
COMMIT;
