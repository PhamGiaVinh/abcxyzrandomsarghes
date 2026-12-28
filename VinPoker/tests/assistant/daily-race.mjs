import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

export async function dailyRace({ sql, env, port, password }) {
  const b = "92000000-0000-4000-8000-000000000002";
  const c = "92000000-0000-4000-8000-000000000003";
  const owner = "91000000-0000-4000-8000-000000000002";
  const day = sql(`SELECT business_day FROM public.assistant_owner_support_days;`).trim();
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
  sql(`
    INSERT INTO public.clubs(id,owner_id,name,region,status)
    VALUES('${c}','${owner}','AI TEST C','HCM','approved');
    INSERT INTO public.club_settings(club_id,timezone)
    SELECT '${c}',timezone FROM public.club_settings WHERE club_id='${b}'
    ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
    INSERT INTO public.assistant_daily_optins(club_id,owner_id)
    VALUES('${b}','${owner}'),('${c}','${owner}');`);
  const manual = spawn("psql", [
    "-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",port,"-U","postgres","-d","vp_ai_00",
  ], { windowsHide:true, timeout:45000, env:{...env,PGPASSWORD:password} });
  const done = once(manual,"close");
  try {
    const ready = once(manual.stdout,"data");
    manual.stdin.write(`BEGIN;
      SET LOCAL ROLE authenticated;
      SET LOCAL request.jwt.claim.sub='${owner}';
      SELECT public.assistant_owner_support('${b}','${day}') ->> 'day';
    `);
    const [chunk] = await Promise.race([ready, done.then(()=>{throw Error("manual read failed");})]);
    assert.equal(chunk.toString().trim(), day);
    const observed = sql(`
      SET statement_timeout='10s';
      SELECT public.assistant_run_daily();
      SELECT club_id,error_code FROM public.assistant_daily_failures;
      SELECT club_id FROM public.assistant_owner_support_days WHERE club_id IN ('${b}','${c}');
    `).trim().split(/\r?\n/);
    assert.deepEqual(observed, ["1", b+"|55P03", c]);
  } finally {
    manual.stdin.end("ROLLBACK;\n");
    assert.equal((await done)[0],0);
  }
  assert.equal(sql("SELECT public.assistant_run_daily();").trim(),"1");
  assert.equal(sql("SELECT public.assistant_run_daily();").trim(),"0");
  assert.equal(sql(`SELECT count(*),count(DISTINCT club_id) FROM public.assistant_owner_support_days
    WHERE business_day='${day}'`).trim(),"3|3");
  console.log("PASS parallel owner read, independent club completion, rollback recovery and unique day");
}
