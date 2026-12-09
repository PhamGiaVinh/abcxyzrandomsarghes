// Actual ready checker + existing migration, in an identified owned PG17 fixture.
// New attendance/history are declared test setup and always roll back. The
// existing notification trigger stays enabled; this DB has no net functions.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
assert.equal(process.env.VINPOKER_NATIVE_READY_REST,'1');
for(const [k,v]of Object.entries({PGHOST:'127.0.0.1',PGPORT:'5589',PGUSER:'postgres',PGDATABASE:'vinpoker_v09_forecast_20261209ab'}))assert.equal(process.env[k],v);
for(const k of ['PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGOPTIONS'])assert.ok(!process.env[k]);
const outIndex=process.argv.indexOf('--out'),beforeMode=process.argv.includes('--before');
assert.ok(outIndex>=0&&process.argv[outIndex+1]);const output=resolve(process.argv[outIndex+1]);assert.ok(!existsSync(output));
const psql=process.env.VINPOKER_NATIVE_PSQL||'psql';
function run(sql){return spawnSync(psql,['-X','-qAt','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4e6,env:process.env});}
function query(sql){const r=run(sql);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
const club='4b414320-ad34-47f2-9b5b-08fe6dd40dda',table='f0c921b2-0352-4af8-94e9-c6a0ff2492c6',session='d9158d4a-5b32-4601-845c-7c321261f836';
assert.equal(query("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-v09-forecast-app-20261209');
assert.equal(query("SELECT current_setting('server_version_num')::int/10000"),'17');
assert.equal(query("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
assert.equal(query("SELECT count(*)FROM pg_extension WHERE extname='pg_net'"),'0');
assert.equal(query("SELECT md5(prosrc)FROM pg_proc WHERE oid='public.notify_dealer_ready_v2()'::regprocedure"),'183653081193b3ce4ee55b4eb8df7281');
assert.equal(query("SELECT count(*)FROM pg_trigger WHERE tgrelid='public.dealer_attendance'::regclass AND tgfoid='public.notify_dealer_ready_v2()'::regprocedure AND tgenabled IN('O','A')"),'1');
const metadataSql="SELECT to_jsonb(p)-'prosrc'FROM pg_proc p WHERE oid='public.atomic_dealer_ready_check(uuid,uuid)'::regprocedure";
const originalMetadata=JSON.parse(query(metadataSql));
const originalHash=query("SELECT md5(prosrc)FROM pg_proc WHERE oid='public.atomic_dealer_ready_check(uuid,uuid)'::regprocedure");
assert.equal(originalHash,'f261c254bfc1bafd29760095f8402891');
assert.equal(query("SELECT to_regclass('floor_private.ready_rest_anchor_definition_backup_v1')IS NULL"),'t');
const triggerFingerprint=()=>query("SELECT md5(jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,'body',p.prosrc)ORDER BY t.tgname)::text)FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.dealer_attendance'::regclass AND NOT t.tgisinternal");
const protectedFingerprint=()=>query("SELECT md5(jsonb_build_object('dealers',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.dealers x),'attendance',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.dealer_attendance x),'assignments',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.dealer_assignments x),'breaks',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.dealer_breaks x))::text)");
const triggersBefore=triggerFingerprint(),protectedBefore=protectedFingerprint();
const migration=resolve('supabase/migrations/20261029082610_dealer_ready_continuous_rest_anchor_v1.sql'),source=readFileSync(migration,'utf8').replaceAll('\r','');
assert.equal((source.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((source.match(/^COMMIT;$/gm)||[]).length,1);
const body=beforeMode?'':source.replace(/^BEGIN;\n/m,'').replace(/^COMMIT;\s*$/m,'');
let warnings=0;const cases=[];
function test(name,fn){try{fn();cases.push({name,status:'PASS'});}catch(e){cases.push({name,status:'FAIL',error:e.message});}}
function probe(sql){const r=run(`BEGIN;DO $$BEGIN PERFORM set_config('request.jwt.claim.role','service_role',true);END$$;${body}\n${sql}\nROLLBACK;`);assert.equal(r.status,0,r.stderr);warnings+=(r.stderr.match(/WARNING/g)||[]).length;return JSON.parse(r.stdout.trim());}
function fixture(row){
 const dealer=randomUUID(),attendance=randomUUID(),shift=randomUUID();
 let sql=`INSERT INTO public.dealer_shifts(id,club_id,tour_name,start_time,end_time)VALUES('${shift}','${club}','TEST ready rest rollback','00:00:00','23:59:59');
 INSERT INTO public.dealers(id,club_id,full_name,tier,skills,status)VALUES('${dealer}','${club}','TEST ready rest rollback','C',ARRAY['NLH'],'active');
 INSERT INTO public.dealer_attendance(id,dealer_id,shift_id,shift_date,status,current_state,check_in_time,pool_entered_at)VALUES('${attendance}','${dealer}','${shift}',current_date,'checked_in','available',now()-interval '${row.checkIn||'120 minutes'}',now());`;
 for(const h of row.history||[]){const assignment=randomUUID();sql+=`
 INSERT INTO public.dealer_assignments(id,club_id,table_id,table_session_id,attendance_id,dealer_id,status,assigned_at,swing_due_at,released_at,duration_minutes)VALUES('${assignment}','${club}','${table}','${session}','${attendance}','${dealer}','completed',now()-interval '${h.release}'-interval '30 minutes',now()-interval '${h.release}',now()-interval '${h.release}',30);`;
 if(h.breakEnd)sql+=`INSERT INTO public.dealer_breaks(assignment_id,attendance_id,club_id,break_start,break_end,reason)VALUES('${assignment}','${attendance}','${club}',now()-interval '${h.release}',now()-interval '${h.breakEnd}','TEST actual rest rollback');`;}
 return sql+`SELECT public.atomic_dealer_ready_check('${club}','${attendance}')-'verification_token';`;
}
for(const row of [
 {name:'release17 includes its break instead of restarting at break-end2',expected:17,history:[{release:'17 minutes',breakEnd:'2 minutes'}]},
 {name:'latest release8 overrides an older break-end20',expected:8,history:[{release:'60 minutes',breakEnd:'20 minutes'},{release:'8 minutes'}]},
 {name:'new check-in4m59.6s never rounds up to5',expected:4,checkIn:'4 minutes 59.6 seconds'},
 {name:'14m59.6s released rest never rounds up to15',expected:14,history:[{release:'14 minutes 59.6 seconds'}]},
 {name:'exact15 released minutes stays15',expected:15,history:[{release:'15 minutes'}]},
 {name:'re-check-in2 limits credit from release20',expected:2,checkIn:'2 minutes',history:[{release:'20 minutes'}]},
 {name:'fresh check-in starts at0',expected:0,checkIn:'0 seconds'},
])test(row.name,()=>{const result=probe(fixture(row));assert.equal(result.verified,true);assert.equal(result.rest_min,row.expected);assert.equal(result.club_id,club);assert.ok(!Object.hasOwn(result,'verification_token'));});
const existing=query(`SELECT id FROM public.dealer_attendance WHERE dealer_id IN(SELECT id FROM public.dealers WHERE club_id='${club}')AND current_state='assigned'ORDER BY id LIMIT 1`);assert.match(existing,/^[a-f0-9-]{36}$/);
test('existing assigned attendance remains a state-changed rejection',()=>{assert.equal(probe(`SELECT public.atomic_dealer_ready_check('${club}','${existing}')-'verification_token';`).skipped,'state_changed');});
test('foreign club is rejected before availability',()=>{assert.equal(probe(`SELECT public.atomic_dealer_ready_check('bea06e99-81ca-40c5-9bee-8554a34f15d4','${existing}')-'verification_token';`).skipped,'club_mismatch');});
test('missing attendance is not verified',()=>{assert.equal(probe(`SELECT public.atomic_dealer_ready_check('${club}','00000000-0000-4000-8000-000000000000')-'verification_token';`).skipped,'dealer_not_found_or_locked');});
test('identity owner ACL and security metadata stay unchanged',()=>{assert.deepEqual(probe(metadataSql+';'),originalMetadata);});
if(!beforeMode){
 test('definition backup is private and preserves the preimage',()=>{const j=probe("SELECT jsonb_build_object('rows',(SELECT count(*)FROM floor_private.ready_rest_anchor_definition_backup_v1),'anon',has_table_privilege('anon','floor_private.ready_rest_anchor_definition_backup_v1','SELECT'),'authenticated',has_table_privilege('authenticated','floor_private.ready_rest_anchor_definition_backup_v1','SELECT'),'service',has_table_privilege('service_role','floor_private.ready_rest_anchor_definition_backup_v1','SELECT')); ");assert.deepEqual(j,{rows:1,anon:false,authenticated:false,service:false});});
 test('duplicate application refuses collision without altering history',()=>{const r=run(`BEGIN;${body}\n${body}\nROLLBACK;`);assert.notEqual(r.status,0);assert.match(r.stderr,/dealer_ready_rest_anchor_drift_or_collision/);});
}
let lockChild;
try{
 let stdout='',stderr='';
 lockChild=spawn(psql,['-X','-qAt','-v','ON_ERROR_STOP=1'],{env:{...process.env,PGAPPNAME:'vinpoker-ready-rest-row-lock'},windowsHide:true,stdio:['pipe','pipe','pipe']});
 lockChild.stdout.on('data',b=>{stdout+=b;});lockChild.stderr.on('data',b=>{stderr+=b;});
 const done=new Promise((resolve,reject)=>{lockChild.on('error',reject);lockChild.on('close',code=>resolve(code));});
 lockChild.stdin.end(`BEGIN;SELECT id FROM public.dealer_attendance WHERE id='${existing}'FOR UPDATE;SELECT 'READY_REST_ROW_LOCKED';SELECT pg_sleep(2);ROLLBACK;`);
 try{
  for(let i=0;i<100&&!stdout.includes('READY_REST_ROW_LOCKED');i++)await new Promise(r=>setTimeout(r,20));
  assert.ok(stdout.includes('READY_REST_ROW_LOCKED'));
  const result=probe(`SELECT public.atomic_dealer_ready_check('${club}','${existing}')-'verification_token';`);
  assert.equal(result.skipped,'dealer_not_found_or_locked');
  assert.equal(await done,0,stderr);
  cases.push({name:'concurrent attendance lock is skipped without verifying stale state',status:'PASS'});
 }finally{if(lockChild.exitCode===null&&lockChild.signalCode===null)lockChild.kill();await Promise.allSettled([done]);}
}catch(e){cases.push({name:'concurrent attendance lock is skipped without verifying stale state',status:'FAIL',error:e.message});}
assert.equal(protectedFingerprint(),protectedBefore);assert.equal(triggerFingerprint(),triggersBefore);
assert.equal(query("SELECT md5(prosrc)FROM pg_proc WHERE oid='public.atomic_dealer_ready_check(uuid,uuid)'::regprocedure"),originalHash);
assert.equal(query("SELECT to_regclass('floor_private.ready_rest_anchor_definition_backup_v1')IS NULL"),'t');
const report={production:false,beforeMode,migration,sourceSha256LF:createHash('sha256').update(source).digest('hex'),cases,warnings,netFunctions:0,notificationTriggerEnabledUnchanged:true,allRolledBack:true,protectedBefore,protectedAfter:protectedFingerprint(),readySwapOrPayrollQualified:false};
writeFileSync(output,JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(cases.some(x=>x.status==='FAIL'))process.exitCode=1;
