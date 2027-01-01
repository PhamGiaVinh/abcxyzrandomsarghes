import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

export async function wageRace({sql,env,port,password}) {
  assert.equal(sql("SELECT current_database()").trim(),"vinpoker_ops_ai_archive");
  const scope=sql(`SELECT format('%L,%L,%s,%L',club_id,business_day,revision,tournament_id),expense_id
    FROM public.assistant_wage_reviews WHERE version=2`).trim().split("|");
  const [args,id]=scope;
  assert.match(args,/^'[a-f0-9-]{36}','[0-9-]{10}',1,'[a-f0-9-]{36}'$/);
  assert.match(id,/^[a-f0-9-]{36}$/);
  const actor="SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';";
  const basis=sql(actor+"SELECT public.assistant_wage_review("+args+")->>'basis'").trim();
  assert.match(basis,/^[0-9a-f]{64}$/);
  const rpc=choice=>`public.assistant_wage_review(${args},'${id}',${choice},2,'${basis}')`;
  const writer=spawn("psql",["-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",port,
    "-U","postgres","-d","vinpoker_ops_ai_archive"],{windowsHide:true,timeout:30000,env:{...env,PGPASSWORD:password}});
  const done=once(writer,"close");
  try {
    const ready=once(writer.stdout,"data");
    writer.stdin.write(`BEGIN; ${actor} SELECT ${rpc(true)}#>>'{decisions,0,version}';\n`);
    const [result]=await Promise.race([ready,done.then(()=>{throw Error("decision writer failed");})]);
    assert.equal(result.toString().trim(),"3");
    sql(`${actor} SET lock_timeout='500ms';
      DO $$ BEGIN
        PERFORM ${rpc(false)};
        RAISE EXCEPTION 'second writer did not wait';
      EXCEPTION WHEN lock_not_available THEN NULL; END $$;`);
    writer.stdin.end("COMMIT;\n");
    assert.equal((await done)[0],0);
    sql(`${actor} DO $$ BEGIN
      PERFORM ${rpc(false)}; RAISE EXCEPTION 'competing choice accepted';
      EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END $$;`);
    assert.equal(sql(actor+"SELECT "+rpc(true)+"#>>'{decisions,0,version}'").trim(),"3");
    console.log("PASS concurrent Owner choices serialize, conflicting retry refused and original retry retained");
  } finally {
    if(!writer.stdin.writableEnded)writer.stdin.end("ROLLBACK;\n");
    await done;
  }
}
