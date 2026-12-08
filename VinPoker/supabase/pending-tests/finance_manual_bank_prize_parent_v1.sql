-- Run after the pending parent migration, before417, on an isolated database.
-- Constraint/trigger catalog checks only; this is not a public payout journey.
BEGIN;
DO $verify$ BEGIN
 IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
     WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape')
    IS DISTINCT FROM '1966bd7f4ac75fc2b457f9fceaf94ceb'
 OR (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
     WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check')
    IS DISTINCT FROM 'ac257a85a122fcd124a63e4b58dafa2f'
 THEN RAISE EXCEPTION 'required417_constraints_missing'; END IF;
 IF NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.tournament_prize_payments'::regclass
   AND tgname='cashier_prize_drawer_outflow' AND tgenabled='O'
   AND tgfoid='private.cashier_record_prize_drawer_outflow_v1()'::regprocedure)
 OR (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc
     WHERE oid='private.cashier_record_prize_drawer_outflow_v1()'::regprocedure)
    IS DISTINCT FROM 'a3b81f02c6afbcaedeb0075551c2dff6'
 THEN RAISE EXCEPTION 'audited_prize_trigger_missing'; END IF;
 IF has_function_privilege('authenticated','private.cashier_record_prize_drawer_outflow_v1()','EXECUTE')
 OR has_function_privilege('service_role','private.cashier_record_prize_drawer_outflow_v1()','EXECUTE')
 OR has_function_privilege('anon','private.cashier_record_prize_drawer_outflow_v1()','EXECUTE')
 THEN RAISE EXCEPTION 'private_prize_trigger_exposed'; END IF;
END $verify$;

-- Copy CHECKs, not business FKs/triggers: exercise source-shape acceptance only.
CREATE TEMP TABLE movement_shape_cases
 (LIKE public.cashier_buyin_movements INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
DO $cases$
DECLARE item record; base jsonb; accepted boolean; row_value jsonb;
BEGIN
 base:=jsonb_build_object('id',gen_random_uuid(),'club_id',gen_random_uuid(),
   'actor_id',gen_random_uuid(),'idempotency_key','shape-test','created_at',now(),
   'direction','in','method','cash','purpose','buyin','amount',100,'applied_amount',100,
   'registration_id',gen_random_uuid(),'tournament_id',gen_random_uuid(),'shift_id',gen_random_uuid());
 FOR item IN SELECT * FROM (VALUES
   ('cash_buyin','{}'::jsonb,true),
   ('bank_buyin',jsonb_build_object('method','bank','shift_id',NULL,'bank_transaction_id',gen_random_uuid()),true),
   ('manual_bank',jsonb_build_object('method','bank','shift_id',NULL,'manual_bank_receipt_id',gen_random_uuid()),true),
   ('prize_cash',jsonb_build_object('purpose','prize_payout','direction','out','registration_id',NULL,'prize_payment_id',gen_random_uuid()),true),
   ('manual_and_prize',jsonb_build_object('method','bank','shift_id',NULL,'manual_bank_receipt_id',gen_random_uuid(),'prize_payment_id',gen_random_uuid()),false),
   ('prize_and_manual',jsonb_build_object('purpose','prize_payout','direction','out','registration_id',NULL,'prize_payment_id',gen_random_uuid(),'manual_bank_receipt_id',gen_random_uuid()),false),
   ('prize_without_receipt',jsonb_build_object('purpose','prize_payout','direction','out','registration_id',NULL),false),
   ('bank_prize',jsonb_build_object('purpose','prize_payout','direction','out','method','bank','registration_id',NULL,'prize_payment_id',gen_random_uuid()),false),
   ('prize_with_unapplied_money',jsonb_build_object('purpose','prize_payout','direction','out','registration_id',NULL,'prize_payment_id',gen_random_uuid(),'applied_amount',99),false)
 )v(name,delta,allowed) LOOP
   row_value:=base||item.delta; accepted:=true;
   BEGIN
     INSERT INTO pg_temp.movement_shape_cases
       SELECT * FROM jsonb_populate_record(NULL::pg_temp.movement_shape_cases,row_value);
   EXCEPTION WHEN check_violation THEN accepted:=false;
   END;
   IF accepted IS DISTINCT FROM item.allowed THEN RAISE EXCEPTION 'movement_shape_case_failed: %',item.name; END IF;
 END LOOP;
END $cases$;
ROLLBACK;
