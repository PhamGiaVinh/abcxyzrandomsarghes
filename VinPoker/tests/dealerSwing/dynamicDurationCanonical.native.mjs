// Guarded owned-PostgreSQL fixture: migration probes always roll back.
// This is not a production apply or a complete rotation/payroll proof.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

assert.equal(process.env.VINPOKER_NATIVE_DYNAMIC_CANONICAL,'1');
for(const [key,value]of Object.entries({PGHOST:'127.0.0.1',PGPORT:'5589',PGUSER:'postgres',PGDATABASE:'vinpoker_v09_forecast_20261209ab'}))assert.equal(process.env[key],value);
for(const key of ['PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGOPTIONS'])assert.ok(!process.env[key]);
const beforeMode=process.argv.includes('--before'),outIndex=process.argv.indexOf('--out');
assert.ok(outIndex>=0&&process.argv[outIndex+1]);
const output=resolve(process.argv[outIndex+1]);assert.ok(!existsSync(output),'do not overwrite evidence');
const psql=process.env.VINPOKER_NATIVE_PSQL||'psql';
function run(sql){return spawnSync(psql,['-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:sql,env:process.env,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4e6});}
function query(sql){const r=run(sql);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
function json(sql){return JSON.parse(query(sql));}
assert.equal(query("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-v09-forecast-app-20261209');
assert.equal(query("SELECT current_setting('server_version_num')::int/10000"),'17');
assert.equal(query("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const club='4b414320-ad34-47f2-9b5b-08fe6dd40dda',legacyClub='bea06e99-81ca-40c5-9bee-8554a34f15d4';
const emptyClub=query(`SELECT c.id FROM public.clubs c WHERE c.id NOT IN ('${club}','${legacyClub}')
 AND NOT EXISTS(SELECT 1 FROM public.swing_config s WHERE s.club_id=c.id)
 AND NOT EXISTS(SELECT 1 FROM public.dealer_assignments a WHERE a.club_id=c.id)
 AND NOT EXISTS(SELECT 1 FROM floor_private.club_operational_inventory(c.id)i WHERE i.table_session_id IS NOT NULL OR i.availability_status='repair_required')
 ORDER BY c.id LIMIT 1`);
assert.match(emptyClub,/^[a-f0-9-]{36}$/);
assert.equal(query(`SELECT count(*)FROM public.swing_config WHERE club_id='${legacyClub}'`),'0');
assert.equal(query(`SELECT count(*)FROM public.dealer_assignments WHERE club_id='${legacyClub}'`),'0');
assert.equal(query(`SELECT count(*)FROM floor_private.club_operational_inventory('${club}')WHERE availability_status='in_use'`),'1');
assert.equal(query(`SELECT count(*)FROM public.game_tables WHERE club_id='${club}'AND status='active'`),'0');
assert.equal(query(`SELECT count(*)FROM floor_private.club_operational_inventory('${legacyClub}')WHERE availability_status='in_use'`),'0');
assert.equal(query(`SELECT count(*)FROM public.game_tables WHERE club_id='${legacyClub}'AND status='active'`),'1');
assert.equal(query("SELECT count(*)FROM pg_trigger WHERE tgrelid='public.swing_config'::regclass AND NOT tgisinternal AND (tgtype::int&4)<>0"),'0','temporary config INSERT must not invoke an insert trigger');
const migration=resolve('supabase/pending-migrations/20270128000374_dealer_dynamic_canonical_inventory_v1.sql');
const raw=readFileSync(migration,'utf8');
const rollbackRaw=readFileSync(resolve('supabase/pending-migrations/ROLLBACK_20270128000374_dealer_dynamic_canonical_inventory_v1.sql'),'utf8');
assert.equal(raw.includes('\r'),false,'forward source must retain its hash-pinned LF bytes');
assert.equal(rollbackRaw.includes('\r'),false,'rollback source must retain its hash-pinned LF bytes');
let body='';
assert.equal((rollbackRaw.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((rollbackRaw.match(/^COMMIT;$/gm)||[]).length,1);
const rollbackBody=rollbackRaw.replace(/^BEGIN;\n/m,'').replace(/^COMMIT;\s*$/m,'');
if(!beforeMode){
 assert.equal((raw.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((raw.match(/^COMMIT;$/gm)||[]).length,1);
 body=raw.replace(/^BEGIN;\n/m,'').replace(/^COMMIT;\s*$/m,'');
 assert.equal(body.includes('\nCOMMIT;'),false);
}
const protectedFingerprint=()=>query("SELECT md5(jsonb_build_object('config',(SELECT jsonb_agg(to_jsonb(x)ORDER BY club_id,table_type)FROM public.swing_config x),'assignments',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.dealer_assignments x),'schedules',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.dealer_shift_assignments x),'orders',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.fnb_orders x),'source',(SELECT jsonb_agg(to_jsonb(x)ORDER BY order_id)FROM floor_private.fnb_order_source_snapshot_v1 x))::text)");
const procMeta="SELECT to_jsonb(p)-'prosrc' FROM pg_proc p WHERE p.oid='public.calculate_dynamic_swing_duration(uuid,text)'::regprocedure";
const before=protectedFingerprint(),originalMetadata=json(procMeta),baselineBody=query("SELECT md5(replace(prosrc,chr(13),''))FROM pg_proc WHERE oid='public.calculate_dynamic_swing_duration(uuid,text)'::regprocedure");
const originalBody='ba978280c85a8fb0b48db3ee91a5cb5a';
assert.ok([originalBody,'407ecdd8a86fc88122e527fa0ffc5b24'].includes(baselineBody),'unknown fixture function body');
// On an already-installed owned fixture, use the guarded reverse patch only
// inside each probe transaction. Its final ROLLBACK preserves the installed
// body and existing migration receipt; never reset or rewrite history to rerun.
const setupBody=baselineBody===originalBody?'':rollbackBody;
const cases=[];
function test(name,fn){try{fn();cases.push({name,status:'PASS'});}catch(e){cases.push({name,status:'FAIL',error:e.message});}}
function probe(sql){return json(`BEGIN;DO $$BEGIN PERFORM set_config('request.jwt.claim.role','service_role',true);END$$;${setupBody}\n${body}\n${sql}\nROLLBACK;`);}
function config(auto,duration=30,targetClub=legacyClub){return `INSERT INTO public.swing_config(club_id,table_type,swing_duration_minutes,auto_adjust_duration,base_duration_minutes,min_duration_minutes,max_duration_minutes,target_ratio)VALUES('${targetClub}','tournament',${duration},${auto},45,20,60,1.20);`;}
test('canonical open session with inactive legacy metadata counts as real demand',()=>{
 assert.equal(probe(`SELECT to_jsonb(public.calculate_dynamic_swing_duration('${club}','tournament'));`),60);
});
test('legacy active metadata with an unverified session is unavailable, not zero demand',()=>{
 const r=run(`BEGIN;${setupBody}\n${body}\n${config(true)}SELECT public.calculate_dynamic_swing_duration('${legacyClub}','tournament');ROLLBACK;`);
 assert.notEqual(r.status,0);assert.match(r.stderr,/dealer_dynamic_inventory_unverified/);
});
test('a different club with no open sessions retains the empty-demand base duration',()=>{
 assert.equal(probe(config(true,30,emptyClub)+`SELECT to_jsonb(public.calculate_dynamic_swing_duration('${emptyClub}','tournament'));`),45);
});
test('fixed configured duration remains unchanged and tenant-scoped',()=>{
 assert.equal(probe(config(false,31)+`SELECT to_jsonb(public.calculate_dynamic_swing_duration('${legacyClub}','tournament'));`),31);
});
test('missing configuration retains the existing default',()=>{
 assert.equal(probe("SELECT to_jsonb(public.calculate_dynamic_swing_duration('00000000-0000-4000-8000-000000000000','tournament'));"),45);
});
test('function identity, owner, ACL, volatility, defaults and security metadata are retained',()=>{
 assert.deepEqual(probe(procMeta+';'),originalMetadata);
});
if(!beforeMode){
 test('replay refuses a changed source instead of patching twice',()=>{
  const r=run(`BEGIN;${setupBody}\n${body}\n${body}\nROLLBACK;`);assert.notEqual(r.status,0);assert.match(r.stderr,/dealer_dynamic_inventory_precondition_drift/);
 });
 test('unexpected function metadata is rejected without changing data',()=>{
  const r=run(`BEGIN;${setupBody}\nALTER FUNCTION public.calculate_dynamic_swing_duration(uuid,text) VOLATILE;${body}\nROLLBACK;`);assert.notEqual(r.status,0);assert.match(r.stderr,/dealer_dynamic_inventory_precondition_drift/);
 });
 test('unexpected inventory dependency is rejected',()=>{
  const r=run(`BEGIN;${setupBody}\nALTER FUNCTION floor_private.club_operational_inventory(uuid) VOLATILE;${body}\nROLLBACK;`);assert.notEqual(r.status,0);assert.match(r.stderr,/dealer_dynamic_inventory_dependency_drift/);
 });
 test('guarded reverse patch restores the exact body and security metadata',()=>{
  assert.deepEqual(probe(rollbackBody+`SELECT jsonb_build_object('metadata',to_jsonb(p)-'prosrc','hash',md5(replace(prosrc,chr(13),'')))FROM pg_proc p WHERE oid='public.calculate_dynamic_swing_duration(uuid,text)'::regprocedure;`),{metadata:originalMetadata,hash:originalBody});
 });
 test('rollback refuses both an original body and a duplicate reverse patch',()=>{
  for(const prefix of ['',body+'\n'+rollbackBody]){
   const r=run(`BEGIN;${setupBody}\n${prefix}\n${rollbackBody}\nROLLBACK;`);assert.notEqual(r.status,0);assert.match(r.stderr,/dealer_dynamic_inventory_rollback_precondition_drift/);
  }
 });
 try{
  const children=[];
  const start=(sql,app)=>{
   const child=spawn(psql,['-X','-qAt','-v','ON_ERROR_STOP=1'],{env:{...process.env,PGAPPNAME:app},windowsHide:true,stdio:['pipe','pipe','pipe']});
   let stdout='',stderr='';const task={child,get stdout(){return stdout;}};children.push(task);
   child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
   task.done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));});child.stdin.end(sql);return task;
  };
  try{
   const left=start(`BEGIN;${setupBody}\n${body}\nSELECT 'DYNAMIC374_LOCKED';SELECT pg_sleep(2);ROLLBACK;`,'vinpoker-dynamic374-left');
   for(let i=0;i<100&&!left.stdout.includes('DYNAMIC374_LOCKED');i++)await new Promise(r=>setTimeout(r,20));
   assert.ok(left.stdout.includes('DYNAMIC374_LOCKED'),'first migration holds its transaction lock');
   const right=start(`BEGIN;${setupBody}\n${body}\nSELECT to_jsonb(public.calculate_dynamic_swing_duration('${club}','tournament'));ROLLBACK;`,'vinpoker-dynamic374-right');
   let observedWait=false;
   for(let i=0;i<10&&!observedWait;i++){
    observedWait=query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity a JOIN pg_locks l ON l.pid=a.pid WHERE a.application_name='vinpoker-dynamic374-right'AND l.locktype='advisory'AND NOT l.granted)")==='t';
    if(!observedWait)await new Promise(r=>setTimeout(r,20));
   }
   assert.equal(observedWait,true,'second migration must wait on the actual advisory lock');
   const [a,b]=await Promise.all([left.done,right.done]);assert.equal(a.code,0,a.stderr);assert.equal(b.code,0,b.stderr);assert.equal(JSON.parse(b.stdout.trim()),60);
   cases.push({name:'concurrent rolled-back migrations serialize on the actual advisory lock',status:'PASS',observedAdvisoryWait:true});
  }finally{for(const task of children)if(task.child.exitCode===null&&task.child.signalCode===null)task.child.kill();await Promise.allSettled(children.map(t=>t.done));}
 }catch(e){cases.push({name:'concurrent rolled-back migrations serialize on the actual advisory lock',status:'FAIL',error:e.message});}
}
assert.equal(protectedFingerprint(),before);assert.deepEqual(json(procMeta),originalMetadata);
assert.equal(query("SELECT md5(replace(prosrc,chr(13),''))FROM pg_proc WHERE oid='public.calculate_dynamic_swing_duration(uuid,text)'::regprocedure"),baselineBody);
const report={production:false,beforeMode,migration,sourceSha256:createHash('sha256').update(raw).digest('hex'),baselineBody,transactionalReversePreimage:!!setupBody,cases,protectedBefore:before,protectedAfter:protectedFingerprint(),allProbesRolledBack:true,versionedApplyQualified:false,fullRotationQualified:false};
writeFileSync(output,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
if(cases.some(x=>x.status==='FAIL'))process.exitCode=1;
