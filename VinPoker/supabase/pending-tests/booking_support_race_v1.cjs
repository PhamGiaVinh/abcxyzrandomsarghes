const {spawn,spawnSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const psql=process.env.SUPPORT_PSQL;
if(process.env.PGHOST!=='127.0.0.1'||!/^support\d{6}$/.test(process.env.PGDATABASE)||process.env.PGPORT!=='58147')throw Error('local fixture only');
function sql(text){
 const proc=spawnSync(psql,['-X','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8',cwd:__dirname,windowsHide:true});
 if(proc.status!==0)throw Error(proc.stderr);return proc.stdout.trim();
}
function actor(n){
 const proc=spawn(psql,['-X','-At','-v','ON_ERROR_STOP=1'],{env:{...process.env,PGAPPNAME:'claim-'+n},windowsHide:true});
 let errors='';
 proc.stderr.on('data',chunk=>errors+=chunk);
 const done=new Promise(resolve=>proc.on('close',code=>resolve({code,errors})));
 proc.stdin.write("BEGIN; SET ROLE authenticated; SET test.actor='00000000-0000-4000-8000-0000000000"+n+"'; SELECT public.booking_support_act_v1(u(1),u(51),0,'claim',u("+n+"));\n");
 return {proc,done};
}
async function waitFor(q){
 for(let i=0;i<40;i++){
  if(sql(q)==='t')return;
  await new Promise(res=>setTimeout(res,50));
 }
 throw Error('lock state did not appear');
}
(async()=>{
 const setup=fs.readFileSync(path.join(__dirname,'booking_support_v1.sql'),'utf8').split("SELECT public.booking_support_act_v1")[0];
 sql(setup.replace('\\ir ','\\i '));
 const one=actor(41);let two;
 try{
  await waitFor("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND application_name='claim-41' AND state='idle in transaction')");
  two=actor(42);
  await waitFor("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND application_name='claim-42' AND wait_event_type='Lock')");
 }finally{one.proc.stdin.end('COMMIT;\n');two?.proc.stdin.end('COMMIT;\n')}
 assert.equal((await one.done).code,0);
 const rejected=await two.done;
 assert.notEqual(rejected.code,0);assert.match(rejected.errors,/booking_changed/);
 assert.equal(sql('SELECT count(*)=1 AND bool_and(assignee=u(41)) FROM private.booking_event_v1;'),'t');
 console.log('Two separate PostgreSQL connections: second claim blocked, stale claim rejected, single assignee.');
})().catch(error=>{console.error(error);process.exitCode=1});
