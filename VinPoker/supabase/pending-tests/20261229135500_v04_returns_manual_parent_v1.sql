-- Before downstream steps.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public;
DO $catalog$
DECLARE item record; checks jsonb;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.cashier_complete_refund_v1(uuid, bigint, bigint, text, text)','c0e9e3ef785dd2c72c54829c51022a2c','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_request_refund_v1(uuid, text)','651165590cef5ba3ac3b9cae0e4b1e6e','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_cashflow_range_v1(uuid, timestamp with time zone, timestamp with time zone)','230b689f4d7a393e90777fe77daf1c47','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_intent_receipt_v1(uuid)','34ceb645885914eb1130de5687b474c4','{postgres=X/postgres}',false),
  ('private.v04_conservation_v1()','7161f66d0b14f34b74b32a6998557b95','{postgres=X/postgres}',true),
  ('private.v04_cash_return_conservation_v1()','3484c45a088a3cd3598bce4d25abdbaa','{postgres=X/postgres}',true),
  ('public.cashier_return_unallocated_cash_v2(uuid, bigint, uuid, text, text, text)','a1e44e87f3fe376eb31072c71343c56d','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_bank_return_review_receipt_v1(uuid)','179245dd5adf06ba7d0ee48eb19c2d57','{postgres=X/postgres}',false),
  ('public.cashier_get_unallocated_bank_return_v2(uuid)','a130d94a77c9eb2919d471fa41ec5c7c','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_bank_return_review_check_v1()','e8ba649133ef218cc36d5422553f6f66','{postgres=X/postgres}',true),
  ('private.v04_funding_summary_v1(uuid, timestamp with time zone, timestamp with time zone, uuid)','d4e4e396980160915f899aedf502b88a','{postgres=X/postgres}',false),
  ('public.cashier_request_unallocated_bank_return_v2(uuid, uuid, text, text)','b64ce1c9c7cf9a7a0e46386f26115ed5','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_bank_payout_check_v1()','1a5db585706b9a935aa04335274c7495','{postgres=X/postgres}',true),
  ('public.cashier_complete_unallocated_bank_return_v2(uuid, text, text)','38297f09cbdeea4ed558428b7f5c216f','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_shift_summary_v1(uuid)','3d4851fc90b5db7ef244a5795b68e654','{postgres=X/postgres,authenticated=X/postgres}',true)
 ) AS expected(sig,digest,permissions,definer) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(item.sig)
   AND p.proowner='postgres'::regrole AND p.prosecdef=item.definer AND p.proacl::text=item.permissions
   AND md5(pg_get_functiondef(p.oid))=item.digest)
  THEN RAISE EXCEPTION 'v04_returns_catalog_drift %',item.sig; END IF;
 END LOOP;
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO checks
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass;
 IF checks IS DISTINCT FROM $expected${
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
  "cashier_buyin_movements_purpose_check": "856166ada5b8fbc6e64de674fa4d98ad",
  "cashier_movement_shape": "281d960dc067a9eb4b8e1ee8da1e0ecd",
  "v04_cash_return_fact_v1": "aac6dc9e89c94dfced18fa2e02f5e5bc",
  "v04_bank_outgoing_fact_v1": "aac6dc9e89c94dfced18fa2e02f5e5bc",
  "cashier_buyin_movements_dealer_pt_wage_payment_id_fkey": "f4ace41ef8f484c54abcd93d7d66ba00",
  "cashier_pt_source_shape": "ce0d14739bfbdea4f641fdedf7ac6337"
}$expected$::jsonb
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND NOT convalidated)
 THEN RAISE EXCEPTION 'v04_returns_movement_drift'; END IF;
END $catalog$;
DO $tables$
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE oid IN (
  'private.v04_cash_return_requests_v1'::regclass,
  'private.v04_cash_return_splits_v1'::regclass,
  'private.v04_bank_return_requests_v1'::regclass,
  'private.v04_bank_return_sources_v1'::regclass,
  'private.v04_bank_out_refs_v1'::regclass,
  'private.v04_bank_return_completions_v1'::regclass)
  AND relowner='postgres'::regrole AND relrowsecurity)<>6
 THEN RAISE EXCEPTION 'v04_returns_table_drift'; END IF;
END $tables$;
ROLLBACK;
