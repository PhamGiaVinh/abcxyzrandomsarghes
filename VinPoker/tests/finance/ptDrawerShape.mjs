import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Synthetic movement and trigger dependencies only. No managed migration or production actor.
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
const catalog = JSON.parse(expense.split('$pinned_pt$')[1]);
const pins = catalog.constraints;
const observed = section(expense, 'SELECT jsonb_build_object(\n \'constraints\'', ' INTO actual;');
const projected = Object.fromEntries(Object.entries(catalog).map(([key, rows]) => [
  key, rows.filter(row => key === 'source_columns' || [
    'cashier_manual_bank_one_movement_v1', 'cashier_one_movement_per_pt_wage_payment',
    'cashier_manual_bank_source_v1', 'cashier_buyin_movements_dealer_pt_wage_payment_id_fkey',
    'cashier_pt_source_shape', 'cashier_movement_shape', 'cashier_buyin_movements_purpose_check',
    'finance_bind_pt_cash_drawer', 'finance_preserve_pt_cash_source',
    'finance_record_pt_cash_movement', 'finance_verify_pt_cash_movement',
    'cashier_shift_summary_v1', 'cashier_cashflow_range_v1',
    'bind_pt_cash_drawer_v1', 'preserve_pt_cash_source_v1', 'record_pt_cash_movement_v1', 'verify_pt_cash_movement_v1',
  ].includes(row.name)),
]));
assert.equal(Object.values(projected).flat().length, 20);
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
  club_id uuid,actor_id uuid,idempotency_key text,reason text,prize_payment_id uuid, ${original}
);
DO $migration$ DECLARE previous_shape text; BEGIN
${prizeDDL} END $migration$;
${guard(shape,'a9adb6bb4765ebf05e08b81d266fc5ef')}
ALTER TABLE public.cashier_buyin_movements ADD COLUMN manual_bank_receipt_id uuid;
${bankDDL} END $shape$;
${guard(shape,'1966bd7f4ac75fc2b457f9fceaf94ceb')}
${guard(purpose,'ac257a85a122fcd124a63e4b58dafa2f')}
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA floor_private;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'select md5(''actor'')::uuid';
CREATE FUNCTION public._assert_dealer_payroll_statement_actor(uuid) RETURNS uuid LANGUAGE sql AS 'select auth.uid()';
CREATE TABLE floor_private.cashier_manual_bank_receipts_v1(id uuid,club_id uuid,tournament_id uuid,
 registration_id uuid,actor_id uuid,amount bigint,unique(id,club_id,tournament_id,registration_id,actor_id,amount));
${section(bank, 'ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_manual_bank_source_v1', 'END $shape$;')}
${section(bank, 'CREATE UNIQUE INDEX IF NOT EXISTS cashier_manual_bank_one_movement_v1', 'ALTER TABLE public.cashier_tour_settings ADD COLUMN')}
CREATE TABLE public.cashier_till_shifts(id uuid primary key,club_id uuid,closed_at timestamptz);
CREATE TABLE public.cashier_tour_settings(club_id uuid);
CREATE TABLE public.dealer_pt_wage_payments(id uuid primary key default gen_random_uuid(),
 club_id uuid,paid_by uuid default auth.uid(),payment_method text,amount_vnd bigint,voided_at timestamptz);
${section(pt, 'ALTER TABLE public.cashier_tour_settings ADD COLUMN IF NOT EXISTS pt_cash_drawer_link_enabled', 'DO $extend_only$')}
${ptDDL} END $extend_only$;
DO $$ BEGIN
${checks.join('\n')}
END $$;
SAVEPOINT shape_cases;
INSERT INTO dealer_pt_wage_payments(id) VALUES(md5('shape')::uuid);
INSERT INTO public.cashier_buyin_movements(purpose,method,direction,amount,applied_amount,shift_id,dealer_pt_wage_payment_id)
VALUES ('dealer_pt_wage','cash','out',50001,50001,gen_random_uuid(),md5('shape')::uuid);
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
ROLLBACK TO shape_cases;
${section(pt,'CREATE FUNCTION floor_private.bind_pt_cash_drawer_v1()', '-- Existing close RPC')}
DO $cases$
DECLARE club uuid:=gen_random_uuid(); till uuid:=gen_random_uuid(); receipt uuid;
BEGIN
 INSERT INTO cashier_tour_settings(club_id) VALUES(club);
 INSERT INTO dealer_pt_wage_payments(club_id,payment_method,amount_vnd) VALUES(club,'cash',100);
 UPDATE cashier_tour_settings SET pt_cash_drawer_link_enabled=true;
 INSERT INTO dealer_pt_wage_payments(club_id,payment_method,amount_vnd) VALUES(club,'bank',200);
 IF EXISTS(SELECT FROM cashier_buyin_movements) THEN RAISE EXCEPTION 'unexpected movement'; END IF;
 BEGIN
  INSERT INTO dealer_pt_wage_payments(club_id,payment_method,amount_vnd) VALUES(club,'cash',300);
  RAISE EXCEPTION 'missing till accepted';
 EXCEPTION WHEN SQLSTATE '55000' THEN
  IF SQLERRM <> 'FINANCE_CASH_OPEN_SHIFT_REQUIRED' THEN RAISE; END IF;
 END;
 INSERT INTO cashier_till_shifts VALUES(till,club,null);
 INSERT INTO dealer_pt_wage_payments(club_id,payment_method,amount_vnd) VALUES(club,'cash',50001) RETURNING id INTO receipt;
 IF (SELECT count(*) FROM cashier_buyin_movements)<>1 OR NOT EXISTS(
  SELECT FROM cashier_buyin_movements WHERE dealer_pt_wage_payment_id=receipt AND shift_id=till
  AND club_id=club AND amount=50001 AND applied_amount=amount AND actor_id=auth.uid() AND direction='out')
 THEN RAISE EXCEPTION 'receipt not conserved'; END IF;
 BEGIN
  UPDATE dealer_pt_wage_payments SET cashier_shift_id=null WHERE id=receipt;
  RAISE EXCEPTION 'receipt unlinked';
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM <> 'FINANCE_CASH_SOURCE_IMMUTABLE' THEN RAISE; END IF;
 END;
 RAISE NOTICE 'PASS 20 projected catalog entries and PT source triggers';
END $cases$;
ALTER TABLE cashier_till_shifts ADD opening_cash bigint default 100000, ADD opened_at timestamptz default now(),
 ADD expected_cash bigint, ADD counted_cash bigint, ADD variance_cash bigint;
ALTER TABLE cashier_buyin_movements ADD created_at timestamptz default now();
CREATE TABLE club_accountants(club_id uuid,user_id uuid);
CREATE TABLE user_roles(user_id uuid,role text);
CREATE TABLE bank_transactions(id uuid,provider text,status text,transfer_type text,api_verified_at timestamptz,
 amount bigint,occurred_at timestamptz,created_at timestamptz,account_number text);
CREATE TABLE platform_bank_accounts(account_number text,club_id uuid,is_active boolean);
CREATE TABLE tournament_registrations(id uuid,club_id uuid,buy_in bigint,price_snapshot jsonb,
 confirmed_at timestamptz,cashier_paid_at timestamptz);
CREATE TABLE cashier_refund_requests(club_id uuid,registration_id uuid,status text,paid_at timestamptz);
CREATE FUNCTION public.is_club_cashier(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT $1=md5('actor')::uuid AND EXISTS(SELECT FROM cashier_tour_settings WHERE club_id=$2)
$$;
${section(pt,'CREATE OR REPLACE FUNCTION "public"."cashier_shift_summary_v1"', 'COMMIT;')}
REVOKE ALL ON FUNCTION cashier_shift_summary_v1,cashier_cashflow_range_v1 FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cashier_shift_summary_v1,cashier_cashflow_range_v1 TO authenticated;
DO $catalog$
DECLARE actual jsonb; expected jsonb := $pinned$${JSON.stringify(projected)}$pinned$;
BEGIN
 ${observed} INTO actual;
 IF NOT actual @> expected THEN
  RAISE EXCEPTION '418 projected catalog mismatch: %', (
   SELECT string_agg(k || '/' || coalesce(v->>'name',v->>'column'),',')
   FROM jsonb_each(expected) e(k,arr), lateral jsonb_array_elements(arr) v
   WHERE NOT coalesce((actual->k) @> jsonb_build_array(v),false));
 END IF;
END $catalog$;
CREATE TEMP TABLE receipt_check AS
 SELECT p.id,p.club_id,p.cashier_shift_id,m.created_at FROM dealer_pt_wage_payments p
 JOIN cashier_buyin_movements m ON m.dealer_pt_wage_payment_id=p.id;
GRANT SELECT ON receipt_check TO authenticated;
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
DO $readback$
DECLARE r record; summary jsonb; flow jsonb;
BEGIN
 SELECT * INTO STRICT r FROM receipt_check;
 summary:=cashier_shift_summary_v1(r.cashier_shift_id);
 flow:=cashier_cashflow_range_v1(r.club_id,r.created_at,r.created_at+interval '1 second');
 IF summary->>'club_id' IS DISTINCT FROM r.club_id::text
 OR summary->>'expected_cash' IS DISTINCT FROM '49999'
 OR summary#>>'{totals,dealer_pt_cash_out}' IS DISTINCT FROM '50001'
 OR summary#>>'{totals,movement_count}' IS DISTINCT FROM '1'
 OR flow#>>'{cash_flow,dealer_pt_cash_out}' IS DISTINCT FROM '50001'
 OR flow#>>'{cash_flow,cash_out}' IS DISTINCT FROM '0'
 OR cashier_cashflow_range_v1(r.club_id,r.created_at-interval '1 second',r.created_at)
    #>>'{cash_flow,dealer_pt_cash_out}' IS DISTINCT FROM '0'
 OR cashier_cashflow_range_v1(gen_random_uuid(),r.created_at,r.created_at+interval '1 second')
    ->>'error' IS DISTINCT FROM 'actor_not_allowed'
 THEN RAISE EXCEPTION 'PT reader mismatch'; END IF;
 RAISE NOTICE 'PASS post-commit shift and range totals, bounds and foreign club';
END $readback$;
ROLLBACK;`);
