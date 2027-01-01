// Local pre-key-scope fixture. Real Auth/UI qualification is recorded separately.
// VINPOKER_PT_KEYSCOPE_NATIVE_DB plus absolute fixture/report JSON paths required.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';

const database = process.env.VINPOKER_PT_KEYSCOPE_NATIVE_DB;
assert.match(database ?? '', /^vinpoker_v01_keyscope_\d{8}[a-z0-9]+$/);
const [fixturePath, reportPath] = process.argv.slice(2);
assert.ok(fixturePath && isAbsolute(fixturePath) && reportPath && isAbsolute(reportPath));
assert.equal(existsSync(reportPath), false, 'retain existing evidence');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
assert.equal(fixture.production, false);
assert.equal(fixture.database, database);
const c = fixture.case;
for (const key of ['club', 'owner', 'dealer', 'statement', 'oldPayment']) assert.match(c[key], /^[0-9a-f-]{36}$/);
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const env = { ...process.env, PGHOST: '127.0.0.1', PGPORT: '5589', PGUSER: 'postgres', PGDATABASE: database };
for (const key of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE', 'PGOPTIONS', 'PGPASSWORD', 'PGPASSFILE']) delete env[key];
const run = input => {
  const r = spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'],
    { env, input, encoding: 'utf8', windowsHide: true, maxBuffer: 4e6 });
  return { exit: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
};
const sql = input => { const r = run(input); assert.equal(r.exit, 0, r.stderr); return r.stdout; };
assert.equal(sql('SELECT current_database()'), database);
assert.equal(sql('SHOW data_directory'), '/tmp/vinpoker-v04-auth-qe-20261208/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"), 'vinpoker-owned-pt-keyscope-20261208');
assert.equal(sql('SELECT count(*)FROM pg_stat_activity WHERE datname=current_database()AND pid<>pg_backend_pid()'), '0');
const source = readFileSync(new URL('../../supabase/pending-migrations/20261208130444_finance_pt_statement_key_scope_v1.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const body = source.replace(/\bBEGIN;/, '').replace(/COMMIT;\s*$/, '');
const signature = 'public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)';
const definition = () => sql(`SELECT pg_get_functiondef('${signature}'::regprocedure)`);
const beforeDefinition = definition();
assert.equal(sql(`SELECT md5(prosrc)FROM pg_proc WHERE oid='${signature}'::regprocedure`), '300f5a00eddb532094168541ff544eed');
assert.equal(sql(`SELECT statement_id IS NULL FROM public.dealer_pt_wage_payments WHERE id='${c.oldPayment}'`), 't');
const stateSql = `SELECT jsonb_build_object(
 'payments',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY id)::text,''))FROM public.dealer_pt_wage_payments x),
 'movements',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY id)::text,''))FROM public.cashier_buyin_movements x),
 'statements',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY id)::text,''))FROM public.dealer_payroll_statements x),
 'settlements',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY id)::text,''))FROM public.dealer_pt_wage_settlements x),
 'audit',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY id)::text,''))FROM public.payroll_audit_log x))`;
const before = sql(stateSql);
const auth = `SET LOCAL ROLE authenticated;SET LOCAL request.jwt.claims=${quote(JSON.stringify({ sub: c.owner, role: 'authenticated' }))};`;
const pay = key => `public.pay_finalized_part_time_payroll_statement('${c.statement}','bank','TEST NO TRANSFER',${quote(key)},'TEST source-scope regression')`;
const baseline = JSON.parse(sql('BEGIN;' + auth + 'SELECT ' + pay(c.oldKey) + ';ROLLBACK;'));
assert.equal(baseline.payment_id, c.oldPayment);
assert.notEqual(baseline.amount_vnd, c.amount);
assert.equal(sql(stateSql), before);
const conflict = run('BEGIN;' + body + auth + 'SELECT ' + pay(c.oldKey) + ';ROLLBACK;');
assert.notEqual(conflict.exit, 0);
assert.match(conflict.stderr, /PT_FINALIZED_STATEMENT_IDEMPOTENCY_CONFLICT/);
assert.equal(definition(), beforeDefinition);
assert.equal(sql(stateSql), before);
const refusals = [];
for (const [name, mutation] of [
  ['actor_immutable', 'ALTER FUNCTION public._assert_dealer_payroll_statement_actor(uuid)IMMUTABLE;'],
  ['payment_acl', `GRANT EXECUTE ON FUNCTION ${signature} TO anon;`],
  ['movement_invoker', 'ALTER FUNCTION floor_private.record_pt_cash_movement_v1()SECURITY INVOKER;'],
]) {
  const r = run('BEGIN;' + mutation + body + 'ROLLBACK;');
  assert.notEqual(r.exit, 0);
  assert.match(r.stderr, /finance_pt_key_scope_parent_catalog_drift/);
  assert.equal(definition(), beforeDefinition);
  assert.equal(sql(stateSql), before);
  refusals.push(name);
}
const postimageFault = run(source.replace('0d44537b717fca8fc5808a2ebc1cef13', '00000000000000000000000000000000'));
assert.notEqual(postimageFault.exit, 0);
assert.match(postimageFault.stderr, /finance_pt_key_scope_postimage_catalog_drift/);
assert.equal(definition(), beforeDefinition);
assert.equal(sql(stateSql), before);
const key = randomUUID();
const paid = sql('BEGIN;' + body + auth + 'SELECT ' + pay(key) + ';SELECT ' + pay(key) + ';RESET ROLE;' +
  `SELECT jsonb_build_object('method',p.payment_method,'amount',p.amount_vnd,'cashierShift',p.cashier_shift_id,'oldHash',(SELECT md5(to_jsonb(x)::text)FROM public.dealer_pt_wage_payments x WHERE id='${c.oldPayment}'))FROM public.dealer_pt_wage_payments p WHERE p.statement_id='${c.statement}';ROLLBACK;`)
  .split(/\r?\n/).filter(line => line.startsWith('{')).map(JSON.parse);
assert.equal(paid.length, 3);
assert.equal(paid[0].amount_vnd, c.amount);
assert.notEqual(paid[0].payment_id, c.oldPayment);
assert.equal(paid[0].idempotent, false);
assert.equal(paid[1].payment_id, paid[0].payment_id);
assert.equal(paid[1].idempotent, true);
assert.equal(paid[2].method, 'bank');
assert.equal(paid[2].cashierShift, null);
assert.equal(paid[2].oldHash, fixture.before.oldHash);
assert.equal(definition(), beforeDefinition);
assert.equal(sql(stateSql), before);
const result = { status: 'OWNED_NATIVE_PT_NULL_STATEMENT_KEY_SCOPE_PASS', database,
  sourceSha256: createHash('sha256').update(source).digest('hex'), baselineWrongReceiptReproduced: true,
  conflictRefused: true, guardRefusals: refusals, freshBankPaymentAndSameKeyRetry: true,
  postimageFailureRolledBack: true, allTrialsRolledBack: true, legacyAndDocumentHashesUnchanged: true, production: false };
writeFileSync(reportPath, JSON.stringify(result, null, 2), { flag: 'wx' });
console.log(JSON.stringify(result));
