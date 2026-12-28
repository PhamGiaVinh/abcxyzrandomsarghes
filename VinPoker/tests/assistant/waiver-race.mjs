import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export async function waiverRace({sql,env,password}) {
  sql("SET fixture.bot = 'contest';\n" + String.raw`\i tests/assistant/archived-floor.pg17.sql`);
  const open = name => {
    const child = spawn("psql",["-X","-qAt","-v","ON_ERROR_STOP=1"],{
      windowsHide:true,timeout:30000,env:{...env,PGPASSWORD:password,PGAPPNAME:name}
    });
    let output="";
    child.stdout.on("data",chunk=>{output+=chunk;});
    const done=once(child,"close").then(([code])=>({code,result:output.trim()}));
    return {child,done,read:()=>output.trim()};
  };
  const club=sql("SELECT id FROM public.clubs");
  const command = peer => {
    const quote=sql("SELECT id FROM public.assistant_registration_quotes WHERE request_id="+peer);
    return `BEGIN;
      SET LOCAL request.jwt.claims='{"role":"service_role"}';
      SET LOCAL ROLE service_role;
      SELECT coalesce(public.assistant_register_confirm('${club}',111,${peer},'${quote}')->>'total','declined');`;
  };
  for (const commit of [false,true]) {
    const first=open("waiver_first"), second=open("waiver_second");
    try {
      first.child.stdin.write(command(81)+"\n");
      for(let i=0;i<200 && !first.read();i++) await delay(25);
      assert.equal(first.read(),"105000");
      second.child.stdin.end(command(82)+"\n"+(commit?"COMMIT":"ROLLBACK")+";\n");
      let blocked=false;
      for(let i=0;i<30 && !blocked;i++) {
        blocked=sql(`SELECT EXISTS(SELECT FROM pg_stat_activity a JOIN pg_stat_activity b
          ON b.pid=ANY(pg_blocking_pids(a.pid)) WHERE a.application_name='waiver_second'
          AND b.application_name='waiver_first')`)==="t";
        if(!blocked) await delay(30);
      }
      assert.ok(blocked,"expected overlapping confirmations");
      first.child.stdin.end(commit?"COMMIT;\n":"ROLLBACK;\n");
      assert.equal((await first.done).code,0);
      assert.deepEqual(await second.done,{code:0,result:commit?"declined":"105000"});
    } finally {
      for(const {child} of [first,second]) if(!child.stdin.writableEnded) child.stdin.end("ROLLBACK;\n");
      await Promise.all([first.done,second.done]);
    }
    assert.equal(sql(`SELECT free_rake_used,(SELECT count(*) FROM public.tournament_registrations),
      (SELECT count(*) FROM public.assistant_registration_quotes WHERE registration_id IS NOT NULL),
      (SELECT count(*) FROM public.cashier_buyin_movements) FROM public.tournaments`),
      commit?"1|1|1|0":"0|0|0|0");
  }
  console.log("PASS overlapping waiver confirmations, rollback recovery and unique committed registration");
}
