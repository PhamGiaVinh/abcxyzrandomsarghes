import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
assert.equal(process.env.VINPOKER_CAPTURED_CLUB_NATIVE,'owned-canonical64i-only');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'23');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),legacy=read('supabase/pending-migrations/20270128000363_payroll_club_rpc_authority_v1.sql'),candidate=read('supabase/pending-migrations/20261211003142_captured_payroll_club_rpc_authority_v1.sql'),fixture=read('tests/payroll/capturedPayrollClub.fixture.sql'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
const tail='CREATE OR REPLACE FUNCTION public.assert_payroll_actor(';assert.equal(candidate.slice(candidate.indexOf(tail)),legacy.slice(legacy.indexOf(tail)));
const signatures=[...legacy.matchAll(/\(E'(public\.[^']+)',E'[a-f0-9]{32}',E'[a-f0-9]{32}',E'[^']+',E'postgres'\)/g)].map(m=>m[1]);assert.equal(signatures.length,22);
const lfParents=['public._is_payroll_accountant(uuid)','public.assert_payroll_actor(uuid)','public.mark_payroll_paid_secure(uuid,text,timestamp with time zone,text)','public.prepare_payroll_payment_secure(uuid,text,text)','public.reconcile_payroll_payment_secure(uuid,text,text)','public.save_payroll_period_secure(uuid,integer,integer,date,date,jsonb)','public.transition_payroll_status(uuid,text,text,uuid,text)','public.transition_payroll_status_secure(uuid,text,text,text)','public.is_club_accountant(uuid,uuid)'];
const definitions=lfParents.map(s=>sql(`SELECT pg_get_functiondef('${s}'::regprocedure)`)),crlf=definitions.map(d=>d.replace(/(AS \$function\$)([\s\S]*?)(\$function\$)/,(_,a,b,c)=>a+b.replace(/\n/g,'\r\n')+c)+';').join('\n');
const cases=[],pass=name=>cases.push(name),catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',beforeCatalog=sql(catalogSql);
const factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,beforeFacts=sql(factsSql);
function unchanged(){assert.equal(sql(catalogSql),beforeCatalog);assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'23');}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
failure('original363 rejects LF catalog atomically',inside(legacy),'payroll_rpc_catalog_drift');
const hashes=`SELECT jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,md5(replace(pg_get_functiondef(p.oid),chr(13),'')),p.proacl::text)ORDER BY p.oid::regprocedure::text)FROM pg_proc p WHERE oid IN(${signatures.map(s=>"'"+s+"'::regprocedure").join(',')});`;
const result=success('exact LF363 successor',inside(candidate)+'\n'+hashes);assert.equal(success('actual CRLF original363 converges to same22 normalized definitions/ACLs',crlf+'\n'+inside(legacy)+'\n'+hashes),result);
failure('CRLF/LF paths exclusive',crlf+'\n'+inside(candidate),'captured_payroll_rpc_parent_drift');
failure('repeat installation refuses changed parents',inside(candidate)+'\n'+inside(candidate),'captured_payroll_rpc_parent_drift');
for(const[i,signature]of lfParents.entries()){
 failure(signature+' owner drift',`ALTER FUNCTION ${signature} OWNER TO authenticator;\n`+inside(candidate),'captured_payroll_rpc_parent_drift');
 failure(signature+' ACL drift',`GRANT EXECUTE ON FUNCTION ${signature} TO anon WITH GRANT OPTION;\n`+inside(candidate),'captured_payroll_rpc_parent_drift');
 const changed=definitions[i].replace('AS $function$',()=> 'AS $function$\n-- unknown body');assert.notEqual(changed,definitions[i]);failure(signature+' body drift',changed+';\n'+inside(candidate),'captured_payroll_rpc_parent_drift');
}
failure('non-LF helper drift still rejected',`REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role)FROM anon;\n`+inside(candidate),'payroll_rpc_catalog_drift');
failure('unknown overload still rejected',`CREATE FUNCTION public.has_role(text)RETURNS boolean LANGUAGE sql AS $$SELECT false$$;\n`+inside(candidate),'payroll_rpc_overload_drift');
failure('storage catalog drift still rejected','REVOKE SELECT ON public.payroll_periods FROM authenticated;\n'+inside(candidate),'payroll_rpc_storage_prerequisite_drift');
failure('non-owner installer','SET LOCAL ROLE service_role;\n'+inside(candidate),'captured_payroll_rpc_parent_drift');
failure('anon cannot invoke V2 writer',inside(candidate)+"\nSET LOCAL ROLE anon;SELECT public.save_payroll_period_v2(NULL,NULL,NULL,NULL,NULL,NULL,NULL);",'permission denied');
const actors=`SET LOCAL ROLE authenticated;
DO $actors$DECLARE a jsonb;b jsonb;msg text;BEGIN
 FOR i IN 2..5 LOOP
  IF i IN(2,5)THEN
   PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-00000000000'||i,true);
   BEGIN PERFORM public.calculate_club_payroll('cb363000-0000-4000-8000-000000000001','2026-12-01','2026-12-31');RAISE EXCEPTION 'foreign/global preview accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000001',true);
 a:=public.save_payroll_period_v2('cb363000-0000-4000-8000-000000000001',2026,12,'2026-12-01','2026-12-31','[]','ae363000-0000-4000-8000-000000000001');ASSERT a->>'outcome'='saved';
 b:=public.save_payroll_period_v2('cb363000-0000-4000-8000-000000000001',2026,12,'2026-12-01','2026-12-31','[]','ae363000-0000-4000-8000-000000000001');ASSERT a=b,'replay changed receipt';
 BEGIN PERFORM public.save_payroll_period_v2('cb363000-0000-4000-8000-000000000001',2026,11,'2026-11-01','2026-11-30','[]','ae363000-0000-4000-8000-000000000001');RAISE EXCEPTION 'payload conflict accepted';EXCEPTION WHEN invalid_parameter_value THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='payroll_request_payload_conflict';END;
 FOR i IN 3..4 LOOP
  PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-00000000000'||i,true);
  a:=public.calculate_club_payroll('cb363000-0000-4000-8000-000000000001','2026-12-01','2026-12-31');ASSERT a?'dealers';
  BEGIN PERFORM public.transition_payroll_status_secure('eb363000-0000-4000-8000-000000000003','submitted','approved');RAISE EXCEPTION 'non-owner approval accepted';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='payroll_approval_forbidden';END;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000003',true);
 ASSERT public.transition_payroll_status_secure('eb363000-0000-4000-8000-000000000001','draft','submitted');
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000001',true);
 ASSERT public.transition_payroll_status_secure('eb363000-0000-4000-8000-000000000001','submitted','approved');
 ASSERT public.transition_payroll_status_secure('eb363000-0000-4000-8000-000000000001','approved','locked');
END $actors$;RESET ROLE;
DO $facts$BEGIN ASSERT(SELECT count(*)=1 FROM floor_private.payroll_save_receipts_v2);ASSERT(SELECT count(*)=0 FROM public.payment_records);ASSERT(SELECT status='locked'FROM public.payroll_periods WHERE id='eb363000-0000-4000-8000-000000000001');END $facts$;`;
success('native owner/accountant/cashier stage separation, foreign/global denial, V2 replay/conflict',inside(candidate)+'\n'+fixture+'\n'+actors);
assert.equal(sql(factsSql),beforeFacts);pass('all non-system facts unchanged after fixture rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_PAYROLL_CLUB_RPC',cases:cases.length,passed:cases,result:JSON.parse(result),originalReplacementTailByteIdentical:true,candidatePersisted:false,fixturesRolledBack:true,productionChanged:false,qualification:false,limits:'Native synthetic SQL actors and empty-roster save; no genuine Auth/browser or nonzero paid-payroll workload.'},null,2));
