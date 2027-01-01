// Called from dealer_duty_time_v1.sql when run with -v dispatch_race=1.
// Only use the disposable local PG17 fixture. Two independent psql processes
// wait for an observed blocking PID, never a guessed timing window.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.env.PGHOST, '127.0.0.1');
assert.equal(process.env.PGDATABASE, 'test_dealer_duty_time_v1');
const args = ['-XAtq', '-v', 'ON_ERROR_STOP=1'];
const query = sql => execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8', timeout: 5000 }).trim();
assert.equal(query("select current_database()||':'||host(inet_server_addr())"), 'test_dealer_duty_time_v1:127.0.0.1');
const tag = 'test-dispatch-' + process.pid;

function client(name) {
  const child = spawn('psql', args, {
    env: { ...process.env, PGAPPNAME: tag + name }, windowsHide: true, timeout: 20000,
  });
  let err = '';
  child.stdout.resume();
  child.stderr.on('data', chunk => { err += chunk; });
  const result = new Promise(resolve => child.once('close', code => resolve({ code, err })));
  return { child, result };
}

async function observe(condition) {
  for (let i = 0; i < 60; i++) {
    if (query("SELECT count(*) FROM pg_stat_activity a WHERE datname=current_database() AND application_name='"
      + tag + "first' AND " + condition) === '1') return;
    await delay(60);
  }
  throw new Error('Expected lock state not observed');
}

async function overlap(firstSql, secondSql) {
  const first = client('first');
  let second;
  try {
    first.child.stdin.write('BEGIN;\n' + firstSql + '\n');
    await observe("a.state='idle in transaction'");
    second = client('second');
    second.child.stdin.end(secondSql + '\n');
    await observe("EXISTS (SELECT FROM pg_stat_activity b WHERE b.application_name='" + tag
      + "second' AND a.pid=ANY(pg_blocking_pids(b.pid)))");
    first.child.stdin.end('COMMIT;\n');
    const [a, b] = await Promise.all([first.result, second.result]);
    assert.equal(a.code, 0, a.err);
    assert.equal(b.code, 0, b.err);
  } finally {
    first.child.stdin.end();
    second?.child.stdin.end();
  }
}

const actor = "SET ROLE authenticated; SET test.actor='00000000-0000-4000-8000-000000000002'; ";
const seen = actor + `SELECT dealer_dispatch_seen_v1(test_id(3),test_id(1),test_id(6),test_id(4),test_id(7),
 (row->>'dispatch_at')::timestamptz, (row->>'incoming')::boolean)
 FROM jsonb_array_elements(dealer_get_table_arrivals_v1(test_id(1))) AS r(row);`;
const unchanged = () => query("SELECT to_jsonb(a),to_jsonb(d),(SELECT count(*) FROM floor_private.dealer_table_arrival_ack_v1) FROM dealer_assignments a CROSS JOIN dealer_attendance d");
const before = unchanged();
assert.equal(query(actor + "SELECT jsonb_array_length(dealer_get_table_arrivals_v1(test_id(1)))"), "1");
await overlap(seen, seen);
assert.equal(query('SELECT count(*) FROM private.dealer_dispatch_reads_v1'), '1');
assert.equal(query(seen), query('SELECT seen_at FROM private.dealer_dispatch_reads_v1'));
assert.equal(unchanged(), before);
console.log('PASS concurrent devices, retry and unchanged assignment, attendance and acknowledgement');
