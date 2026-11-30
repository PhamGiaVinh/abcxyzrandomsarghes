// Full native TEST schema only. Never connects to linked/hosted Supabase.
// PGHOST=127.0.0.1 PGPORT=5549 PGUSER=postgres
// PGDATABASE=vinpoker_wage374_<suffix> PSQL_BIN=<local psql>
// node tests/ops/wageMinuteAllocation.local.cjs native [rounding|one-dong|fractional]
// node tests/ops/wageMinuteAllocation.local.cjs concurrent
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const env={...process.env,PGCONNECT_TIMEOUT:'5'};
for(const k of ['PGPASSWORD','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
assert.equal(env.PGHOST,'127.0.0.1');assert.equal(env.PGPORT,'5549');assert.equal(env.PGUSER,'postgres');
assert.match(env.PGDATABASE??'',/^vinpoker_wage374_[a-z0-9_]+$/);
const exe=env.PSQL_BIN||'psql',args=['-XwqAt','-v','ON_ERROR_STOP=1'];
const sql=s=>cp.execFileSync(exe,args,{env,input:s,encoding:'utf8',maxBuffer:4000000}).trim();
assert.match(sql('SHOW data_directory;'),/^\/tmp\/vinpoker-realtime373-/);
const root=__dirname,source=fs.readFileSync(path.join(root,'payrollStorageAuthority.native.sql'),'utf8');
const base=('INSERT INTO auth.users'+source.split('INSERT INTO auth.users')[1].split('SET LOCAL ROLE authenticated;')[0]).replaceAll('17330000','37410000').replaceAll('r02-payroll-','k04-wage374-');
let extra=fs.readFileSync(path.join(root,'payrollPtDirectAuthority.native.sql'),'utf8').split('-- FIXTURE')[1].split('SET LOCAL ROLE service_role;')[0].replaceAll('17430000','37410000').replaceAll('70000','300000');
extra+="UPDATE public.dealer_attendance SET check_in_time=now()-interval '120 minutes',check_out_time=now()-interval '20 minutes' WHERE id='37410000-0000-4000-8000-000000000061';";
const native=fs.readFileSync(path.join(root,'wageMinuteAllocation.native.sql'),'utf8')
 .replace('-- BASE_FIXTURE: existing payroll authority seed, with a private test prefix.',()=>base)
 .replace('-- PT_FIXTURE: existing dealer PT fixture adapted to one100-minute/500k source.',()=>extra);
function connection(name){
 const child=cp.spawn(exe,args,{env:{...env,PGAPPNAME:name},stdio:['pipe','pipe','pipe']});const s={child,out:'',error:'',code:undefined};
 child.stdout.on('data',b=>s.out+=b);child.stderr.on('data',b=>s.error+=b);
 s.done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>{s.code=code;resolve(code);});});return s;
}
const delay=()=>new Promise(r=>setTimeout(r,25));
async function waitFor(first,predicate,label){const deadline=Date.now()+10000;while(!predicate()){
 assert.equal(first.code,undefined,first.error);assert.ok(Date.now()<deadline,label);await delay();}}
async function race(kind){
 const prefix=crypto.randomBytes(4).toString('hex'),id=n=>`${prefix}-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const club=id(11),owner=id(1),accountant=id(4),request=crypto.randomUUID(),secondRequest=kind==='same'?request:crypto.randomUUID();
 assert.equal(sql(`SELECT count(*)FROM auth.users WHERE id::text LIKE '${prefix}-%';`),'0');
 const seed=native.split('DO $seam$')[0].replaceAll('37410000',prefix).replaceAll('k04-wage374-',`k04-race-${prefix}-`);
 sql(seed+`INSERT INTO floor_private.wage_allocation_policy_v1(club_id,capture_enabled)VALUES('${club}',true);COMMIT;`);
 const from=new Date(Date.now()-3600000).toISOString(),to=new Date(Date.now()+3600000).toISOString();
 const financial=()=>sql(`SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY id)::text)FROM public.dealer_pt_wage_payments p WHERE club_id='${club}';`);
 const before=financial(),name=`wage374_${prefix}_${kind}`,a=connection(name+'_1'),b=connection(name+'_2');
 const actor=kind==='revoke'?accountant:owner;
 const invoke=(who,key)=>`SET LOCAL ROLE authenticated;SELECT set_config('request.jwt.claim.sub','${who}',true);SELECT set_config('request.jwt.claims','${JSON.stringify({sub:who,role:'authenticated'})}',true);SELECT 'RESULT:'||public.finance_capture_wage_allocation_v1('${club}','${from}','${to}',0,'${key}')::text;`;
 try{
  if(kind==='source-drift')a.child.stdin.write(`BEGIN;LOCK TABLE public.dealer_assignment_version_audit IN ACCESS EXCLUSIVE MODE;SELECT 'FIRST_CAPTURED';\n`);
  else if(kind==='same'||kind==='different')a.child.stdin.write(`BEGIN;${invoke(owner,request)}SELECT 'FIRST_CAPTURED';\n`);
  else a.child.stdin.write(`BEGIN;SELECT pg_advisory_xact_lock(hashtextextended('wage374-request:${actor}:${secondRequest}',0));SELECT 'FIRST_CAPTURED';\n`);
  await waitFor(a,()=>a.out.includes('FIRST_CAPTURED'),'first transaction did not reach barrier');
  b.child.stdin.end(`BEGIN;SET LOCAL statement_timeout='15s';${invoke(actor,secondRequest)}COMMIT;\n`);
  await waitFor(b,()=>sql(`SELECT count(*)FROM pg_stat_activity WHERE application_name='${name}_2' AND wait_event_type='Lock';`)==='1','second capture did not really wait');
  if(kind==='revoke')sql(`DELETE FROM public.club_accountants WHERE club_id='${club}' AND user_id='${accountant}';`);
  if(kind==='hold')sql(`UPDATE floor_private.wage_allocation_policy_v1 SET capture_enabled=false WHERE club_id='${club}';`);
  if(kind==='source-drift')a.child.stdin.write(`UPDATE public.dealer_assignments SET swing_in_progress=NOT coalesce(swing_in_progress,false),table_id='${id(202)}',table_session_id='${id(302)}' WHERE id='${id(401)}';\n`);
  a.child.stdin.end('COMMIT;\n');assert.equal(await a.done,0,a.error);const code=await b.done;
  if(kind==='same'){
   assert.equal(code,0,b.error);const receipt=s=>JSON.parse(s.out.split(/\r?\n/).find(x=>x.startsWith('RESULT:')).slice(7));
   assert.deepEqual(receipt(a),receipt(b));assert.equal(receipt(a).totals.source_cost_vnd,500000);
  }else if(kind==='source-drift'){
   assert.equal(code,0,b.error);const captured=JSON.parse(b.out.split(/\r?\n/).find(x=>x.startsWith('RESULT:')).slice(7));
   assert.equal(captured.totals.allocated_vnd,400000,'capture must retain its original statement snapshot');
   const historical=JSON.parse(sql(`BEGIN;SET LOCAL ROLE authenticated;SELECT set_config('request.jwt.claim.sub','${owner}',true);SELECT set_config('request.jwt.claims','${JSON.stringify({sub:owner,role:'authenticated'})}',true);SELECT public.finance_get_wage_allocation_v1('${club}','${from}','${to}',1);COMMIT;`).split(/\r?\n/).at(-1));
   assert.equal(historical.totals.allocated_vnd,400000);assert.equal(historical.source_current,false);
  }else{assert.equal(code,3,b.error);assert.match(b.error,kind==='different'?/WAGE_ALLOCATION_STALE_REVISION/:/WAGE_ALLOCATION_FORBIDDEN_OR_HELD/);}
  const count=sql(`SELECT count(*)FROM floor_private.wage_allocation_snapshots_v1 WHERE club_id='${club}';`);
  assert.equal(count,['same','different','source-drift'].includes(kind)?'1':'0');assert.equal(financial(),before);
  return{kind,prefix,actualLockWait:true,committedSnapshots:Number(count),financialFingerprintUnchanged:true,secondExit:code};
 }finally{
  for(const s of [a,b])if(!s.child.stdin.writableEnded)s.child.stdin.end('ROLLBACK;\n');
  await Promise.allSettled([a.done,b.done]);
 }
}
(async()=>{
 if((process.argv[2]??'native')==='native'){
  let input=native;const variant=process.argv[3];
  if(variant==='rounding')input=input.replace(/\b300000\b/g,'300001').replace(/\b500000\b/g,'500001').replace(/\b400000\b/g,'400001');
  else if(variant==='one-dong'){
   // Keep the legal300k/hour rate. Twelve milliseconds earns exactly1 VND;
   // this exercises currency rounding without weakening rate constraints.
   input=input.replace(/\b500000\b/g,'1').replace(/\b400000\b/g,'1').replace(/\b100000\b/g,'0')
    .replace("amount_vnd')::bigint=300000", "amount_vnd')::bigint=1")
    .replace("minutes_paid')::integer=100", "minutes_paid')::integer=0")
    .replaceAll("'120 minutes'","'0.0144 seconds'").replaceAll("'60 minutes'","'0.0072 seconds'")
    .replaceAll("'40 minutes'","'0.0048 seconds'").replaceAll("'20 minutes'","'0.0024 seconds'")
    .replaceAll("now()-interval '10 minutes'",'now()');
  }
  else if(variant==='fractional'){
   input=input.replace("check_out_time=now()-interval '20 minutes' WHERE id=", "check_out_time=now()-interval '19.5 minutes' WHERE id=")
    .replace(/\b500000\b/g,'502500').replaceAll("unallocated_vnd')::bigint=100000", "unallocated_vnd')::bigint=102500")
    .replaceAll("unallocated_vnd')::bigint=400000", "unallocated_vnd')::bigint=402500");
  }else assert.equal(variant,undefined,'Unknown native variant');
  console.log(JSON.stringify({variant:variant??'500k',receipt:JSON.parse(sql(input).split(/\r?\n/).at(-1))}));
 }
 else if(process.argv[2]==='concurrent'){const results=[];for(const kind of ['same','different','revoke','hold','source-drift'])results.push(await race(kind));console.log(JSON.stringify({result:'PASS',production:false,database:env.PGDATABASE,cases:results},null,2));}
 else throw Error('Use native or concurrent');
})().catch(e=>{if(e.stdout)console.error(String(e.stdout).split(/\r?\n/).slice(-8).join('\n'));console.error(e.message);process.exitCode=1;});
