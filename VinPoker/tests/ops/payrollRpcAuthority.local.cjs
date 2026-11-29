// Native full-schema local runner. No Supabase/prod connection or schema emulation.
// PGHOST=127.0.0.1 PGPORT=5548 PGUSER=postgres
// PGDATABASE=vinpoker_payroll_authority_<suffix> PSQL_BIN=<local psql.exe>
// node tests/ops/payrollRpcAuthority.local.cjs [native|concurrent|pt-read|pt-direct|pt-direct-concurrent|pt-context]
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const env={...process.env,PGCONNECT_TIMEOUT:'5'};
for(const k of ['PGPASSWORD','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
assert.equal(env.PGHOST,'127.0.0.1');assert.equal(env.PGPORT,'5548');assert.equal(env.PGUSER,'postgres');
assert.match(env.PGDATABASE||'',/^vinpoker_payroll_authority_[a-z0-9_]+$/);
const psql=env.PSQL_BIN||'psql',args=['-XwqAt','-v','ON_ERROR_STOP=1'];
const sql=q=>cp.execFileSync(psql,args,{env,input:q,encoding:'utf8',maxBuffer:4000000}).trim();
assert.equal(sql('SELECT current_database()'),env.PGDATABASE);assert.match(sql('SHOW data_directory'),/^\/tmp\/vinpoker-/);
const source=fs.readFileSync(path.join(__dirname,'payrollStorageAuthority.native.sql'),'utf8');
const seed='INSERT INTO auth.users'+source.split('INSERT INTO auth.users')[1].split('SET LOCAL ROLE authenticated;')[0];
const claims=id=>`SELECT set_config('request.jwt.claim.sub','${id}',true);SELECT set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',true);`;
const delay=()=>new Promise(r=>setTimeout(r,25));
function connection(){const child=cp.spawn(psql,args,{env,stdio:['pipe','pipe','pipe']});const r={child,out:'',error:'',code:undefined};child.stdout.on('data',b=>r.out+=b);child.stderr.on('data',b=>r.error+=b);r.done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>{r.code=code;resolve(code);});});return r;}
async function marker(r,text){const end=Date.now()+10000;while(!r.out.includes(text)){assert.equal(r.code,undefined,r.error);assert.ok(Date.now()<end,'missing barrier '+text);await delay();}}
async function revokedWhileWaiting(kind){
 const prefix=crypto.randomBytes(4).toString('hex'),id=n=>`${prefix}-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const club=id(11),period=id(33),request=id(71),year=2088,month=1;
 assert.equal(sql(`SELECT count(*) FROM auth.users WHERE id::text LIKE '${prefix}-%'`),'0');
 let fixture=seed.replaceAll('17330000',prefix).replaceAll('r02-payroll-',`e05-${prefix}-`);
 fixture+=`INSERT INTO public.club_cashiers(club_id,user_id,granted_by)VALUES('${club}','${id(8)}','${id(1)}');`;
 if(kind==='prepare')fixture+=`UPDATE public.payroll_periods SET status='locked' WHERE id='${period}';`;
 if(kind==='mark')fixture+=`UPDATE public.payroll_periods SET status='payment_prepared' WHERE id='${period}';INSERT INTO public.payment_records(period_id,club_id,status,total_net_vnd,dealer_count,prepared_by)VALUES('${period}','${club}','prepared',5000000,1,'${id(8)}');`;
 if(kind==='reconcile')fixture+=`UPDATE public.payroll_periods SET status='paid' WHERE id='${period}';INSERT INTO public.payment_records(period_id,club_id,status,total_net_vnd,dealer_count,prepared_by,paid_by,paid_at,payment_ref)VALUES('${period}','${club}','paid',5000000,1,'${id(8)}','${id(8)}',now(),'E05 ${prefix}');`;
 sql(`BEGIN;${fixture}COMMIT;`);
 let actor=['save','cancel','replay'].includes(kind)?id(4):['prepare','mark'].includes(kind)?id(8):id(1);
 let roster='[]';
 if(kind==='save')roster=sql(`BEGIN;SET LOCAL ROLE authenticated;${claims(actor)}SELECT coalesce(jsonb_agg(value ORDER BY key),'[]') FROM jsonb_each(public.calculate_club_payroll('${club}','2088-01-01','2088-01-31')->'dealers');ROLLBACK;`).split('\n').filter(l=>l.startsWith('[')).at(-1);
 if(kind==='replay')sql(`BEGIN;SET LOCAL ROLE authenticated;${claims(actor)}SELECT public.cancel_unresolved_payroll_save_v2('${request}','${club}',2088,1);COMMIT;`);
 const queries={transition:`SELECT public.transition_payroll_status_secure('${period}','submitted','approved',NULL)`,prepare:`SELECT public.prepare_payroll_payment_secure('${period}','bank_transfer',NULL)`,mark:`SELECT public.mark_payroll_paid_secure('${period}','TEST ${prefix}',now(),NULL)`,reconcile:`SELECT public.reconcile_payroll_payment_secure('${period}','TEST',NULL)`,save:`SELECT public.save_payroll_period_v2('${club}',2088,1,'2088-01-01','2088-01-31',$roster$${roster}$roster$::jsonb,'${request}')`,cancel:`SELECT public.cancel_unresolved_payroll_save_v2('${request}','${club}',2088,1)`,replay:`SELECT public.cancel_unresolved_payroll_save_v2('${request}','${club}',2088,1)`};
 const lock=kind==='save'?`SELECT pg_advisory_xact_lock(hashtextextended('payroll-save:${club}:${year}:${month}',0));`:['cancel','replay'].includes(kind)?`SELECT pg_advisory_xact_lock(hashtextextended('payroll-save-receipt:${actor}:${request}',0));`:`SELECT id FROM public.payroll_periods WHERE id='${period}' FOR UPDATE;`;
 const blocker=connection();let caller;
 const before=sql(`SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'')) FROM (SELECT to_jsonb(p) AS row FROM public.payroll_periods p WHERE club_id='${club}' UNION ALL SELECT to_jsonb(p) FROM public.dealer_payroll p WHERE club_id='${club}' UNION ALL SELECT to_jsonb(p) FROM public.payment_records p WHERE club_id='${club}' UNION ALL SELECT to_jsonb(p) FROM floor_private.payroll_save_receipts_v2 p WHERE club_id='${club}')t;`);
 try{
  blocker.child.stdin.write(`BEGIN;${lock}SELECT 'LOCK_HELD';\n`);await marker(blocker,'LOCK_HELD');
  caller=connection();caller.child.stdin.end(`BEGIN;SET LOCAL statement_timeout='15s';SET LOCAL ROLE authenticated;${claims(actor)}${queries[kind]};COMMIT;`);
  const end=Date.now()+10000;
  while(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%${request}%'`)!=='1'&&['save','cancel','replay'].includes(kind)){
   assert.equal(caller.code,undefined,caller.error);assert.ok(Date.now()<end,'missing advisory wait');await delay();
  }
  if(!['save','cancel','replay'].includes(kind))while(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%${period}%'`)!=='1'){
   assert.equal(caller.code,undefined,caller.error);assert.ok(Date.now()<end,'missing row wait');await delay();
  }
  const revoke=['save','cancel','replay'].includes(kind)?`DELETE FROM public.club_accountants WHERE club_id='${club}' AND user_id='${actor}';`:['prepare','mark'].includes(kind)?`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${actor}';`:`UPDATE public.clubs SET owner_id='${id(8)}' WHERE id='${club}';`;
  sql(revoke);blocker.child.stdin.end('COMMIT;\n');assert.equal(await blocker.done,0,blocker.error);
  assert.equal(await caller.done,3,'revoked call unexpectedly committed');assert.match(caller.error,/not authorized|payroll_approval_forbidden/);
  const after=sql(`SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'')) FROM (SELECT to_jsonb(p) AS row FROM public.payroll_periods p WHERE club_id='${club}' UNION ALL SELECT to_jsonb(p) FROM public.dealer_payroll p WHERE club_id='${club}' UNION ALL SELECT to_jsonb(p) FROM public.payment_records p WHERE club_id='${club}' UNION ALL SELECT to_jsonb(p) FROM floor_private.payroll_save_receipts_v2 p WHERE club_id='${club}')t;`);
  assert.equal(after,before,'revoked request changed financial or receipt data');return {kind,prefix,actualLockWait:true,revokedBeforeRelease:true,denied:true,financialFingerprintUnchanged:before};
 }finally{if(!blocker.child.stdin.writableEnded)blocker.child.stdin.end('ROLLBACK;\n');if(caller&&!caller.child.stdin.writableEnded)caller.child.stdin.end('ROLLBACK;\n');await Promise.allSettled([blocker.done,...(caller?[caller.done]:[])]);}
}
async function duplicatePrepare(){
 const prefix=crypto.randomBytes(4).toString('hex'),id=n=>`${prefix}-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const fixture=seed.replaceAll('17330000',prefix).replaceAll('r02-payroll-',`e05-double-${prefix}-`);
 sql(`BEGIN;${fixture}DELETE FROM public.payment_records WHERE id='${id(51)}';UPDATE public.payroll_periods SET status='locked' WHERE id='${id(31)}';INSERT INTO public.club_cashiers(club_id,user_id,granted_by)VALUES('${id(11)}','${id(8)}','${id(1)}');COMMIT;`);
 const first=connection();let second;
 try{
  first.child.stdin.write(`BEGIN;SET LOCAL ROLE authenticated;${claims(id(1))}SELECT public.prepare_payroll_payment_secure('${id(31)}','bank_transfer',NULL);SELECT 'FIRST_PREPARED';\n`);
  await marker(first,'FIRST_PREPARED');second=connection();
  second.child.stdin.end(`BEGIN;SET LOCAL statement_timeout='15s';SET LOCAL ROLE authenticated;${claims(id(8))}SELECT public.prepare_payroll_payment_secure('${id(31)}','bank_transfer',NULL);COMMIT;`);
  const end=Date.now()+10000;
  while(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%${id(31)}%'`)!=='1'){
   assert.equal(second.code,undefined,second.error);assert.ok(Date.now()<end,'second prepare did not wait');await delay();
  }
  first.child.stdin.end('COMMIT;\n');assert.equal(await first.done,0,first.error);assert.equal(await second.done,3);assert.match(second.error,/Expected status locked, but current status is payment_prepared/);
  assert.equal(sql(`SELECT count(*)||':'||sum(total_net_vnd) FROM public.payment_records WHERE period_id='${id(31)}'`),'1:5000000');
  return {kind:'duplicatePrepare',prefix,actualLockWait:true,onePaymentRecord:true,totalVnd:5000000};
 }finally{if(!first.child.stdin.writableEnded)first.child.stdin.end('ROLLBACK;\n');if(second&&!second.child.stdin.writableEnded)second.child.stdin.end('ROLLBACK;\n');await Promise.allSettled([first.done,...(second?[second.done]:[])]);}
}
async function directPtConcurrent(kind){
 const prefix=crypto.randomBytes(4).toString('hex'),id=n=>`${prefix}-0000-4000-8000-${String(n).padStart(12,'0')}`;
 assert.equal(sql(`SELECT count(*) FROM auth.users WHERE id::text LIKE '${prefix}-%'`),'0');
 const extra=fs.readFileSync(path.join(__dirname,'payrollPtDirectAuthority.native.sql'),'utf8').split('-- FIXTURE')[1].split('SET LOCAL ROLE service_role;')[0];
 const fixture=(seed.replaceAll('17330000',prefix)+extra.replaceAll('17430000',prefix)).replaceAll('r02-payroll-',`e05-pt-race-${prefix}-`);
 sql(`BEGIN;${fixture}INSERT INTO public.club_cashiers(club_id,user_id,granted_by)VALUES('${id(11)}','${id(6)}','${id(1)}'),('${id(11)}','${id(8)}','${id(1)}');INSERT INTO public.user_roles(user_id,role)VALUES('${id(1)}','club_admin');COMMIT;`);
 const history=()=>sql(`SELECT md5(jsonb_agg(row ORDER BY row::text)::text) FROM(SELECT to_jsonb(p)row FROM public.dealer_payroll p WHERE club_id='${id(11)}' UNION ALL SELECT to_jsonb(p)FROM public.payment_records p WHERE club_id='${id(11)}')s;`);
 const before=history(),first=connection();let second,released=false;
 const invoke=(actor,key)=>`SET LOCAL ROLE authenticated;${claims(actor)}SELECT public.pay_part_time_balance('${id(23)}','LOCAL_TEST','NO_REAL_TRANSFER','${key}','native concurrency');`;
 try{
  if(kind==='double'){
   first.child.stdin.write(`BEGIN;${invoke(id(6),'first-'+prefix)}SELECT 'PT_FIRST_PAID';\n`);await marker(first,'PT_FIRST_PAID');
   second=connection();second.child.stdin.end(`BEGIN;SET LOCAL statement_timeout='15s';${invoke(id(8),'second-'+prefix)}COMMIT;`);
  }else{
   const lock=kind.endsWith('policy')?`dealer_pt_wage_policy:${id(11)}`:`pt_wage:${id(23)}`;
   first.child.stdin.write(`BEGIN;SELECT pg_advisory_xact_lock(hashtext('${lock}'));SELECT 'PT_MUTEX_HELD';\n`);await marker(first,'PT_MUTEX_HELD');
   second=connection();second.child.stdin.end(`BEGIN;SET LOCAL statement_timeout='15s';${invoke(kind.startsWith('owner')?id(1):id(6),'revoke-'+prefix)}COMMIT;`);
  }
  const end=Date.now()+10000;
  while(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%${id(23)}%'`)!=='1'){
   assert.equal(second.code,undefined,second.error);assert.ok(Date.now()<end,'PT caller did not enter observed lock wait');await delay();
  }
  if(kind!=='double'){
   if(kind.startsWith('owner'))sql(`UPDATE public.clubs SET owner_id='${id(8)}' WHERE id='${id(11)}' AND owner_id='${id(1)}';`);
   else sql(`DELETE FROM public.club_cashiers WHERE club_id='${id(11)}' AND user_id='${id(6)}';`);
  }
  first.child.stdin.end(kind==='double'?'COMMIT;\n':'ROLLBACK;\n');released=true;assert.equal(await first.done,0,first.error);assert.equal(await second.done,3,second.error);
  assert.match(second.error,kind==='double'?/Balance is zero/:/forbidden/);
  const paid=sql(`SELECT count(*)||':'||coalesce(sum(amount_vnd),0) FROM public.dealer_pt_wage_payments WHERE dealer_id='${id(23)}';`);
  const balance=sql(`SELECT public._pt_wage_balance('${id(23)}')->>'balance_vnd';`);
  assert.equal(paid,kind==='double'?'1:700000':'0:0');assert.equal(balance,kind==='double'?'0':'700000');assert.equal(history(),before);
  return {kind,prefix,actualLockWait:true,paid,balance,historyUnchanged:true};
 }finally{
  if(!released&&second)sql(`SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%${id(23)}%' AND query LIKE '%SELECT public.pay_part_time_balance%';`);
  if(!first.child.stdin.writableEnded)first.child.stdin.end('ROLLBACK;\n');if(second&&!second.child.stdin.writableEnded)second.child.stdin.end('ROLLBACK;\n');await Promise.allSettled([first.done,...(second?[second.done]:[])]);
 }
}
(async()=>{
 const mode=process.argv[2]||'native';
 if(mode==='native'){const native=fs.readFileSync(path.join(__dirname,'payrollRpcAuthority.native.sql'),'utf8').replace('-- FIXTURE',seed.replaceAll('17330000','17410000'));console.log(sql(native).split('\n').at(-1));}
 else if(mode==='pt-direct-concurrent'){
  const cases=[];for(const kind of ['double','owner-policy','owner-dealer','cashier-policy','cashier-dealer'])cases.push(await directPtConcurrent(kind));
  console.log(JSON.stringify({production:false,result:'PASS',cases}));
 }
 else if(mode==='pt-read'||mode==='pt-direct'||mode==='pt-context'){
  const prefix=crypto.randomBytes(4).toString('hex');
  assert.equal(sql(`SELECT count(*) FROM auth.users WHERE id::text LIKE '${prefix}-%'`),'0');
  const fixture=seed.replaceAll('17330000',prefix).replaceAll('r02-payroll-',`e05-pt-${prefix}-`);
  const file=mode==='pt-read'?'payrollPtReadAuthority.native.sql':mode==='pt-direct'?'payrollPtDirectAuthority.native.sql':'payrollPtStatementContext.native.sql';
  let native=fs.readFileSync(path.join(__dirname,file),'utf8')
   .replaceAll(mode==='pt-read'?'17420000':mode==='pt-direct'?'17430000':'17440000',prefix).replaceAll('r02-payroll-',`e05-pt-${prefix}-`).replace('-- FIXTURE',fixture);
  if(mode==='pt-context')native=native.replace('-- PT_FIXTURE',fs.readFileSync(path.join(__dirname,'payrollPtDirectAuthority.native.sql'),'utf8').split('-- FIXTURE')[1].split('SET LOCAL ROLE service_role;')[0].replaceAll('17430000',prefix));
  console.log(sql(native).split('\n').at(-1));
 }
 else {assert.equal(mode,'concurrent');const cases=[];for(const kind of ['transition','prepare','mark','reconcile','save','cancel','replay'])cases.push(await revokedWhileWaiting(kind));cases.push(await duplicatePrepare());const result={production:false,database:env.PGDATABASE,result:'PASS',cases};if(env.PAYROLL_AUTHORITY_REPORT)fs.writeFileSync(env.PAYROLL_AUTHORITY_REPORT,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));}
})().catch(e=>{console.error(String(e.stderr||e.message));process.exitCode=1;});
