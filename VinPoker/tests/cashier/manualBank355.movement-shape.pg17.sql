-- Run only on the disposable upgrade rehearsal; evaluates the real CHECK.
BEGIN;
DO $$ BEGIN
 IF current_setting('port') <> '5551'
 OR current_database() NOT LIKE 'vinpoker_upgrade351_%' THEN
  RAISE EXCEPTION 'isolated_upgrade_fixture_required';
 END IF;
END $$;

CREATE FUNCTION pg_temp.movement_shape_accepts(p_patch jsonb) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE expression text; accepted boolean;
 base jsonb := jsonb_build_object(
  'purpose','buyin','direction','in','method','cash',
  'amount',100000,'applied_amount',100000,
  'registration_id','35500000-0000-4000-8000-000000000001',
  'tournament_id','35500000-0000-4000-8000-000000000002',
  'shift_id','35500000-0000-4000-8000-000000000003',
  'bank_transaction_id',NULL,'refund_id',NULL,
  'prize_payment_id',NULL,'manual_bank_receipt_id',NULL);
BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO STRICT expression
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass
 AND conname='cashier_movement_shape';
 EXECUTE 'SELECT ('||expression||') IS NOT FALSE FROM jsonb_populate_record('
  ||'NULL::public.cashier_buyin_movements,$1) r' INTO accepted USING base||p_patch;
 RETURN accepted;
END $$;

DO $$
DECLARE bank jsonb := '{"method":"bank","shift_id":null,"bank_transaction_id":"35500000-0000-4000-8000-000000000004"}';
 manual jsonb := '{"method":"bank","shift_id":null,"manual_bank_receipt_id":"35500000-0000-4000-8000-000000000005"}';
 prize jsonb := '{"purpose":"prize_payout","direction":"out","registration_id":null,"prize_payment_id":"35500000-0000-4000-8000-000000000006"}';
 cases jsonb; item jsonb; actual boolean; total integer := 0;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_attribute
  WHERE attrelid='public.cashier_buyin_movements'::regclass
  AND attname='manual_bank_receipt_id' AND NOT attisdropped) THEN
  RAISE EXCEPTION 'manual_bank_not_installed';
 END IF;
 cases := jsonb_build_array(
  jsonb_build_array('cash_buyin','{}'::jsonb,true),
  jsonb_build_array('verified_bank_buyin',bank,true),
  jsonb_build_array('cash_refund','{"purpose":"refund","direction":"out","refund_id":"35500000-0000-4000-8000-000000000007"}'::jsonb,true),
  jsonb_build_array('bank_refund','{"purpose":"refund","direction":"out","method":"bank","shift_id":null,"refund_id":"35500000-0000-4000-8000-000000000007"}'::jsonb,true),
  jsonb_build_array('drawer_adjustment','{"purpose":"drawer_adjustment","registration_id":null}'::jsonb,true),
  jsonb_build_array('existing_cash_prize',prize,true),
  jsonb_build_array('manual_bank',manual,true),
  jsonb_build_array('manual_and_prize',manual||jsonb_build_object('prize_payment_id','35500000-0000-4000-8000-000000000006'),false),
  jsonb_build_array('manual_and_bank_event',manual||bank,false),
  jsonb_build_array('manual_cash',manual||'{"method":"cash"}'::jsonb,false),
  jsonb_build_array('manual_refund',manual||'{"purpose":"refund","direction":"out"}'::jsonb,false),
  jsonb_build_array('prize_and_manual',prize||manual,false),
  jsonb_build_array('prize_wrong_direction',prize||'{"direction":"in"}'::jsonb,false),
  jsonb_build_array('prize_amount_mismatch',prize||'{"applied_amount":99999}'::jsonb,false),
  jsonb_build_array('bank_missing_event','{"method":"bank","shift_id":null}'::jsonb,false));
 FOR item IN SELECT value FROM jsonb_array_elements(cases) LOOP
  actual := pg_temp.movement_shape_accepts(item->1);
  IF actual IS DISTINCT FROM (item->>2)::boolean THEN
   RAISE EXCEPTION 'movement_shape_case_failed:%',item->>0;
  END IF;
  total := total+1;
 END LOOP;
 RAISE NOTICE 'PASS_355_REAL_CONSTRAINT_%_CASES',total;
END $$;
ROLLBACK;
