// Owned composed TEST fixture only. Every patch/financial probe rolls back.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

assert.equal(process.env.VINPOKER_NATIVE_CASHFLOW_FINANCE,'1');
for(const [k,v]of Object.entries({PGHOST:'127.0.0.1',PGPORT:'5589',PGUSER:'postgres',PGDATABASE:'vinpoker_cashflow_merge_20261209ae'}))assert.equal(process.env[k],v);
for(const k of['PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGOPTIONS'])assert(!process.env[k]);
const outIndex=process.argv.indexOf('--out');assert(outIndex>=0&&process.argv[outIndex+1]);
const output=resolve(process.argv[outIndex+1]);assert(!existsSync(output),'never overwrite evidence');
const psql=process.env.VINPOKER_NATIVE_PSQL||'psql';
const run=input=>spawnSync(psql,['-w','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{env:process.env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:8e6});
function query(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(query("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-cashflow-merge-20261209ae');
assert.equal(query('SHOW data_directory'),'/tmp/vinpoker-v04-auth-qe-20261208/data');
assert.equal(query("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const migration='supabase/pending-migrations/20270128000423_cashier_funding_finance_cash_breakdown_v1.sql';
const raw=readFileSync(migration,'utf8'),reverseRaw=readFileSync('supabase/maintenance/cashier_funding_finance_cash_breakdown_v1.rollback.sql','utf8');
assert(!raw.includes('\r')&&!reverseRaw.includes('\r'));
const core=s=>s.replace('BEGIN;SET LOCAL search_path=public,pg_temp;','SET LOCAL search_path=public,pg_temp;').replace(/COMMIT;\s*$/,'');
const body=core(raw),reverse=core(reverseRaw);
const bodyHash=()=>query("SELECT md5(prosrc)FROM pg_proc WHERE oid='public.cashier_shift_summary_v1(uuid)'::regprocedure");
const baselineBody=bodyHash();assert(['0386bf2254cba21e3fe247066a88bc92','f58b47b35626c783a0fce0e4f85ec28e'].includes(baselineBody));
const setup=baselineBody==='f58b47b35626c783a0fce0e4f85ec28e'?reverse:'';
const club='566ce33d-5ad2-4c8f-abea-2296a20cf4d2',shift='866448f5-5287-4db6-9c74-60f6968355a5',owner='a660b93f-bdd2-4a1b-aa90-2cd054ecdf17';
assert.equal(query(`SELECT sum(amount)FROM public.cashier_buyin_movements WHERE shift_id='${shift}'AND purpose='dealer_pt_wage'`),'180000');
const denied=query(`SELECT c.owner_id FROM public.clubs c JOIN auth.users u ON u.id=c.owner_id WHERE c.owner_id<>'${owner}'AND NOT public.is_club_cashier(c.owner_id,'${club}')AND NOT EXISTS(SELECT FROM public.club_accountants a WHERE a.club_id='${club}'AND a.user_id=c.owner_id)AND NOT EXISTS(SELECT FROM public.user_roles r WHERE r.user_id=c.owner_id AND r.role='super_admin')ORDER BY c.id LIMIT 1`);
assert.match(denied,/^[a-f0-9-]{36}$/);
const actor=id=>`DO $actor$BEGIN PERFORM set_config('request.jwt.claim.sub','${id}',true);END $actor$;SET LOCAL ROLE authenticated;`;
const read=`SELECT jsonb_build_object('shift',public.cashier_shift_summary_v1('${shift}'),'range',public.cashier_cashflow_range_v1('${club}','2026-12-01T00:00:00+07:00','2027-01-01T00:00:00+07:00'));`;
const parse=s=>JSON.parse(s.split(/\r?\n/).find(x=>x.startsWith('{')));
const probe=s=>parse(query('BEGIN;'+setup+body+s+'ROLLBACK;'));
const qi=s=>'"'+s.replaceAll('"','""')+'"',qs=s=>"'"+s.replaceAll("'","''")+"'";
const tables=JSON.parse(query("SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'table',c.relname)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN('public','private','floor_private')AND c.relkind IN('r','p')"));
const fingerprints=()=>query(tables.map(t=>`SELECT jsonb_build_object('table',${qs(t.schema+'.'+t.table)},'rows',count(*),'hash',md5(coalesce(jsonb_agg(to_jsonb(x)ORDER BY to_jsonb(x)::text)::text,'')))FROM ${qi(t.schema)}.${qi(t.table)}x;`).join('\n'));
const before=fingerprints(),catalog=()=>query("SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','private','floor_private')"),catalogBefore=catalog();
const cases=[];
function test(name,fn){try{fn();cases.push({name,status:'PASS'});}catch(e){cases.push({name,status:'FAIL',error:e.message});}}
function refused(name,prefix,error,sql=body){test(name,()=>{const r=run('BEGIN;'+setup+prefix+sql+'ROLLBACK;');assert.notEqual(r.status,0);assert.match(r.stderr,error);assert.equal(catalog(),catalogBefore);});}
test('nonzero original180k PT breakdown survives in shift and range; refund0 and real V04 funding retained',()=>{
 const data=probe(actor(owner)+read);assert.equal(data.shift.totals.dealer_pt_cash_out,180000);assert.equal(data.range.cash_flow.dealer_pt_cash_out,180000);
 for(const x of[data.shift.totals,data.range.cash_flow]){assert.equal(x.cash_out,0);assert.equal(x.prize_cash_out,0);assert.equal(x.club_expense_cash_out,0);}
 assert.equal(data.shift.v04_funding.received_cash_in_period,0);assert.equal(data.range.v04_funding.received_cash_in_period,0);
});
test('open expected cash remains820k from signed cash ledger',()=>assert.equal(probe(actor(owner)+read).shift.expected_cash,820000));
test('normal explicit cash-expense RPC adds10k once alongside original PT; all effects roll back',()=>{
 const request='42300000-0000-4000-8000-000000000001';
 const call=`public.record_cashier_club_expense_v1('${request}','${club}','${shift}','misc',10000,'2026-12-09T12:00:00Z','TEST cashflow423 rolled back')`;
 const data=probe(`UPDATE public.cashier_tour_settings SET expense_cash_source_enabled=true WHERE club_id='${club}';`+actor(owner)+`DO $expense$DECLARE result jsonb;BEGIN result:=${call};IF result->>'status'<>'ok'THEN RAISE EXCEPTION 'expense_source_refused';END IF;result:=${call};IF(result->>'idempotent')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'expense_replay_changed';END IF;END $expense$;SET CONSTRAINTS ALL IMMEDIATE;`+read);
 assert.equal(data.shift.totals.dealer_pt_cash_out,180000);assert.equal(data.shift.totals.club_expense_cash_out,10000);assert.equal(data.shift.expected_cash,810000);
 assert.equal(data.range.cash_flow.club_expense_cash_out,10000);assert.equal(data.range.cash_flow.cash_out,0);assert.equal(fingerprints(),before);
});
test('normal close RPC preserves the saved closed expected/count/variance snapshot',()=>{
 const data=probe(actor(owner)+`DO $closed$DECLARE result jsonb;BEGIN result:=public.cashier_close_shift_v1('${shift}',820000);IF result->>'ok'<>'true'THEN RAISE EXCEPTION 'close_source_refused';END IF;END $closed$;SET CONSTRAINTS ALL IMMEDIATE;`+read);
 assert(data.shift.closed_at);assert.equal(data.shift.expected_cash,820000);assert.equal(data.shift.counted_cash,820000);assert.equal(data.shift.variance_cash,0);
});
test('unrelated real owner remains denied without financial fields',()=>{const data=probe(actor(denied)+read);assert.equal(data.shift.ok,false);assert.equal(data.range.ok,false);assert.equal(data.shift.totals,undefined);assert.equal(data.range.cash_flow,undefined);});
test('invalid range remains invalid rather than zero cashflow',()=>{const data=probe(actor(owner)+`SELECT public.cashier_cashflow_range_v1('${club}','2026-12-02','2026-12-01');`);assert.equal(data.ok,false);assert.equal(data.error,'invalid_request');});
refused('ordinary caller cannot install the patch', 'SET LOCAL ROLE anon;', /owner_required/);
refused('anonymous cannot execute the reader', '', /42501|permission denied/, body+'SET LOCAL ROLE anon;SELECT public.cashier_shift_summary_v1(\''+shift+'\');');
refused('unexpected reader ACL refuses before patch', 'GRANT EXECUTE ON FUNCTION public.cashier_shift_summary_v1(uuid) TO anon;', /parent_catalog_drift/);
refused('unexpected reader volatility refuses before patch', 'ALTER FUNCTION public.cashier_shift_summary_v1(uuid) STABLE;', /parent_catalog_drift/);
refused('private funding RLS drift refuses before patch', 'ALTER TABLE private.v04_intents_v1 DISABLE ROW LEVEL SECURITY;', /schema_drift/);
refused('required ledger column drift refuses before patch', 'ALTER TABLE public.cashier_buyin_movements RENAME amount TO unexpected_test_amount;', /schema_drift/);
refused('changed funding helper metadata refuses before patch', 'ALTER FUNCTION private.v04_funding_summary_v1(uuid,timestamptz,timestamptz,uuid) VOLATILE;', /parent_catalog_drift/);
refused('duplicate patch refuses its postimage', body, /parent_catalog_drift/);
refused('postimage fault rolls the whole patch back', '', /postimage_catalog_drift/, body.replace('f58b47b35626c783a0fce0e4f85ec28e','00000000000000000000000000000000'));
test('guarded reverse restores exact parent readers without history edits',()=>{
 const got=parse(query('BEGIN;'+setup+body+reverse+"SELECT jsonb_build_object('shift',md5(prosrc))FROM pg_proc WHERE oid='public.cashier_shift_summary_v1(uuid)'::regprocedure;ROLLBACK;"));
 assert.equal(got.shift,'0386bf2254cba21e3fe247066a88bc92');assert.equal(catalog(),catalogBefore);
});
try{
 const children=[];const start=(input,name)=>{const child=spawn(psql,['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env:{...process.env,PGAPPNAME:name},windowsHide:true,stdio:['pipe','pipe','pipe']});let stdout='',stderr='';const task={child,get stdout(){return stdout;}};children.push(task);child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);task.done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve({code,stdout,stderr}));});child.stdin.end(input);return task;};
 try{
  const left=start('BEGIN;'+setup+body+"SELECT 'CASHFLOW423_HELD';SELECT pg_sleep(2);ROLLBACK;",'vinpoker-cashflow423-left');
  for(let i=0;i<100&&!left.stdout.includes('CASHFLOW423_HELD');i++)await new Promise(r=>setTimeout(r,20));assert(left.stdout.includes('CASHFLOW423_HELD'));
  const right=start('BEGIN;'+setup+body+actor(owner)+read+'ROLLBACK;','vinpoker-cashflow423-right');let waited=false;
  for(let i=0;i<20&&!waited;i++){waited=query("SELECT EXISTS(SELECT FROM pg_stat_activity a JOIN pg_locks l ON l.pid=a.pid WHERE a.application_name='vinpoker-cashflow423-right'AND l.locktype='advisory'AND NOT l.granted)")==='t';if(!waited)await new Promise(r=>setTimeout(r,20));}
  assert(waited);const[a,b]=await Promise.all([left.done,right.done]);assert.equal(a.code,0,a.stderr);assert.equal(b.code,0,b.stderr);assert.equal(parse(b.stdout).shift.totals.dealer_pt_cash_out,180000);
  cases.push({name:'concurrent patches serialize on the actual advisory lock',status:'PASS',actualWait:true});
 }finally{for(const task of children)if(task.child.exitCode===null&&task.child.signalCode===null)task.child.kill();await Promise.allSettled(children.map(x=>x.done));}
}catch(e){cases.push({name:'concurrent patches serialize on the actual advisory lock',status:'FAIL',error:e.message});}
assert.equal(fingerprints(),before);assert.equal(catalog(),catalogBefore);assert.equal(bodyHash(),baselineBody);
const result={production:false,migration,sourceSha256:createHash('sha256').update(raw).digest('hex'),cases,businessTables:tables.length,allBusinessRowsUnchanged:true,allCatalogAndSourceChangesRolledBack:true,fullMigrationPathQualified:false,positivePrizeAndNonzeroFundingSameClubStillOpen:true};
writeFileSync(output,JSON.stringify(result,null,2));console.log(JSON.stringify({cases,businessTables:tables.length,allBusinessRowsUnchanged:true}));if(cases.some(x=>x.status==='FAIL'))process.exitCode=1;
