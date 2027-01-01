import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
assert.equal(process.env.VINPOKER_CAPTURED_PREVIEW_NATIVE,'owned-canonical64i-only');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'17');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),legacy=[read('supabase/migrations/20270128000140_payroll_preview_private_defaults_v1.sql'),read('supabase/migrations/20270128000141_payroll_club_preview_tenant_v1.sql')],candidate=read('supabase/pending-migrations/20261211001604_captured_payroll_preview_parents_v1.sql'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
for(const original of legacy)assert.ok(candidate.includes(inside(original).replace('911db1f308e78a06f940a0c80fb850fc','17a46472999fcff9150a3e2c168eb952')));
const cases=[],pass=name=>cases.push(name),catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',beforeCatalog=sql(catalogSql);
const factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,beforeFacts=sql(factsSql);
function unchanged(){assert.equal(sql(catalogSql),beforeCatalog);assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'17');}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
const signatures=['public.calculate_club_payroll(uuid,date,date)','public.calculate_dealer_payroll(uuid,date,date,integer)'],definitions=signatures.map(s=>sql(`SELECT pg_get_functiondef('${s}'::regprocedure)`));
const crlf=definitions[0].replace(/(AS \$function\$)([\s\S]*?)(\$function\$)/,(_,a,b,c)=>a+b.replace(/\n/g,'\r\n')+c)+';';assert.notEqual(crlf,definitions[0]+';');
for(const [i,original]of legacy.entries())failure('original'+(140+i)+' refuses LF parent',inside(original),'reviewed_');
const hashes=`SELECT jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,md5(replace(pg_get_functiondef(p.oid),chr(13),'')),p.proacl::text)ORDER BY p.proname)FROM pg_proc p WHERE oid IN('${signatures[0]}'::regprocedure,'${signatures[1]}'::regprocedure);`;
const result=success('exact LF preview parents',inside(candidate)+'\n'+hashes);assert.equal(success('actual original CRLF140/141 reaches identical normalized definitions',crlf+'\n'+legacy.map(inside).join('\n')+'\n'+hashes),result);
failure('CRLF branch exclusive',crlf+'\n'+inside(candidate),'captured_payroll_preview_parent_drift');
failure('repeat parent install refused',inside(candidate)+'\n'+inside(candidate),'captured_payroll_preview_parent_drift');
for(const [i,signature]of signatures.entries()){
 failure(signature+' owner drift',`ALTER FUNCTION ${signature} OWNER TO authenticator;\n`+inside(candidate),'captured_payroll_preview_parent_drift');
 failure(signature+' ACL drift',`REVOKE EXECUTE ON FUNCTION ${signature} FROM authenticated;\n`+inside(candidate),'captured_payroll_preview_parent_drift');
 failure(signature+' volatility drift',`ALTER FUNCTION ${signature} STABLE;\n`+inside(candidate),'captured_payroll_preview_parent_drift');
 const changed=definitions[i].replace('AS $function$',()=> 'AS $function$\n-- unknown body');assert.notEqual(changed,definitions[i]);failure(signature+' body drift',changed+';\n'+inside(candidate),'captured_payroll_preview_parent_drift');
}
failure('non-owner installer','SET LOCAL ROLE service_role;\n'+inside(candidate),'captured_payroll_preview_parent_drift');
for(const role of ['anon','authenticated','service_role'])failure(role+' direct calculator denied',inside(candidate)+`\nSET LOCAL ROLE ${role};SELECT public.calculate_dealer_payroll(NULL,NULL,NULL,NULL);`,'permission denied');
const fixture=`INSERT INTO auth.users(id)VALUES('ab141000-0000-4000-8000-000000000001'),('ab141000-0000-4000-8000-000000000002');
INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES('cb141000-0000-4000-8000-000000000001','ab141000-0000-4000-8000-000000000001','Native preview1 TEST','TEST','approved'),('cb141000-0000-4000-8000-000000000002','ab141000-0000-4000-8000-000000000002','Native preview2 TEST','TEST','approved');
INSERT INTO public.dealers(id,club_id,full_name,employment_type,status,monthly_salary_vnd,standard_hours_per_shift,manual_bhxh_vnd,manual_tax_vnd)VALUES('de141000-0000-4000-8000-000000000001','cb141000-0000-4000-8000-000000000001','Native FT TEST','full_time','active',26000000,8,0,0);
INSERT INTO public.dealer_attendance(dealer_id,check_in_time,check_out_time,total_worked_minutes_today,status)VALUES('de141000-0000-4000-8000-000000000001','2026-12-01T01:00Z','2026-12-01T09:00Z',480,'checked_out');
DO $defaults$DECLARE a jsonb;b jsonb;BEGIN
 a:=public.calculate_dealer_payroll('de141000-0000-4000-8000-000000000001','2026-12-01','2026-12-31',26);ASSERT(a->>'standard_shifts_per_month')::int=26,'missing26 default';ASSERT(a->>'base_salary_vnd')::bigint=1000000,'one completed FT shift must earn1m';
 INSERT INTO public.club_settings(club_id,standard_shifts_per_month)VALUES('cb141000-0000-4000-8000-000000000001',26);
 b:=public.calculate_dealer_payroll('de141000-0000-4000-8000-000000000001','2026-12-01','2026-12-31',26);ASSERT a=b,'absent and explicit26 differ';
END $defaults$;
SET LOCAL request.jwt.claim.sub='ab141000-0000-4000-8000-000000000001';SET LOCAL ROLE authenticated;
DO $owner$DECLARE j jsonb;BEGIN j:=public.calculate_club_payroll('cb141000-0000-4000-8000-000000000001','2026-12-01','2026-12-31');ASSERT j?'dealers';
 BEGIN PERFORM public.calculate_club_payroll('cb141000-0000-4000-8000-000000000002','2026-12-01','2026-12-31');RAISE EXCEPTION 'foreign club accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $owner$;RESET ROLE;
INSERT INTO public.user_roles(user_id,role)VALUES('ab141000-0000-4000-8000-000000000002','club_admin');
SET LOCAL request.jwt.claim.sub='ab141000-0000-4000-8000-000000000002';SET LOCAL ROLE authenticated;
DO $global$BEGIN BEGIN PERFORM public.calculate_club_payroll('cb141000-0000-4000-8000-000000000001','2026-12-01','2026-12-31');RAISE EXCEPTION 'global role accepted foreign club';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $global$;RESET ROLE;`;
success('native FT one-shift26-default and scoped owner/global-role access',inside(candidate)+'\n'+fixture);
assert.equal(sql(factsSql),beforeFacts);pass('all non-system facts unchanged; fixtures rolled back');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_PAYROLL_PREVIEW_PARENTS',cases:cases.length,passed:cases,result:JSON.parse(result),candidatePersisted:false,fixturesRolledBack:true,originalPatchesAndGrantsPreserved:true,productionChanged:false,qualification:false,limits:'Native SQL synthetic claims and rollback-only one-shift salary preview. Not genuine Auth/browser, saved/paid payroll or full64/420/421/V04 qualification.'},null,2));
