// Empty owned capture only. Actual native DDL and rollback-only actor contracts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
assert.equal(process.env.VINPOKER_CAPTURED_EXPENSE_NATIVE,'owned-canonical64i-only');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
assert.equal(sql('SELECT count(*)FROM auth.users'),'0');
const signature='public.record_club_expense(uuid,public.expense_category,bigint,timestamptz,text,text,text,uuid,uuid,text,uuid,text)';
const definition=()=>sql(`SELECT pg_get_functiondef('${signature}'::regprocedure)`),original=definition()+';';
const hash=()=>sql(`SELECT md5(pg_get_functiondef('${signature}'::regprocedure))`);
assert.equal(hash(),'8d7fe94cf3b58f1165e217f890128807');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n');
const legacy=read('supabase/pending-migrations/20270128000354_finance_expense_scope_idempotency.sql');
const candidate=read('supabase/pending-migrations/20261210233040_captured_expense_scope_v1.sql');
const hold=read('supabase/maintenance/captured_expense_scope_hold_v1.sql');
const inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
const fullHashSql=`SELECT md5(replace(pg_get_functiondef('${signature}'::regprocedure),chr(13),''));`;
const unchanged=()=>assert.equal(definition()+';',original);
const cases=[],pass=name=>cases.push(name);
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+':'+r.stderr);unchanged();pass(name);}
failure('original354 LF guard rejects without mutation',inside(legacy),'finance_expense_source_drift');
let r=run('BEGIN;\n'+inside(candidate)+'\n'+fullHashSql+'\nROLLBACK;');assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'ec2e7cab5361e1a62998b67039c6da76');unchanged();pass('LF successor executes exact original354 definition');
const copied=s=>s.slice(s.indexOf('CREATE OR REPLACE FUNCTION public.record_club_expense('),s.indexOf('$function$;',s.indexOf('CREATE OR REPLACE FUNCTION public.record_club_expense('))+'$function$;'.length);
assert.equal(copied(candidate),copied(legacy));pass('copied original354 definition is byte-identical');
assert.ok(!original.includes('$test_parent$'));
const crlf='DO $test_crlf$ BEGIN EXECUTE replace($test_parent$'+original+'$test_parent$,chr(10),chr(13)||chr(10));END $test_crlf$;';
r=run('BEGIN;\n'+crlf+'\n'+inside(legacy)+'\n'+fullHashSql+'\nROLLBACK;');assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'ec2e7cab5361e1a62998b67039c6da76');unchanged();pass('actual original354 on CRLF converges to same normalized result');
failure('CRLF parent remains on original354 path',crlf+'\n'+inside(candidate),'captured_expense_scope_parent_drift');
failure('repeat install refused atomically',inside(candidate)+'\n'+inside(candidate),'captured_expense_scope_parent_drift');
for(const [name,alter]of [
 ['wrong owner',`ALTER FUNCTION ${signature} OWNER TO authenticator;`],
 ['PUBLIC execute grant',`GRANT EXECUTE ON FUNCTION ${signature} TO PUBLIC;`],
 ['service grant option',`GRANT EXECUTE ON FUNCTION ${signature} TO service_role WITH GRANT OPTION;`],
 ['search path',`ALTER FUNCTION ${signature} SET search_path=pg_catalog;`],
 ['security invoker',`ALTER FUNCTION ${signature} SECURITY INVOKER;`],
 ['volatility',`ALTER FUNCTION ${signature} STABLE;`],
 ['non-owner installer','SET LOCAL ROLE service_role;']])failure(name+' drift rejected',alter+'\n'+inside(candidate),'captured_expense_scope_parent_drift');
const changed=original.replace('DECLARE','DECLARE /* changed source */');assert.notEqual(changed,original);failure('body drift rejected',changed+'\n'+inside(candidate),'captured_expense_scope_parent_drift');
failure('hold blocks even owner invocation',inside(candidate)+'\n'+inside(hold)+"\nSELECT public.record_club_expense(NULL,'misc',1,now());",'expense_recording_held');
failure('hold refuses unknown metadata',inside(candidate)+`\nALTER FUNCTION ${signature} SET search_path=pg_catalog;\n`+inside(hold),'captured_expense_scope_hold_drift');
failure('anon still denied EXECUTE',inside(candidate)+"\nSET LOCAL ROLE anon;SELECT public.record_club_expense(NULL,'misc',1,now());",'permission denied');
failure('authenticated caller without identity denied',inside(candidate)+"\nSET LOCAL request.jwt.claim.sub='';SET LOCAL request.jwt.claims='{}';SET LOCAL ROLE authenticated;SELECT public.record_club_expense(NULL,'misc',1,now());",'forbidden');
const factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`;
const beforeFacts=sql(factsSql);
const fixtures=`INSERT INTO auth.users(id)VALUES('ab354000-0000-4000-8000-000000000001'),('ab354000-0000-4000-8000-000000000002');
INSERT INTO public.profiles(user_id,display_name)VALUES('ab354000-0000-4000-8000-000000000001','Native expense owner1 TEST'),('ab354000-0000-4000-8000-000000000002','Native expense owner2 TEST')ON CONFLICT(user_id)DO NOTHING;
INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES('cb354000-0000-4000-8000-000000000001','ab354000-0000-4000-8000-000000000001','Native expense club1 TEST','TEST','approved'),('cb354000-0000-4000-8000-000000000002','ab354000-0000-4000-8000-000000000002','Native expense club2 TEST','TEST','approved');
SET LOCAL ROLE authenticated;
DO $actors$ DECLARE a jsonb;b jsonb;replayed jsonb;msg text;BEGIN
 PERFORM set_config('request.jwt.claim.sub','ab354000-0000-4000-8000-000000000002',true);
 b:=public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000002',p_category=>'misc',p_amount_vnd=>1000,p_incurred_at=>'2026-12-11T00:00:00Z',p_description=>'Native unpaid TEST',p_idempotency_key=>'native354:other');
 ASSERT b->>'status'='ok';
 PERFORM set_config('request.jwt.claim.sub','ab354000-0000-4000-8000-000000000001',true);
 a:=public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000001',p_category=>'misc',p_amount_vnd=>1000,p_incurred_at=>'2026-12-11T00:00:00Z',p_description=>'Native unpaid TEST',p_idempotency_key=>'native354:own');
 ASSERT a->>'status'='ok'AND(a->>'idempotent')::boolean=false;
 replayed:=public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000001',p_category=>'misc',p_amount_vnd=>1000,p_incurred_at=>'2026-12-11T00:00:00Z',p_description=>'Native unpaid TEST',p_idempotency_key=>'native354:own');
 ASSERT(replayed->>'idempotent')::boolean=true AND replayed->>'expense_id'=a->>'expense_id';
 BEGIN PERFORM public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000001',p_category=>'misc',p_amount_vnd=>1001,p_incurred_at=>'2026-12-11T00:00:00Z',p_description=>'Native unpaid TEST',p_idempotency_key=>'native354:own');RAISE EXCEPTION 'conflict was accepted';EXCEPTION WHEN invalid_parameter_value THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='expense_idempotency_conflict';END;
 BEGIN PERFORM public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000002',p_category=>'misc',p_amount_vnd=>1,p_incurred_at=>'2026-12-11T00:00:00Z');RAISE EXCEPTION 'foreign club was accepted';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='forbidden';END;
 BEGIN PERFORM public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000001',p_category=>'misc',p_amount_vnd=>1,p_incurred_at=>'2026-12-11T00:00:00Z',p_adjusts_id=>(b->>'expense_id')::uuid);RAISE EXCEPTION 'foreign adjustment was accepted';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='expense_reference_scope_invalid';END;
 BEGIN PERFORM public.record_club_expense(p_club_id=>'cb354000-0000-4000-8000-000000000001',p_category=>'misc',p_amount_vnd=>1,p_incurred_at=>'2026-12-11T00:00:00Z',p_adjusts_id=>'eb354000-0000-4000-8000-000000000009');RAISE EXCEPTION 'missing adjustment was accepted';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='expense_reference_scope_invalid';END;
END $actors$;
RESET ROLE;SELECT count(*)FROM public.club_expenses;`;
r=run('BEGIN;\n'+inside(candidate)+'\n'+fixtures+'\nROLLBACK;');assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'2');unchanged();pass('actual native authenticated owner unpaid write/replay/conflict and cross-club/reference denial');
assert.equal(sql(factsSql),beforeFacts);pass('all original non-system table facts unchanged');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_EXPENSE_SCOPE_GUARDS',cases:cases.length,passed:cases,normalizedResult:'ec2e7cab5361e1a62998b67039c6da76',originalTablesUnchanged:JSON.parse(beforeFacts).length,fixtureRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Native synthetic claims and rollback-only unpaid expenses; no genuine Auth/browser, paid cash or full64/420/421/V04 runtime qualification.'},null,2));
