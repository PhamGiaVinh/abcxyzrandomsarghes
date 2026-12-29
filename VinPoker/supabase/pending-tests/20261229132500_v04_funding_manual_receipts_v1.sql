-- Immediately after funding and before allocation.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public;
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
ROLLBACK;
