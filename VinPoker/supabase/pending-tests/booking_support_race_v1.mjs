// Called from booking_support_v1.sql when run with -v support_race=1.
// Only use the disposable local PG17 fixture. Two independent psql processes
// wait for an observed blocking PID, never a guessed timing window.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.env.PGHOST, '127.0.0.1');
const guards = process.argv.includes('--guards');
const database = guards ? 'test_booking_support_image_v1' : 'test_booking_support_v1';
assert.equal(process.env.PGDATABASE, database);
const args = ['-XAtq', '-v', 'ON_ERROR_STOP=1'];
const query = sql => execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8', timeout: 5000 }).trim();
assert.equal(query("select current_database()||':'||host(inet_server_addr())"), database + ':127.0.0.1');
const actor = n => "SET ROLE authenticated; SELECT set_config('test.actor',u("+n+")::text,false); ";
const act = (rev, action, id) => "SELECT booking_support_act_v1(u(1),u(53),"+rev+",'"+action+"',u("+id+"));";
const guest = "INSERT INTO chat_messages(chat_id,sender_id,kind,content) VALUES(u(53),u(63),'text','guest');";
const tag = 'test-support-' + process.pid;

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

async function overlap(firstSql, secondSql, stale) {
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
    if (stale) {
      assert.notEqual(b.code, 0);
      assert.match(b.err, stale === 'denied' ? /42501/ : /booking_changed/);
    } else assert.equal(b.code, 0, b.err);
  } finally {
    first.child.stdin.end();
    second?.child.stdin.end();
  }
}

query("INSERT INTO booking_chats(id,club_id,tournament_id,player_id,status) VALUES(u(53),u(1),u(21),u(63),'open')");
await overlap(actor(41)+act(0,'claim',91), actor(42)+act(0,'claim',92), true);
const latest = () => query("SELECT revision||':'||state||':'||coalesce((assignee=u(41))::text,'none') FROM private.booking_event_v1 WHERE chat_id=u(53) ORDER BY revision DESC LIMIT 1");
assert.equal(latest(), '1:working:true');
await overlap(guest, actor(41)+act(1,'resolve',93), true);
assert.equal(latest(), '2:working:true');
await overlap(actor(41)+act(2,'resolve',94), guest, false);
assert.equal(latest(), '4:new:none');
const retry = actor(41) + act(4,'claim',95);
await overlap(retry, retry, false);
assert.equal(latest(), '5:working:true');
assert.equal(query("SELECT count(*) FROM private.booking_event_v1 WHERE chat_id=u(53)"), '5');
assert.equal(query("SELECT count(*) FROM chat_messages WHERE chat_id=u(53)"), '2');
console.log('PASS simultaneous claims, guest reply before/after resolution and simultaneous retry');

if (guards) {
  const claim = '\\set VERBOSITY verbose\n' + actor(41) + act(5,'resolve',96);
  await overlap('UPDATE booking_chats SET archived_at=now() WHERE id=u(53);', claim, 'denied');
  query('UPDATE booking_chats SET archived_at=NULL WHERE id=u(53);');
  await overlap('UPDATE tournaments SET deleted_at=now() WHERE id=u(21);', claim, 'denied');
  assert.equal(latest(), '5:working:true');
  console.log('PASS concurrent archive and soft delete prevent resolution after lock wait');
}
