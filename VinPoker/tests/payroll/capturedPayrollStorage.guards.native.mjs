import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
assert.equal(process.env.VINPOKER_CAPTURED_PAYROLL_NATIVE,'owned-canonical64i-only');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
assert.equal(sql('SELECT count(*)FROM auth.users'),'0');
assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'16');
assert.equal(sql("SELECT to_regprocedure('floor_private.guard_payroll_adjustment_client_write_v1()')IS NULL"),'t');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),legacy=read('supabase/pending-migrations/20270128000362_payroll_period_table_authority_v1.sql'),candidate=read('supabase/pending-migrations/20261210235945_captured_payroll_storage_authority_v1.sql'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
const ddlStart='-- Scope raw payroll reads';assert.equal(candidate.slice(candidate.indexOf(ddlStart)),legacy.slice(legacy.indexOf(ddlStart)));
const cases=[],pass=name=>cases.push(name),catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',beforeCatalog=sql(catalogSql);
const factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,beforeFacts=sql(factsSql);
function unchanged(){assert.equal(sql(catalogSql),beforeCatalog);assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'16');}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);}
const signatures=['public.has_role(uuid,public.app_role)','public.is_club_accountant(uuid,uuid)','public.is_club_cashier(uuid,uuid)'],accountant=signatures[1],definitions=signatures.map(s=>sql(`SELECT pg_get_functiondef('${s}'::regprocedure)`));
const crlf=definitions[1].replace(/(AS \$function\$)([\s\S]*?)(\$function\$)/,(_,a,b,c)=>a+b.replace(/\n/g,'\r\n')+c)+';';assert.notEqual(crlf,definitions[1]+';');
failure('original362 LF guard refuses',inside(legacy),'payroll_storage_helper_drift');
success('LF successor passes original postchecks',inside(candidate));
success('idempotent LF successor',inside(candidate)+'\n'+inside(candidate));
success('actual CRLF helper uses original362',crlf+'\n'+inside(legacy));
failure('CRLF and LF paths exclusive',crlf+'\n'+inside(candidate),'captured_payroll_storage_helper_drift');
for(const [i,signature]of signatures.entries()){
 failure(signature+' owner drift',`ALTER FUNCTION ${signature} OWNER TO authenticator;\n`+inside(candidate),'captured_payroll_storage_helper_drift');
 failure(signature+' ACL drift',`REVOKE EXECUTE ON FUNCTION ${signature} FROM authenticated;\n`+inside(candidate),'captured_payroll_storage_helper_drift');
 const changed=definitions[i].replace('AS $function$',()=> 'AS $function$\n-- unknown body');assert.notEqual(changed,definitions[i]);
 failure(signature+' body drift',changed+';\n'+inside(candidate),'captured_payroll_storage_helper_drift');
}
failure('helper search path drift',`ALTER FUNCTION ${accountant} SET search_path=pg_catalog;\n`+inside(candidate),'captured_payroll_storage_helper_drift');
failure('non-owner installer','SET LOCAL ROLE service_role;\n'+inside(candidate),'captured_payroll_storage_installer_drift');
failure('table ACL drift','REVOKE SELECT ON public.payroll_periods FROM authenticated;\n'+inside(candidate),'payroll_storage_catalog_drift');
failure('unknown private guard',`CREATE FUNCTION floor_private.guard_payroll_adjustment_client_write_v1()RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW;END$$;\n`+inside(candidate),'payroll_adjustment_guard_function_drift');
failure('private schema CREATE drift','GRANT CREATE ON SCHEMA floor_private TO authenticated;\n'+inside(candidate),'payroll_adjustment_private_schema_drift');
for(const role of ['anon','authenticated'])failure(role+' direct financial write denied',inside(candidate)+`\nSET LOCAL ROLE ${role};INSERT INTO public.payroll_periods DEFAULT VALUES;`,'permission denied');
const fixture=`INSERT INTO auth.users(id)VALUES('ab362000-0000-4000-8000-000000000001'),('ab362000-0000-4000-8000-000000000002');
INSERT INTO public.profiles(user_id,display_name)VALUES('ab362000-0000-4000-8000-000000000001','Native payroll owner1 TEST'),('ab362000-0000-4000-8000-000000000002','Native payroll owner2 TEST')ON CONFLICT(user_id)DO NOTHING;
INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES('cb362000-0000-4000-8000-000000000001','ab362000-0000-4000-8000-000000000001','Native payroll1 TEST','TEST','approved'),('cb362000-0000-4000-8000-000000000002','ab362000-0000-4000-8000-000000000002','Native payroll2 TEST','TEST','approved');
INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status)VALUES('eb362000-0000-4000-8000-000000000001','cb362000-0000-4000-8000-000000000001',2026,12,'2026-12-01','2026-12-31','draft'),('eb362000-0000-4000-8000-000000000002','cb362000-0000-4000-8000-000000000002',2026,12,'2026-12-01','2026-12-31','draft');
SET LOCAL request.jwt.claim.sub='ab362000-0000-4000-8000-000000000001';SET LOCAL ROLE authenticated;
DO $actors$DECLARE n integer;BEGIN SELECT count(*)INTO n FROM public.payroll_periods;ASSERT n=1,'foreign payroll visible';
 ASSERT EXISTS(SELECT 1 FROM public.payroll_periods WHERE id='eb362000-0000-4000-8000-000000000001'),'own payroll invisible';
 BEGIN UPDATE public.payroll_periods SET status='approved'WHERE id='eb362000-0000-4000-8000-000000000001';RAISE EXCEPTION 'direct approval accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $actors$;RESET ROLE;
DO $no_write$BEGIN ASSERT(SELECT status='draft'FROM public.payroll_periods WHERE id='eb362000-0000-4000-8000-000000000001');END $no_write$;`;
success('native owner reads own club only; direct approval denied',inside(candidate)+'\n'+fixture);
assert.equal(sql(factsSql),beforeFacts);pass('all non-system table facts unchanged after rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_PAYROLL_STORAGE_GUARDS',cases:cases.length,passed:cases,ddlAndPostchecksByteIdentical:true,candidatePersisted:false,fixturesRolledBack:true,productionChanged:false,qualification:false,limits:'Native SQL synthetic claims; no genuine Auth/browser, approval/payout workload or full64/420/421/V04 qualification.'},null,2));
