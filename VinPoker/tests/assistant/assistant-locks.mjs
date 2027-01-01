import assert from "node:assert/strict";
// Hold exclusive locks on assistant data in a separate connection. A normal
// operational transaction must complete before the locks are released.
export async function withAssistantLocks({ sql, port, env, password }, required, run) {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const archived = env.PGDATABASE === "vinpoker_ops_ai_archive" && env.PGUSER === "postgres";
  const locker = spawn("psql", ["-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1",
    "-p",port,"-U",archived?"postgres":"vp_fixture","-d",archived?"vinpoker_ops_ai_archive":"vp_ai_00"], {
    windowsHide:true, timeout:30000, env:{...env,PGPASSWORD:password},
  });
  const done = once(locker, "close");
  try {
    const ready = once(locker.stdout,"data");
    const tables = sql(`SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace
      AND relkind IN ('r','p') AND relname ~ '^assistant_' ORDER BY relname;`).trim().split(/\r?\n/);
    for (const name of tables) assert.match(name,/^assistant_[a-z0-9_]+$/);
    for (const key of required)
      assert.ok(tables.includes("assistant_"+key));
    locker.stdin.write(`BEGIN;
      LOCK TABLE ${tables.map(name=>"public."+name).join(",")} IN ACCESS EXCLUSIVE MODE;
      SELECT pg_backend_pid();\n`);
    const [chunk] = await Promise.race([ready,done.then(()=>{throw Error("failed to hold assistant tables");})]);
    const pid = Number(chunk.toString().trim());
    assert.ok(Number.isSafeInteger(pid) && pid>0);
    const check = () => assert.equal(sql(`SELECT count(*) FROM pg_locks
      WHERE pid=${pid} AND granted AND mode='AccessExclusiveLock'
      AND relation IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace
        AND relkind IN ('r','p') AND relname ~ '^assistant_');`).trim(),String(tables.length));
    check();
    await run(check,tables.length);
    check();
  } finally {
    locker.stdin.end("ROLLBACK;\n");
    assert.equal((await done)[0],0);
  }
}
