// Local disposable PG17. Run from VinPoker root.
const {spawn,spawnSync,execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const psql=process.env.TEST_PSQL;
if(process.env.PGHOST!=='127.0.0.1'||!/^staffpt\d{6}$/.test(process.env.PGDATABASE)||process.env.PGPORT!=='58147')throw Error('local only');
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
 const guarded=process.argv.includes('--guards');
 const fixture=guarded?'pt_guards':'staff_fund';
 const setup=execFileSync(process.execPath,['supabase/pending-tests/'+fixture+'_fixture.cjs'],{encoding:'utf8'}).replaceAll('\r\n','\n');
 const parts=setup.split(guarded?'-- CASES':'SET ROLE authenticated;\nDO $$ DECLARE a jsonb; b jsonb;');
 assert.equal(parts.length,2);
 sql(parts[0]);
 const holder=session('statement-holder','SELECT pg_advisory_xact_lock(hashtext(\'staff_pt_wage:\'||u(80)::text));');
 let payer;
 try{
  await wait('statement-holder',"state='idle in transaction'");
  payer=session('payer',"SET ROLE authenticated;SET test.actor='00000000-0000-4000-8000-000000000031'; SELECT public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30000,30,false);");
  await wait('payer',"wait_event_type='Lock'");
  sql("SET ROLE authenticated;SET test.actor='00000000-0000-4000-8000-000000000011';SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',false);");
 }finally{holder.proc.stdin.end('COMMIT;\n');payer?.proc.stdin.end('COMMIT;\n')}
 assert.equal((await holder.done).code,0);
 const result=await payer.done;
 assert.notEqual(result.code,0);assert.match(result.errors,/42501/);
 assert.equal(sql("SELECT count(*) FROM public.staff_pt_wage_payments;"),'0');
 console.log('Revocation committed during staff wage lock wait. Payment denied 42501 and no receipt created.');
 sql("SET test.actor='00000000-0000-4000-8000-000000000011';SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',true);");
 const pay="SET ROLE authenticated;SET test.actor='00000000-0000-4000-8000-000000000031';SELECT public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30000,30,false);";
 const first=session('first-pt',pay);
 let second;
 try {
  await wait('first-pt',"state='idle in transaction'");
  second=session('second-pt',pay);
  await wait('second-pt',"wait_event_type='Lock'");
 } finally {first.proc.stdin.end('COMMIT;\n');second?.proc.stdin.end('COMMIT;\n')}
 assert.equal((await first.done).code,0);
 assert.equal((await second.done).code,0);
 assert.equal(sql("SELECT count(*) FROM public.staff_pt_wage_payments;  SELECT count(*) FROM private.pt_cash_source_v1;").split(/\s+/).join(','),'1,1');
 console.log('Two concurrent settlement calls, one receipt, one staff fund record.');
})().catch(e=>{console.error(e);process.exitCode=1});
