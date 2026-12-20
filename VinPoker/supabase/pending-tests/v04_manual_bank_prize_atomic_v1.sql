-- Isolated TEST only. Evaluate the actual CHECK against transient row values.
BEGIN READ ONLY;
DO $test$
DECLARE
  shape text;
  k uuid := gen_random_uuid();
  bank jsonb := jsonb_build_object('purpose','buyin','method','bank','direction','in',
    'manual_bank_receipt_id',k,'registration_id',k,'tournament_id',k,'amount',100,'applied_amount',100);
  prize jsonb := jsonb_build_object('purpose','prize_payout','method','cash','direction','out',
    'prize_payment_id',k,'shift_id',k,'tournament_id',k,'amount',100,'applied_amount',100);
  deposit jsonb := jsonb_build_object('purpose','buyin_deposit_v2','method','cash','direction','in',
    'v04_intent_id',k,'shift_id',k,'tournament_id',k,'amount',100,'applied_amount',0);
  sample record;
  ok boolean;
BEGIN
  IF EXISTS (SELECT FROM public.cashier_tour_settings WHERE manual_bank_receipts_enabled)
     OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.tournament_prize_payments'::regclass
          AND tgname='cashier_prize_drawer_outflow' AND tgenabled='O') THEN
    RAISE EXCEPTION 'unexpected activation state';
  END IF;
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT shape FROM pg_constraint
    WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape' AND convalidated;
  FOR sample IN SELECT * FROM (VALUES
    ('cash deposit',deposit,true),
    ('bank deposit',(deposit-'shift_id')||jsonb_build_object('method','bank','bank_transaction_id',k),true),
    ('cash return',deposit||jsonb_build_object('purpose','buyin_deposit_return_v2','direction','out'),true),
    ('deposit with prize',deposit||jsonb_build_object('prize_payment_id',k),false),
    ('deposit with manual receipt',deposit||jsonb_build_object('manual_bank_receipt_id',k),false),
    ('deposit without intent',deposit-'v04_intent_id',false),
    ('deposit applied early',deposit||jsonb_build_object('applied_amount',100),false),
    ('bank',bank,true), ('prize',prize,true),
    ('mixed bank',bank||jsonb_build_object('prize_payment_id',k),false),
    ('mixed prize',prize||jsonb_build_object('manual_bank_receipt_id',k),false),
    ('allocated bank',bank||jsonb_build_object('v04_intent_id',k),false),
    ('allocated prize',prize||jsonb_build_object('v04_intent_id',k),false),
    ('prize mismatch',prize||jsonb_build_object('applied_amount',99),false),
    ('prize without shift',prize-'shift_id',false)
  ) AS cases(label,payload,expected) LOOP
    EXECUTE format('SELECT (%s) FROM jsonb_populate_record(NULL::public.cashier_buyin_movements,$1)',shape)
      INTO ok USING sample.payload;
    IF ok IS DISTINCT FROM sample.expected THEN RAISE EXCEPTION 'unexpected check result for %',sample.label; END IF;
  END LOOP;
END $test$;
ROLLBACK;
