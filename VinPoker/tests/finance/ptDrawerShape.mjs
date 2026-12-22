import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Only exercise the movement CHECKs. This harness cannot qualify a full migration,
// grants, triggers, FKs or existing payment data.
const read = name => readFileSync(new URL('../../supabase/' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const base = read('migrations/20270115000003_cashier_tour_money_v1.sql');
const prize = read('pending-migrations/20261121055644_multiday_prize_cash_drawer_v1.sql');
const bank = read('pending-migrations/20270128000502_cashier_manual_bank_prize_compatible_v2.sql');
const pt = read('pending-migrations/20270128000417_finance_pt_cash_manual_bank_compatible_v2.sql');
const expense = read('pending-migrations/20270128000418_finance_expense_cash_manual_bank_compatible_v2.sql');
function section(sql, start, end) {
  const i = sql.indexOf(start);
  const j = sql.indexOf(end, i + start.length);
  assert(i >= 0 && j > i, 'Missing SQL boundary: ' + start);
  return sql.slice(i, j);
}
const pins = JSON.parse(expense.split('$pinned_pt$')[1]).constraints;
const shape = 'cashier_movement_shape';
const purpose = 'cashier_buyin_movements_purpose_check';
const guard = (name, md5) => `
DO $$ BEGIN
 IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
     WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='${name}' AND convalidated)
     IS DISTINCT FROM '${md5}' THEN RAISE EXCEPTION 'unexpected ${name} before next step'; END IF;
END $$;`;
const checks = [shape, purpose, 'cashier_pt_source_shape'].map(name => {
  const expected = pins.find(c => c.name === name && c.validated);
  assert(expected);
  return `IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
    WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='${name}' AND convalidated)
    IS DISTINCT FROM $expected$${expected.definition}$expected$ THEN RAISE EXCEPTION '418 mismatch: ${name}'; END IF;`;
});
const prizeDDL = section(prize, 'SELECT pg_get_expr(conbin,conrelid) INTO STRICT previous_shape', 'END $migration$;');
const bankDDL = section(bank, 'DO $shape$', 'ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_manual_bank_source_v1');
const ptDDL = section(pt, 'DO $extend_only$', 'END $extend_only$;');
const original = section(base, 'CONSTRAINT cashier_movement_shape CHECK (', '\n);');
console.log(`
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'pt_drawer_shape_ci' OR current_setting('server_version_num')::int/10000 <> 17
    OR to_regclass('public.cashier_buyin_movements') IS NOT NULL
 THEN RAISE EXCEPTION 'requires empty disposable PG17'; END IF;
END $$;
CREATE TABLE public.cashier_buyin_movements(
  purpose text NOT NULL CHECK(purpose IN ('buyin','refund','drawer_adjustment')),
  method text NOT NULL, direction text NOT NULL, amount bigint NOT NULL, applied_amount bigint NOT NULL,
  shift_id uuid, registration_id uuid, tournament_id uuid, refund_id uuid, bank_transaction_id uuid,
  prize_payment_id uuid, ${original}
);
DO $migration$ DECLARE previous_shape text; BEGIN
${prizeDDL} END $migration$;
${guard(shape,'a9adb6bb4765ebf05e08b81d266fc5ef')}
ALTER TABLE public.cashier_buyin_movements ADD COLUMN manual_bank_receipt_id uuid;
${bankDDL} END $shape$;
${guard(shape,'1966bd7f4ac75fc2b457f9fceaf94ceb')}
${guard(purpose,'ac257a85a122fcd124a63e4b58dafa2f')}
ALTER TABLE public.cashier_buyin_movements ADD COLUMN dealer_pt_wage_payment_id uuid;
${ptDDL} END $extend_only$;
DO $$ BEGIN
${checks.join('\n')}
END $$;
INSERT INTO public.cashier_buyin_movements(purpose,method,direction,amount,applied_amount,shift_id,dealer_pt_wage_payment_id)
VALUES ('dealer_pt_wage','cash','out',50001,50001,gen_random_uuid(),gen_random_uuid());
DO $$ DECLARE change text; BEGIN
 FOREACH change IN ARRAY ARRAY['manual_bank_receipt_id=gen_random_uuid()', 'prize_payment_id=gen_random_uuid()',
   'dealer_pt_wage_payment_id=NULL','shift_id=NULL','applied_amount=50000','method=''bank''','direction=''in''']
 LOOP
  BEGIN
   EXECUTE 'UPDATE public.cashier_buyin_movements SET ' || change;
   RAISE EXCEPTION 'accepted invalid PT movement %',change;
  EXCEPTION WHEN check_violation THEN NULL;
  END;
 END LOOP;
 RAISE NOTICE 'PASS prize -> 502 -> 417 -> 418 movement checks, valid PT cash and seven invalid variants';
END $$;
ROLLBACK;`);
