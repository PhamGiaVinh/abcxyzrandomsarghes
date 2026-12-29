// Local disposable PG17. Run from VinPoker root.
const {spawn,spawnSync,execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const psql=process.env.TEST_PSQL;
if(process.env.PGHOST!=='127.0.0.1'||!/^payroll\d{6}$/.test(process.env.PGDATABASE)||process.env.PGPORT!=='58147')throw Error('local only');
const args=['-X','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
function sql(input){
 const p=spawnSync(psql,args,{input,encoding:'utf8',windowsHide:true});
 if(p.status!==0)throw Error(p.stderr);return p.stdout.trim();
}
function session(name,command){
 const proc=spawn(psql,args,{env:{...process.env,PGAPPNAME:name},windowsHide:true});
 let errors='';
 proc.stderr.on('data',chunk=>errors+=chunk);
 const done=new Promise(resolve=>proc.on('close',code=>resolve({code,errors})));
 proc.stdin.write("BEGIN; SET LOCAL statement_timeout='30s'; "+command+"\n");
 return {proc,done};
}
async function wait(name,condition){
 for(let i=0;i<40;i++){
  if(sql("SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database() AND application_name='"+name+"' AND "+condition+")")==='t')return;
  await new Promise(res=>setTimeout(res,50));
 }
 throw Error('lock state not reached');
}
(async()=>{
 const setup=execFileSync(process.execPath,['supabase/pending-tests/payroll_actions_fixture.cjs'],{encoding:'utf8'});
 sql(setup.split("SELECT public.set_payroll_delegate_v1(u(1),u(22),u(32),'pay',false)")[0]);
 const holder=session('period-holder','SELECT id FROM public.payroll_periods WHERE id=u(41) FOR UPDATE;');
 let payer;
 try{
  await wait('period-holder',"state='idle in transaction'");
  payer=session('payer',"SET ROLE authenticated;SET test.actor='00000000-0000-4000-8000-000000000032'; SELECT public.mark_payroll_paid_secure(u(41),'TEST');");
  await wait('payer',"wait_event_type='Lock'");
  sql("SET ROLE authenticated;SET test.actor='00000000-0000-4000-8000-000000000011';SELECT public.set_payroll_delegate_v1(u(1),u(22),u(32),'pay',false);");
 }finally{holder.proc.stdin.end('COMMIT;\n');payer?.proc.stdin.end('COMMIT;\n')}
 assert.equal((await holder.done).code,0);
 const result=await payer.done;
 assert.notEqual(result.code,0);assert.match(result.errors,/42501/);
 assert.equal(sql("SELECT status FROM public.payroll_periods WHERE id=u(41);"),'payment_prepared');
 console.log('Revocation committed during period lock wait. Payment denied 42501 and prepared state preserved.');
})().catch(e=>{console.error(e);process.exitCode=1});
