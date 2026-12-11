import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
assert.equal(process.env.VINPOKER_CAPTURED_PT_CONTEXT_NATIVE,'owned-canonical64i-only');
const root=fileURLToPath(new URL('../../',import.meta.url)),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'31');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),legacy=read('supabase/pending-migrations/20270128000366_payroll_pt_statement_covered_context_v1.sql'),candidate=read('supabase/pending-migrations/20261211011747_captured_pt_statement_covered_context_v1.sql'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');assert.equal(candidate.slice(candidate.indexOf('DO $install$')),legacy.slice(legacy.indexOf('DO $install$')));
const actor='public._assert_dealer_payroll_statement_actor(uuid)',reader='public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)',definitions=[actor,reader].map(s=>sql(`SELECT pg_get_functiondef('${s}'::regprocedure)`)),crlf=definitions[0].replace(/(AS \$function\$)([\s\S]*?)(\$function\$)/,(_,a,b,c)=>a+b.replace(/\n/g,'\r\n')+c)+';',catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',catalogBefore=sql(catalogSql),factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,factsBefore=sql(factsSql),cases=[],pass=name=>cases.push(name);
function unchanged(){assert.equal(sql(catalogSql),catalogBefore);}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
failure('original366 rejects LF actor without mutation',inside(legacy),'pt_context_dependency_drift');
const post=`SELECT md5(pg_get_functiondef('${reader}'::regprocedure));`,result=success('exact LF successor preserves coverage installer',inside(candidate)+'\n'+post);assert.equal(result,'a35d62fe59067893dcae90e32449c837');assert.equal(success('actual CRLF original366 converges to identical reader',crlf+'\n'+inside(legacy)+'\n'+post),result);failure('CRLF/LF paths exclusive',crlf+'\n'+inside(candidate),'captured_pt_context_parent_drift');failure('repeated install refused',inside(candidate)+'\n'+inside(candidate),'captured_pt_context_parent_drift');
for(const[i,sig]of [actor,reader].entries()){
 failure(sig+' owner drift',`ALTER FUNCTION ${sig} OWNER TO authenticator;\n`+inside(candidate),'captured_pt_context_parent_drift');
 failure(sig+' ACL drift',`GRANT EXECUTE ON FUNCTION ${sig} TO anon;\n`+inside(candidate),'captured_pt_context_parent_drift');
 failure(sig+' config drift',`ALTER FUNCTION ${sig} SET search_path=pg_catalog;\n`+inside(candidate),'captured_pt_context_parent_drift');
 failure(sig+' body drift',definitions[i].replace('AS $function$',()=> 'AS $function$\n-- unknown body')+';\n'+inside(candidate),'captured_pt_context_parent_drift');
}
failure('extra reader overload',`CREATE FUNCTION public.get_part_time_payroll_statement_status_v1(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;\n`+inside(candidate),'pt_context_overload_drift');failure('non-owner installer','SET LOCAL ROLE service_role;\n'+inside(candidate),'captured_pt_context_parent_drift');failure('anon denied',inside(candidate)+"\nSET LOCAL ROLE anon;SELECT public.get_part_time_payroll_statement_status_v1(NULL,NULL,NULL);",'permission denied');failure('identity required',inside(candidate)+"\nSET LOCAL request.jwt.claim.sub='';SET LOCAL ROLE authenticated;SELECT public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001',NULL);",'PAYROLL_STATEMENT_AUTH_REQUIRED');
const fixture=read('tests/payroll/capturedPayrollClub.fixture.sql')+`
INSERT INTO public.dealers(id,club_id,full_name,employment_type,status,hourly_rate_vnd)VALUES('de366000-0000-4000-8000-000000000001','cb363000-0000-4000-8000-000000000001','Native coverage PT A TEST','part_time','active',50000),('de366000-0000-4000-8000-000000000002','cb363000-0000-4000-8000-000000000002','Native coverage PT B TEST','part_time','active',50000);
INSERT INTO public.dealer_pt_wage_rate_history(dealer_id,hourly_rate_vnd,pt_eligible,effective_from)VALUES('de366000-0000-4000-8000-000000000001',50000,true,now()-interval '3 hours');
INSERT INTO public.dealer_attendance(dealer_id,status,check_in_time,check_out_time,total_worked_minutes_today)VALUES('de366000-0000-4000-8000-000000000001','checked_out',now()-interval '2 hours',now()-interval '1 hour',60);
SET LOCAL ROLE authenticated;
DO $actors$DECLARE a jsonb;r jsonb;b jsonb;i integer;BEGIN
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000001',true);
 ASSERT public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000001')IS NULL;
 a:=public.finalize_part_time_payroll_statement('ae366000-0000-4000-8000-000000000001','cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','Native coverage TEST',NULL);ASSERT(a->>'net_amount_vnd')::bigint=50000;
 r:=public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000001');
 ASSERT r->>'statement_id'=a->>'statement_id'AND r->>'statement_hash'=a->>'statement_hash'AND r->>'state'='finalized'AND(r->>'net_amount_vnd')::bigint=50000;
 ASSERT(r->>'covered_from')::timestamptz=now()-interval '2 hours';ASSERT(r->>'covered_to')::timestamptz=(a->>'cutoff_at')::timestamptz;
 b:=public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001',NULL);ASSERT b=r;
 ASSERT public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000099')IS NULL;
 FOR i IN 2..5 LOOP
  PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-00000000000'||i,true);
  IF i=4 THEN b:=public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000001');ASSERT b=r;
  ELSE BEGIN PERFORM public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000001');RAISE EXCEPTION 'foreign/accountant/global reader accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000002',NULL);RAISE EXCEPTION 'foreign dealer accepted';EXCEPTION WHEN no_data_found THEN NULL;END;
END $actors$;RESET ROLE;
`;
success('actual50000 finalizer-to-reader handoff, latest/request scopes and role separation',inside(candidate)+'\n'+fixture);
const badFixtures=`
INSERT INTO public.dealer_payroll_statements SELECT(jsonb_populate_record(NULL::public.dealer_payroll_statements,to_jsonb(s)||jsonb_build_object('id','ed366000-0000-4000-8000-000000000002','request_id','ae366000-0000-4000-8000-000000000002'))).*FROM public.dealer_payroll_statements s WHERE request_id='ae366000-0000-4000-8000-000000000001';
INSERT INTO public.dealer_payroll_statements SELECT(jsonb_populate_record(NULL::public.dealer_payroll_statements,to_jsonb(s)||jsonb_build_object('id','ed366000-0000-4000-8000-000000000003','request_id','ae366000-0000-4000-8000-000000000003'))).*FROM public.dealer_payroll_statements s WHERE request_id='ae366000-0000-4000-8000-000000000001';
INSERT INTO public.dealer_pt_wage_settlements SELECT(jsonb_populate_record(NULL::public.dealer_pt_wage_settlements,to_jsonb(s)||jsonb_build_object('id','ee366000-0000-4000-8000-000000000003','statement_id','ed366000-0000-4000-8000-000000000003','status','voided','voided_at',now(),'voided_by','ab363000-0000-4000-8000-000000000001','void_reason','Native malformed historical context TEST','amount_vnd',50001))).*FROM public.dealer_pt_wage_settlements s WHERE statement_id=(SELECT id FROM public.dealer_payroll_statements WHERE request_id='ae366000-0000-4000-8000-000000000001');
SET LOCAL request.jwt.claim.sub='ab363000-0000-4000-8000-000000000001';SET LOCAL ROLE authenticated;
DO $invalid$DECLARE msg text;BEGIN
 BEGIN PERFORM public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000002');RAISE EXCEPTION 'missing coverage accepted';EXCEPTION WHEN no_data_found THEN NULL;END;
 BEGIN PERFORM public.get_part_time_payroll_statement_status_v1('cb363000-0000-4000-8000-000000000001','de366000-0000-4000-8000-000000000001','ae366000-0000-4000-8000-000000000003');RAISE EXCEPTION 'mismatched coverage accepted';EXCEPTION WHEN object_not_in_prerequisite_state THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='PT_STATEMENT_COVERAGE_UNVERIFIED';END;
END $invalid$;RESET ROLE;`;
success('trusted synthetic legacy rows with missing/mismatched coverage fail closed without trigger bypass',inside(candidate)+'\n'+fixture+'\n'+badFixtures);
assert.equal(sql(factsSql),factsBefore);pass('all non-system facts and immutable statement/settlement/payment history unchanged after rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_PT366_CONTEXT',cases:cases.length,passed:cases,originalInstallerByteIdentical:true,actualOriginalCrLfAndNewLfFullMd5:result,actualFinalizerNetVnd:50000,producerToReaderCoverageVerified:true,syntheticMalformedContextDenied:true,noTriggersOrPoliciesDisabled:true,fixtureRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Native synthetic identities, real finalizer/reader RPCs and rollback-only trusted malformed legacy fixtures. No genuine Auth/browser, payment UI or final mixed-source qualification.'},null,2));
