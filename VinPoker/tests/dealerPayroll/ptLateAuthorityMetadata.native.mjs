// Local pre421 fixture only. Does not import or target the retained55441 runtime.
// Required: VINPOKER_PT421_NATIVE_DB and a new absolute JSON report path argument.
// This checks migration guards/atomicity. Actual GoTrue/UI wait tests are separate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';

const database = process.env.VINPOKER_PT421_NATIVE_DB;
assert.match(database ?? '', /^vinpoker_v01_pt421_\d{8}[a-z0-9]+$/);
const report = process.argv[2];
assert.ok(report && isAbsolute(report) && report.endsWith('.json'));
assert.equal(existsSync(report), false, 'keep prior evidence');
const env = { ...process.env, PGHOST: '127.0.0.1', PGPORT: '5589', PGUSER: 'postgres', PGDATABASE: database };
for (const key of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE', 'PGOPTIONS', 'PGPASSWORD', 'PGPASSFILE']) delete env[key];
const run = input => {
  const result = spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',
    ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], { env, input, encoding: 'utf8', windowsHide: true, maxBuffer: 4e6 });
  return { exit: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
};
const sql = input => {
  const result = run(input);
  assert.equal(result.exit, 0, result.stderr);
  return result.stdout;
};
assert.equal(sql('SELECT current_database()'), database);
assert.equal(sql('SHOW data_directory'), '/tmp/vinpoker-v04-auth-qe-20261208/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()"),
  'vinpoker-owned-pt421-20261208');
assert.equal(sql('SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()'), '0');

const source = readFileSync(new URL('../../supabase/pending-migrations/20261208122113_finance_pt_authority_after_wait_v2.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const body = source.replace(/\bBEGIN;/, '').replace(/COMMIT;\s*$/, '');
const metadataSql = `SELECT jsonb_agg(jsonb_build_object('name',p.proname,'body',md5(p.prosrc),
 'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'config',p.proconfig,
 'definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind)ORDER BY p.proname)
 FROM pg_proc p WHERE p.oid IN(
 'public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'::regprocedure,
 'floor_private.record_pt_cash_movement_v1()'::regprocedure,
 'public._assert_dealer_payroll_statement_actor(uuid)'::regprocedure)`;
const before = JSON.parse(sql(metadataSql));
assert.equal(before.find(row => row.name === 'pay_finalized_part_time_payroll_statement').body,
  'aef6ec6ce2d1db9fe44ed43bf8bd4d08', 'pre421 source required; do not get false-positive guard results on an upgraded fixture');
const tables = ['dealer_pt_wage_payments', 'dealer_payroll_statements', 'dealer_pt_wage_settlements',
  'dealer_payroll_statement_lines', 'cashier_buyin_movements', 'payroll_audit_log'];
const historySql = 'SELECT jsonb_build_object(' + tables.map(table =>
  `'${table}',(SELECT md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY to_jsonb(x)::text)::text,''))FROM public.${table} x)`).join(',') + ')';
const history = sql(historySql);
const results = [];
for (const [name, mutation] of [
  ['actor_immutable', 'ALTER FUNCTION public._assert_dealer_payroll_statement_actor(uuid) IMMUTABLE;'],
  ['actor_acl', 'GRANT EXECUTE ON FUNCTION public._assert_dealer_payroll_statement_actor(uuid) TO authenticated;'],
  ['payment_owner', 'ALTER FUNCTION public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text) OWNER TO authenticated;'],
  ['movement_invoker', 'ALTER FUNCTION floor_private.record_pt_cash_movement_v1() SECURITY INVOKER;'],
  ['movement_search_path', 'ALTER FUNCTION floor_private.record_pt_cash_movement_v1() SET search_path=public;'],
]) {
  const result = run('BEGIN;' + mutation + body + 'ROLLBACK;');
  assert.notEqual(result.exit, 0, name);
  assert.match(result.stderr, /finance_pt_wait_v2_parent_catalog_drift/);
  assert.deepEqual(JSON.parse(sql(metadataSql)), before);
  assert.equal(sql(historySql), history);
  results.push({ name, refused: true });
}
const brokenPostimage = source.replace('300f5a00eddb532094168541ff544eed', '00000000000000000000000000000000');
const fault = run(brokenPostimage);
assert.notEqual(fault.exit, 0);
assert.match(fault.stderr, /finance_pt_wait_v2_postimage_catalog_drift/);
assert.deepEqual(JSON.parse(sql(metadataSql)), before);
assert.equal(sql(historySql), history);
const positive = JSON.parse(sql('BEGIN;' + body + metadataSql + ';ROLLBACK;'));
assert.equal(positive.find(row => row.name === 'pay_finalized_part_time_payroll_statement').body, '300f5a00eddb532094168541ff544eed');
assert.equal(positive.find(row => row.name === 'record_pt_cash_movement_v1').body, '6a3f842694bdd71c8be67204902259fe');
assert.deepEqual(positive.find(row => row.name === '_assert_dealer_payroll_statement_actor'),
  before.find(row => row.name === '_assert_dealer_payroll_statement_actor'));
assert.deepEqual(JSON.parse(sql(metadataSql)), before);
assert.equal(sql(historySql), history);
const result = { status: 'OWNED_NATIVE_PT421_METADATA_AND_ATOMIC_ROLLBACK_PASS', database,
  sourceSha256: createHash('sha256').update(source).digest('hex'), guardRefusals: results,
  postimageFaultRollsBackBothBodies: true, positiveOuterRollback: true, historyUnchanged: true,
  production: false, scope: 'Native source guards only; no payment, Auth or UI qualification inferred.' };
writeFileSync(report, JSON.stringify(result, null, 2), { flag: 'wx' });
console.log(JSON.stringify(result));
