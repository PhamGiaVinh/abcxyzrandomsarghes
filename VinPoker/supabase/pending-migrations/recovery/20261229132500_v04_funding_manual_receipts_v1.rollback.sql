-- Recovery only before any funding use or dependent installation. Pause writers first.
-- CRITICAL pending, manual bank, expense, PT and prize parent after receipt capture.
-- Alternative to 20261208020000. Quiesce writers. Never apply both variants.
-- Keep V04 disabled until allocation, readers and recovery are approved.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
LOCK TABLE public.cashier_buyin_movements IN ACCESS EXCLUSIVE MODE;
DO $parents$
DECLARE item record;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'v04_actor'; END IF;
 FOR item IN SELECT * FROM (VALUES
  ('private.multi_day_payout_source_fence_v1()','813e63bb46882444118574116e636cb0'),
  ('private.multi_day_payout_unverified_v1(uuid)','09d301c7f6f8630e09c493586bfd4107'),
  ('private.satellite_mode_source_guard_v1()','979f15d42be1ef84953277cdd13cbef5'),
  ('private.satellite_registration_pool_row_v1(uuid)','e117d779d3fadcd2216c6bc5e1bfa8ac'),
  ('private.satellite_source_funding_preview_legacy_v2(uuid,uuid,jsonb)','d4951129077db4666e9bae70eb4b32e1'),
  ('private.satellite_source_rules_fixed_v1()','2c77fdd1d64ffa98fd8702e63cc8bf13'),
  ('public.cashier_adjust_shift_v1(uuid,text,bigint,text,uuid)','843431bee8d4b42a96a01000ca11a718'),
  ('public.cashier_cashflow_range_v1(uuid,timestamp with time zone,timestamp with time zone)','a995269b84c40535f59ce098be796737'),
  ('public.cashier_close_shift_v1(uuid,bigint)','2432a36259f97658343a743c3f0e714e'),
  ('public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)','6deaba8f9cf97a6b53ea4a8748be7c6a'),
  ('public.cashier_create_app_registration_v1(uuid,uuid)','39980168a154cbbb2f4e603bbb47c8a3'),
  ('public.cashier_lookup_tour_v1(uuid,uuid,text)','b2468f326e42ea26116a5a372dba7521'),
  ('public.cashier_paid_registration_guard_v1()','8d3e54ad9e74157ca30557c7754d1979'),
  ('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)','8b046658652f7b578f15817a6914a480'),
  ('public.resolve_cashier_cash_buyin_intent_v1(jsonb,text)','0a7010480ec7e1bf5bc1d889757fb412'),
  ('floor_private.cashier_cash_existing_intent_v1(uuid,uuid,uuid,uuid,bigint,uuid)','103e2e059ee3e05f6686248710e41cf4'),
  ('public.cashier_record_verified_bank_v1(uuid,boolean)','9e2317f000c2d676d9c66dd6ea5219ef'),
  ('public.cashier_registration_columns_guard_v1()','3ed6f2376faf506cfff9456f2919144b'),
  ('public.cashier_request_refund_v1(uuid,text)','da7ad1b447fe0fa6b799600c8a589eb0'),
  ('public.cashier_retry_paid_seating_v1(boolean,integer)','ea18aaadc063ebfd9fc9715de35f281f'),
  ('public.cashier_shift_summary_v1(uuid)','436e38d070255a5e05ccc8628522023c'),
  ('public.cashier_tour_issues_v1(uuid,uuid)','e89a33e4cf3358a66502255a33862190'),
  ('public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)','177b8926583317e1a33348954cc27089'),
  ('public.cashier_try_seat_paid_v1(uuid,uuid)','c317ad63daac351d4a54de10b5da23f6'),
  ('public.multi_day_payout_preview_v1(uuid)','c9f4ef527e800314de5380224de84340'),
  ('public.multi_day_record_overlay_v1(uuid,text,bigint,text,text,uuid,uuid,uuid,uuid)','e5ffbefedde5e227c34fcd93f6b9330c'),
  ('public.satellite_source_funding_preview_v1(uuid,uuid,jsonb)','5b37eae653d280f1f36357ecfe34f23f'),
  ('public.satellite_source_funding_preview_v2(uuid,uuid,jsonb)','46757e137b7b71f5e30e6d7901c62c43')
 ) AS expected(signature,digest) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=to_regprocedure(item.signature)
    AND md5(replace(pg_get_functiondef(oid),chr(13),''))=item.digest)
  THEN RAISE EXCEPTION 'v04_funding_parent_drift %',item.signature; END IF;
 END LOOP;
END $parents$;
LOCK TABLE private.v04_settings_v1, private.v04_intents_v1,
 private.v04_quote_acceptance_v1 IN ACCESS EXCLUSIVE MODE;
DO $unused$
BEGIN
 IF to_regclass('private.v04_allocations_v1') IS NOT NULL
 OR to_regclass('private.v04_commits_v1') IS NOT NULL
 OR EXISTS (SELECT FROM private.v04_settings_v1)
 OR EXISTS (SELECT FROM private.v04_intents_v1)
 OR EXISTS (SELECT FROM private.v04_quote_acceptance_v1)
 OR EXISTS (SELECT FROM public.cashier_buyin_movements WHERE v04_intent_id IS NOT NULL)
 THEN RAISE EXCEPTION 'v04_funding_in_use'; END IF;
END $unused$;
DO $constraints$
DECLARE actual jsonb;
BEGIN
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO actual
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND convalidated;
 IF actual IS DISTINCT FROM $expected${
  "cashier_buyin_movements_amount_check": "9df63ccf21ac06a68877d7847b1a14db",
  "cashier_buyin_movements_check": "1119974a9b5e53e7b11d47f175b5337b",
  "cashier_buyin_movements_direction_check": "cc2f39653bf349dab6cfeb2cacf83a94",
  "cashier_buyin_movements_method_check": "72fac19a3e8221edb1c1213e724fc1f5",
  "cashier_satellite_funding_phase_v1": "c04ff4b1370437e01841a9fa17f6db96",
  "cashier_buyin_movements_pkey": "4c6419b3704337bbfe50f018842a9ad3",
  "cashier_buyin_movements_bank_transaction_id_fkey": "c6aa37a88df1fa1b3ae5fef43e052bb8",
  "cashier_buyin_movements_club_id_fkey": "960608ae0abcec467f9676dd2889ca3d",
  "cashier_buyin_movements_refund_id_fkey": "d2a06dde93886d0c4ce6fad6051533f9",
  "cashier_buyin_movements_registration_id_fkey": "2fc54c9faea60d528f03f1e70092f924",
  "cashier_buyin_movements_shift_id_fkey": "a863a2c2fe6bcda17de2d2d84f2a7985",
  "cashier_buyin_movements_tournament_id_fkey": "c67242c9156e672b9f2766c3484ef647",
  "cashier_buyin_movements_prize_payment_id_fkey": "03df0c43947857abb3b3a5d1f7d85f6f",
  "cashier_buyin_movements_club_expense_cash_receipt_id_fkey": "eb1effdeb7e6176db89aefe4b201ff66",
  "cashier_manual_bank_source_v1": "9b7808b4ae4991723e2887847c96ed1b",
  "cashier_expense_source_shape": "2fedd2d6177ee3d64ef905adafc685af",
  "cashier_buyin_movements_v04_intent_id_fkey": "123504077f1b9ecd01513e17aabded86",
  "cashier_buyin_movements_purpose_check": "10eb8677e58ff95a61a573e210b7c883",
  "cashier_movement_shape": "a688b093a1208db0601893509e4b38cb",
  "cashier_buyin_movements_dealer_pt_wage_payment_id_fkey": "f4ace41ef8f484c54abcd93d7d66ba00",
  "cashier_pt_source_shape": "ce0d14739bfbdea4f641fdedf7ac6337"
}$expected$::jsonb
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND NOT convalidated)
 THEN RAISE EXCEPTION 'v04_movement_contract_drift'; END IF;
END $constraints$;
DO $verify$
DECLARE item record;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('private.v04_immutable_v1()','1183d7655a6a14dcaf455f26b1bcd7a2','{postgres=X/postgres}'),
  ('private.v04_quote_immutable_v1()','83ada1ca4d69a470725f714d51413553','{postgres=X/postgres}'),
  ('public.cashier_record_intent_cash_v2(uuid,bigint,uuid)','6a2b3574a6dc614085436f85b1fa5a17','{postgres=X/postgres,authenticated=X/postgres}'),
  ('private.v04_intent_receipt_v1(uuid)','b0276e6721ae094231d2af428bf34a96','{postgres=X/postgres}'),
  ('private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid)','26d4bb9c4b8881bbdc016f290a077c1b','{postgres=X/postgres}'),
  ('public.cashier_create_buyin_intent_v2(uuid,uuid)','39a911faab6866a81b3a3fdefe4bff7f','{postgres=X/postgres,authenticated=X/postgres}'),
  ('public.cashier_accept_buyin_quote_v2(uuid,text,uuid)','7e7975d2fa94d525d773f3b90f52d148','{postgres=X/postgres,authenticated=X/postgres}'),
  ('public.cashier_get_buyin_intent_v2(uuid)','ebcb14975d6090bc868c78c4a3d735ce','{postgres=X/postgres,authenticated=X/postgres}'),
  ('public.cashier_record_intent_bank_v2(uuid)','e57ddaa52927dc0ea94d3198dc6d5eec','{postgres=X/postgres,service_role=X/postgres}')
 ) AS expected(signature,digest,permissions) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=to_regprocedure(item.signature)
    AND proowner='postgres'::regrole AND proacl::text=item.permissions
    AND md5(replace(pg_get_functiondef(oid),chr(13),''))=item.digest)
  THEN RAISE EXCEPTION 'v04_funding_result_drift %',item.signature; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class WHERE oid IN ('private.v04_settings_v1'::regclass,
   'private.v04_intents_v1'::regclass,'private.v04_quote_acceptance_v1'::regclass)
   AND relrowsecurity AND relowner='postgres'::regrole)<>3
 THEN RAISE EXCEPTION 'v04_funding_table_drift'; END IF;
END $verify$;

ALTER TABLE public.cashier_buyin_movements
 DROP CONSTRAINT cashier_movement_shape,
 DROP CONSTRAINT cashier_buyin_movements_purpose_check;
ALTER TABLE public.cashier_buyin_movements
 ADD CONSTRAINT cashier_movement_shape CHECK ((((((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text])) AND (prize_payment_id IS NULL) AND (((purpose = 'drawer_adjustment'::text) AND (method = 'cash'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (bank_transaction_id IS NULL)) OR ((purpose = 'buyin'::text) AND (direction = 'in'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL) AND (bank_transaction_id IS NULL)) OR ((method = 'bank'::text) AND (bank_transaction_id IS NOT NULL) AND (shift_id IS NULL)))) OR ((purpose = 'refund'::text) AND (direction = 'out'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NOT NULL) AND (bank_transaction_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL)) OR ((method = 'bank'::text) AND (shift_id IS NULL)))))) OR ((purpose = 'prize_payout'::text) AND (prize_payment_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (applied_amount = amount))) AND (manual_bank_receipt_id IS NULL)) OR ((manual_bank_receipt_id IS NOT NULL) AND (purpose = 'buyin'::text) AND (direction = 'in'::text) AND (method = 'bank'::text) AND (registration_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (refund_id IS NULL) AND (shift_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL)) OR ((purpose = 'dealer_pt_wage'::text) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (dealer_pt_wage_payment_id IS NOT NULL) AND (manual_bank_receipt_id IS NULL) AND (tournament_id IS NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL) AND (applied_amount = amount)) OR ((purpose = 'club_expense'::text) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (club_expense_cash_receipt_id IS NOT NULL) AND (dealer_pt_wage_payment_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (tournament_id IS NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL) AND (applied_amount = amount)))),
 ADD CONSTRAINT cashier_buyin_movements_purpose_check CHECK ((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text, 'prize_payout'::text, 'dealer_pt_wage'::text, 'club_expense'::text])));
DROP INDEX public.v04_funding_intent_v1;
ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_buyin_movements_v04_intent_id_fkey;
ALTER TABLE public.cashier_buyin_movements DROP COLUMN v04_intent_id RESTRICT;
DROP TABLE private.v04_quote_acceptance_v1 RESTRICT;
DROP TABLE private.v04_intents_v1 RESTRICT;
DROP TABLE private.v04_settings_v1 RESTRICT;
DROP FUNCTION private.v04_immutable_v1(),
 private.v04_quote_immutable_v1(),
 public.cashier_record_intent_cash_v2(uuid,bigint,uuid),
 private.v04_intent_receipt_v1(uuid),
 private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid),
 public.cashier_create_buyin_intent_v2(uuid,uuid),
 public.cashier_accept_buyin_quote_v2(uuid,text,uuid),
 public.cashier_get_buyin_intent_v2(uuid),
 public.cashier_record_intent_bank_v2(uuid) RESTRICT;
DO $constraints$
DECLARE actual jsonb;
BEGIN
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO actual
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND convalidated;
 IF actual IS DISTINCT FROM $expected${
  "cashier_buyin_movements_amount_check": "9df63ccf21ac06a68877d7847b1a14db",
  "cashier_buyin_movements_check": "1119974a9b5e53e7b11d47f175b5337b",
  "cashier_buyin_movements_direction_check": "cc2f39653bf349dab6cfeb2cacf83a94",
  "cashier_buyin_movements_method_check": "72fac19a3e8221edb1c1213e724fc1f5",
  "cashier_satellite_funding_phase_v1": "c04ff4b1370437e01841a9fa17f6db96",
  "cashier_buyin_movements_pkey": "4c6419b3704337bbfe50f018842a9ad3",
  "cashier_buyin_movements_bank_transaction_id_fkey": "c6aa37a88df1fa1b3ae5fef43e052bb8",
  "cashier_buyin_movements_club_id_fkey": "960608ae0abcec467f9676dd2889ca3d",
  "cashier_buyin_movements_refund_id_fkey": "d2a06dde93886d0c4ce6fad6051533f9",
  "cashier_buyin_movements_registration_id_fkey": "2fc54c9faea60d528f03f1e70092f924",
  "cashier_buyin_movements_shift_id_fkey": "a863a2c2fe6bcda17de2d2d84f2a7985",
  "cashier_buyin_movements_tournament_id_fkey": "c67242c9156e672b9f2766c3484ef647",
  "cashier_buyin_movements_prize_payment_id_fkey": "03df0c43947857abb3b3a5d1f7d85f6f",
  "cashier_buyin_movements_club_expense_cash_receipt_id_fkey": "eb1effdeb7e6176db89aefe4b201ff66",
  "cashier_movement_shape": "7c5c9ced690ca31c726fd04e218a36dc",
  "cashier_buyin_movements_purpose_check": "bd15cacd111b9790cbdb1589f170dd61",
  "cashier_manual_bank_source_v1": "9b7808b4ae4991723e2887847c96ed1b",
  "cashier_expense_source_shape": "2fedd2d6177ee3d64ef905adafc685af",
  "cashier_buyin_movements_dealer_pt_wage_payment_id_fkey": "f4ace41ef8f484c54abcd93d7d66ba00",
  "cashier_pt_source_shape": "ce0d14739bfbdea4f641fdedf7ac6337"
}$expected$::jsonb
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND NOT convalidated)
 THEN RAISE EXCEPTION 'v04_movement_contract_drift'; END IF;
END $constraints$;
COMMIT;
