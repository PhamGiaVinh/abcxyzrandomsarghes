import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

// The caller admits resources and starts only the existing owned TEST cluster.
// This runner neither starts services nor installs a persistent migration.
assert.equal(process.env.VINPOKER_FNB_CAPTURED_BANK_NATIVE, 'owned-v07-x-only');
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const root = fileURLToPath(new URL('../../', import.meta.url));
const outputDirectory = process.argv[3];
assert.ok(outputDirectory, 'A fresh evidence directory is required');
mkdirSync(outputDirectory); // Existing evidence must never be overwritten.
const env = {...process.env, PGHOST: '127.0.0.1', PGPORT: '5669', PGUSER: 'postgres',
  PGDATABASE: 'vinpoker_owned_v07_quote_20261211x', PGCONNECT_TIMEOUT: '5'};
for (const key of ['PGPASSWORD', 'PGHOSTADDR', 'PGOPTIONS', 'PGSERVICE', 'PGSERVICEFILE',
  'DATABASE_URL', 'SUPABASE_DB_URL']) delete env[key];
const hash = text => createHash('sha256').update(text).digest('hex');
const lf = text => text.replace(/\r\n?/g, '\n');
const literal = text => "'" + text.replaceAll("'", "''") + "'";
let sequence = 0;
function run(text) {
  const path = join(outputDirectory, `query-${++sequence}.utf8.sql`);
  writeFileSync(path, text, 'utf8');
  return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',
    ['-w', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-f', path],
    {env, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 8e6});
}
function sql(text) {
  const result = run(text);
  assert.equal(result.status, 0,
    (result.stderr?.match(/(?:ERROR|FATAL):[^\r\n]+/) || ['Native SQL failed; inspect retained evidence'])[0]);
  return result.stdout.trim();
}
const readOnly = text => sql(`BEGIN READ ONLY;${text};ROLLBACK;`);
assert.equal(readOnly('SHOW data_directory'), '/tmp/vinpoker-v11-load-c-20261211/pgdata');
assert.equal(readOnly("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),
  'vinpoker-owned-v07-quote-20261211x');
assert.equal(readOnly("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"), '0');
assert.equal(readOnly("SELECT count(*)FROM pg_stat_activity WHERE pid<>pg_backend_pid()AND backend_type IN('client backend','walsender')"), '0');
assert.equal(readOnly("SELECT count(*)FROM supabase_migrations.schema_migrations WHERE version IN('20261212064500','20261212065000')"), '0');
function frozenInput(key) {
  const reference = fixture[key];
  assert.ok(reference?.path && reference.sha256, `Missing frozen ${key}`);
  const bytes = readFileSync(reference.path);
  assert.equal(hash(bytes), reference.sha256, `${key} changed`);
  return bytes.toString('utf8');
}
const prefix = frozenInput('parentSql'), facts = frozenInput('factsSql'), reads = frozenInput('receiverSql');
assert.ok(!/^BEGIN;$/m.test(prefix) && !/^COMMIT;$/m.test(prefix), 'Parent statements must remain inside this rollback');
assert.ok(/^BEGIN READ ONLY;/.test(facts), 'Protected facts query must open read-only');
const strip = text => {
  assert.equal((text.match(/^BEGIN;$/gm) || []).length, 1);
  assert.equal((text.match(/^COMMIT;$/gm) || []).length, 1);
  return text.replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
};
const specs = [
  ['bank', 'supabase/pending-migrations/20261212064500_captured_fnb_pending_bank_amendment_v3.sql',
    'fnb_bank_amend_parent_catalog_drift', 'captured_fnb_bank_source_authority_drift'],
  ['hold', 'supabase/maintenance/captured_fnb_pending_bank_amendment_api_hold_v3.sql',
    'fnb_bank_amend_hold_catalog_drift', 'captured_fnb_bank_hold_source_authority_drift'],
  ['table', 'supabase/pending-migrations/20261212065000_captured_fnb_table_cash_quote_v4.sql',
    'fnb_table_cash_quote_parent_drift', 'captured_fnb_table_source_authority_drift'],
].map(([name, path, parentError, helperError]) => {
  const bytes = readFileSync(root + path);
  assert.equal(hash(bytes), fixture.sourceHashes?.[path], `Unfrozen candidate ${path}`);
  return {name, path, parentError, helperError, source: strip(lf(bytes.toString('utf8')))};
});
const mutations = [
  ['missing-trigger', 'DROP TRIGGER fnb_capture_order_source_v1 ON public.fnb_orders', 'catalog'],
  ['disabled-trigger', 'ALTER TABLE public.fnb_orders DISABLE TRIGGER fnb_capture_order_source_v1', 'catalog'],
  ['extra-trigger', 'CREATE TRIGGER v07_unexpected_capture_probe AFTER INSERT ON public.fnb_orders FOR EACH ROW EXECUTE FUNCTION floor_private.capture_fnb_order_source_v1()', 'catalog'],
  ['helper-body', "DO $drift$DECLARE d text;b text;BEGIN SELECT pg_get_functiondef(oid),prosrc INTO STRICT d,b FROM pg_proc WHERE oid='floor_private.capture_fnb_order_source_v1()'::regprocedure;EXECUTE replace(d,b,b||chr(10)||'-- native guarded drift');END $drift$;", 'helper'],
  ['helper-acl', 'GRANT EXECUTE ON FUNCTION floor_private.capture_fnb_order_source_v1() TO anon', 'helper'],
  ['helper-owner', 'ALTER FUNCTION floor_private.capture_fnb_order_source_v1() OWNER TO authenticated', 'helper'],
  ['helper-config', "ALTER FUNCTION floor_private.capture_fnb_order_source_v1() SET search_path='pg_catalog'", 'helper'],
  ['installer-role', 'SET LOCAL ROLE anon', 'role'],
];
function refusalCases(spec) {
  const tag = `$v07_migration_${spec.name}$`;
  assert.ok(!spec.source.includes(tag));
  const cases = mutations.map(([name, mutation, kind]) => {
    const expected = kind === 'catalog' ? spec.parentError : spec.helperError;
    const refusal = `(SQLSTATE='P0001' AND SQLERRM=${literal(expected)})`
      + (kind === 'role' ? " OR (SQLSTATE='42501' AND SQLERRM='permission denied for schema floor_private')" : '');
    return `BEGIN EXECUTE ${literal(mutation)};EXECUTE migration;RAISE EXCEPTION 'v07_guard_did_not_refuse';
EXCEPTION WHEN OTHERS THEN IF NOT(${refusal})THEN RAISE;END IF;END;
IF current_user<>'postgres'THEN RAISE EXCEPTION 'v07_installer_role_not_restored';END IF;
INSERT INTO v07_captured_guard_cases(name)VALUES(${literal(spec.name + ':' + name)});`;
  }).join('\n');
  return `DO $v07_cases_${spec.name}$DECLARE migration text:=${tag}${spec.source}${tag};BEGIN
${cases} END $v07_cases_${spec.name}$;\n${spec.source}`;
}
const catalog = "SELECT json_build_object('functions',(SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY oid)::text)FROM pg_proc p),'triggers',(SELECT md5(jsonb_agg(to_jsonb(t)ORDER BY oid)::text)FROM pg_trigger t))";
const beforeFacts = sql(facts), beforeCatalog = readOnly(catalog);
assert.equal(JSON.parse(beforeFacts).length, 374);
const query = `SET default_transaction_read_only=off;BEGIN;
SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='45s';
CREATE TEMP TABLE v07_captured_guard_cases(name text PRIMARY KEY)ON COMMIT DROP;
${prefix}\n${specs.map(refusalCases).join('\n')}\n${reads}
SELECT jsonb_build_object('guardCases',(SELECT jsonb_agg(name ORDER BY name)FROM v07_captured_guard_cases));
ROLLBACK;`;
const result = run(query);
writeFileSync(join(outputDirectory, 'stderr.txt'), result.stderr || '');
writeFileSync(join(outputDirectory, 'stdout.jsonl'), result.stdout || '');
// A failed psql session also rolls back when its connection closes.
assert.equal(sql(facts), beforeFacts, 'Protected recordsets changed');
assert.equal(readOnly(catalog), beforeCatalog, 'Function/trigger catalog changed');
assert.equal(result.status, 0,
  (result.stderr?.match(/(?:ERROR|FATAL):[^\r\n]+/) || ['Native composition failed'])[0]);
const records = result.stdout.split(/\r?\n/).flatMap(line => {
  try { return [JSON.parse(line)]; } catch { return []; }
});
const guards = records.find(row => row?.guardCases)?.guardCases;
assert.equal(guards?.length, 24);
const api = records.find(row => Array.isArray(row) && row.length === 7);
assert.ok(api, 'Seven current APIs expected');
const receipts = records.find(row => row?.receiptA && row?.receiptB);
for (const key of ['receiptA', 'receiptB']) assert.equal(receipts?.[key]?.status, 'found');
for (const key of ['quoteA', 'quoteB']) {
  assert.equal(receipts?.[key]?.status, 'paid');
  assert.equal(receipts[key].subtotal_vnd, 12000);
}
for (const key of ['printA', 'printB']) assert.equal(receipts?.[key]?.jobs?.length, 1);
const report = {status: 'CAPTURED_FNB_BANK_HOLD_TABLE_24_GUARD_REFUSALS_AND_OLD_RECEIPTS_PASS',
  cases: guards, protectedRecordsets: 374, sourceHashes: fixture.sourceHashes,
  allRolledBack: true, productionChanged: false,
  qualification: 'Owned native SQL and retained paid reads only; no persistent install, genuine Auth/HTTP/UI/paper or complete acceptance claim'};
writeFileSync(join(outputDirectory, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
