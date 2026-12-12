// Owned native LF-capture regression; no production access or fixture payments.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
assert.equal(process.env.VINPOKER_CAPTURED_BANK_RETRY_NATIVE,'owned-canonical64h-only');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGHOSTADDR','PGPASSWORD','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
const signature='public.cashier_retry_paid_seating_v1(boolean,integer)';
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64h-20261211/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64h-20261211');
assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
assert.equal(sql("SELECT count(*)FROM auth.users"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n');
const candidate=read('supabase/pending-migrations/20261210230949_captured_manual_bank_retry_v1.sql');
const legacy=read('supabase/migrations/20270128000227_cashier_manual_bank_waiting_retry_v1.sql');
const hold=read('supabase/maintenance/captured_manual_bank_retry_hold_v1.sql');
const inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
const definition=()=>sql(`SELECT pg_get_functiondef('${signature}'::regprocedure)`);
const hash=()=>sql(`SELECT md5(replace(pg_get_functiondef('${signature}'::regprocedure),chr(13),''))`);
const initialHash=hash();
assert.ok(['25ae96f3423e89b39e563b710648f6a3','cf481e985d741538e462d3113a7c1ff3'].includes(initialHash));
if(initialHash==='cf481e985d741538e462d3113a7c1ff3')assert.equal(process.env.VINPOKER_CAPTURED_BANK_RETRY_NATIVE_RESUME,'confirmed-installed-after-test-syntax-fix');
const parent=spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env:{...env,PGPORT:'5589',PGDATABASE:'vinpoker_ci_v04_baseline_20261210ak'},input:"BEGIN READ ONLY;SELECT jsonb_build_object('marker',(SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'data',current_setting('data_directory'),'clubs',(SELECT count(*)FROM public.clubs),'users',(SELECT count(*)FROM auth.users),'hash',md5(pg_get_functiondef('public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure)),'definition',pg_get_functiondef('public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure));ROLLBACK;",encoding:'utf8',windowsHide:true,timeout:15000});
assert.equal(parent.status,0,parent.stderr);const source=JSON.parse(parent.stdout.trim());assert.equal(source.marker,'vinpoker-owned-ci-v04-baseline-20261210ak');assert.equal(source.data,'/tmp/vinpoker-v04-auth-qe-20261208/data');assert.equal(source.clubs,0);assert.equal(source.users,0);assert.equal(source.hash,'25ae96f3423e89b39e563b710648f6a3');
const original=source.definition.trim()+';';
assert.ok(!original.includes('$test_parent$'));
const crlfDefinition='DO $test_crlf$ BEGIN EXECUTE replace($test_parent$'+original+'$test_parent$,chr(10),chr(13)||chr(10));END $test_crlf$;';
const factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,
 (xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`;
const beforeFacts=sql(factsSql),cases=[];
function pass(name){cases.push(name);}
let r=run('BEGIN;\n'+original+'\n'+inside(legacy)+'\nROLLBACK;');assert.equal(r.status,3);assert.ok(r.stderr.includes('manual_bank227_definition_drift'));pass('original227 LF guard fails atomically');
if(initialHash==='25ae96f3423e89b39e563b710648f6a3')sql(candidate);
else{r=run('BEGIN;\n'+original+'\n'+inside(candidate)+`\nSELECT md5(replace(pg_get_functiondef('${signature}'::regprocedure),chr(13),''));\nROLLBACK;`);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'cf481e985d741538e462d3113a7c1ff3');}
assert.equal(hash(),'cf481e985d741538e462d3113a7c1ff3');pass('LF candidate produces exact normalized original227 result');
const installed=definition();
r=run(candidate);assert.equal(r.status,3);assert.ok(r.stderr.includes('captured_bank_retry_parent_drift'));assert.equal(definition(),installed);pass('repeat install refuses changed parent');
function rejected(name,prefix,text=candidate,message='captured_bank_retry_parent_drift'){
 const result=run('BEGIN;\n'+original+'\n'+prefix+'\n'+inside(text)+'\nROLLBACK;');
 assert.equal(result.status,3,name);assert.ok(result.stderr.includes(message),name+':'+result.stderr);assert.equal(definition(),installed);pass(name);
}
rejected('wrong owner rejected',`ALTER FUNCTION ${signature} OWNER TO authenticator;`);
rejected('client execute grant rejected',`GRANT EXECUTE ON FUNCTION ${signature} TO authenticated;`);
rejected('service grant option rejected',`GRANT EXECUTE ON FUNCTION ${signature} TO service_role WITH GRANT OPTION;`);
rejected('search path drift rejected',`ALTER FUNCTION ${signature} SET search_path=pg_catalog;`);
rejected('invoker drift rejected',`ALTER FUNCTION ${signature} SECURITY INVOKER;`);
rejected('volatility drift rejected',`ALTER FUNCTION ${signature} STABLE;`);
rejected('non-owner installer rejected','SET LOCAL ROLE service_role;');
assert.ok(original.includes('least(greatest(coalesce(p_limit,100),1),500)'));
rejected('body drift rejected',original.replace('least(greatest(coalesce(p_limit,100),1),500)','least(greatest(coalesce(p_limit,100),1),499)'));
rejected('CRLF parent stays on original227 path',crlfDefinition);
const equivalence=run('BEGIN;\n'+crlfDefinition+'\n'+inside(legacy)+`\nSELECT md5(replace(pg_get_functiondef('${signature}'::regprocedure),chr(13),''));\nROLLBACK;`);
assert.equal(equivalence.status,0,equivalence.stderr);assert.equal(equivalence.stdout.trim(),'cf481e985d741538e462d3113a7c1ff3');assert.equal(definition(),installed);pass('actual CRLF legacy execution and LF candidate converge to identical normalized function');
for(const role of ['anon','authenticated']){r=run(`BEGIN;SET LOCAL ROLE ${role};SELECT ${signature.replace('(boolean,integer)','(false,1)')};ROLLBACK;`);assert.equal(r.status,3);assert.ok(r.stderr.includes('permission denied'));pass(role+' remains unable to invoke retry');}
assert.deepEqual(JSON.parse(sql(`BEGIN;SET LOCAL ROLE service_role;SELECT public.cashier_retry_paid_seating_v1(false,1);ROLLBACK;`)),{ok:true,attempted:0,seated:0,needs_review:0});pass('service-only real native empty retry preserves disabled automatic operation');
r=run('BEGIN;\n'+inside(hold)+`\nSELECT has_function_privilege('service_role','${signature}','EXECUTE');\nROLLBACK;`);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'f');assert.equal(definition(),installed);assert.equal(sql(`SELECT has_function_privilege('service_role','${signature}','EXECUTE')`),'t');pass('guarded hold suspends service retry; rollback restores exact prior grants');
r=run('BEGIN;\n'+`ALTER FUNCTION ${signature} SET search_path=pg_catalog;\n`+inside(hold)+'\nROLLBACK;');assert.equal(r.status,3);assert.ok(r.stderr.includes('captured_bank_retry_hold_drift'));assert.equal(definition(),installed);pass('hold refuses unknown function metadata');
assert.equal(sql(factsSql),beforeFacts);pass('all original non-system table facts unchanged');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_BANK_RETRY_GUARDS',cases:cases.length,passed:cases,normalizedResult:hash(),tablesUnchanged:JSON.parse(beforeFacts).length,productionChanged:false,qualification:false,limits:'Actual native DDL/guards/ACL/hold/equivalence and empty service-role retry. No Auth/browser, manual-bank money or full64 composition qualification.'},null,2));
