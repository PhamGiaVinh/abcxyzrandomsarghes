import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
assert.equal(process.env.VINPOKER_CAPTURED_PT_READER_NATIVE,'owned-canonical64i-only');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'26');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),legacy=read('supabase/pending-migrations/20270128000364_payroll_pt_read_club_authority_v1.sql'),candidate=read('supabase/pending-migrations/20261211005046_captured_pt_reader_club_authority_v1.sql'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');assert.equal(candidate.slice(candidate.indexOf('DO $install$')),legacy.slice(legacy.indexOf('DO $install$')));
const signature='public.get_club_pt_wages(uuid)',definition=sql(`SELECT pg_get_functiondef('${signature}'::regprocedure)`),crlf=definition.replace(/(AS \$function\$)([\s\S]*?)(\$function\$)/,(_,a,b,c)=>a+b.replace(/\n/g,'\r\n')+c)+';';assert.notEqual(crlf,definition+';');
const catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',catalogBefore=sql(catalogSql),factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,factsBefore=sql(factsSql),cases=[],pass=name=>cases.push(name);
function unchanged(){assert.equal(sql(catalogSql),catalogBefore);}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
failure('original364 rejects LF reader without mutation',inside(legacy),'pt_reader_dependency_drift');
const post=`SELECT md5(pg_get_functiondef('${signature}'::regprocedure));`,result=success('LF successor preserves original installer',inside(candidate)+'\n'+post);assert.equal(result,'232ecb4469f0cd8ed01d8de31f096ddf');assert.equal(success('actual CRLF original364 converges to same definition',crlf+'\n'+inside(legacy)+'\n'+post),result);
failure('CRLF/LF paths exclusive',crlf+'\n'+inside(candidate),'captured_pt_reader_parent_drift');failure('repeat install refused',inside(candidate)+'\n'+inside(candidate),'captured_pt_reader_parent_drift');
for(const[name,alter]of [['owner',`ALTER FUNCTION ${signature} OWNER TO authenticator;`],['ACL',`GRANT EXECUTE ON FUNCTION ${signature} TO anon;`],['search path',`ALTER FUNCTION ${signature} SET search_path=pg_catalog;`],['invoker',`ALTER FUNCTION ${signature} SECURITY INVOKER;`],['volatility',`ALTER FUNCTION ${signature} VOLATILE;`],['installer','SET LOCAL ROLE service_role;']])failure(name+' drift',alter+'\n'+inside(candidate),'captured_pt_reader_parent_drift');
failure('reader body drift',definition.replace('AS $function$',()=> 'AS $function$\n-- unknown body')+';\n'+inside(candidate),'captured_pt_reader_parent_drift');
for(const helper of ['public._pt_wage_balance(uuid)','public.has_role(uuid,public.app_role)'])failure(helper+' owner drift',`ALTER FUNCTION ${helper} OWNER TO authenticator;\n`+inside(candidate),'pt_reader_dependency_drift');
failure('unknown reader overload',`CREATE FUNCTION public.get_club_pt_wages(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;\n`+inside(candidate),'pt_reader_overload_drift');
failure('anon cannot read',inside(candidate)+'\nSET LOCAL ROLE anon;SELECT public.get_club_pt_wages(NULL);','permission denied');failure('missing identity denied',inside(candidate)+"\nSET LOCAL request.jwt.claim.sub='';SET LOCAL ROLE authenticated;SELECT public.get_club_pt_wages(NULL);",'forbidden');
const fixtures=read('tests/payroll/capturedPayrollClub.fixture.sql')+`
INSERT INTO public.dealers(id,club_id,full_name,employment_type,status,hourly_rate_vnd)VALUES
 ('de364000-0000-4000-8000-000000000001','cb363000-0000-4000-8000-000000000001','Native PT A TEST','part_time','active',50000),
 ('de364000-0000-4000-8000-000000000002','cb363000-0000-4000-8000-000000000002','Native PT B TEST','part_time','active',50000);
SET LOCAL ROLE authenticated;
DO $actors$DECLARE i integer;r jsonb;BEGIN
 FOR i IN 1..5 LOOP
  PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-00000000000'||i,true);
  IF i IN(1,3,4)THEN
   r:=public.get_club_pt_wages('cb363000-0000-4000-8000-000000000001');ASSERT r->>'club_id'='cb363000-0000-4000-8000-000000000001';ASSERT jsonb_array_length(r->'dealers')=1;ASSERT r->'dealers'->0->>'dealer_id'='de364000-0000-4000-8000-000000000001';
   BEGIN PERFORM public.get_club_pt_wages('cb363000-0000-4000-8000-000000000002');RAISE EXCEPTION 'foreign club was accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  ELSE
   BEGIN PERFORM public.get_club_pt_wages('cb363000-0000-4000-8000-000000000001');RAISE EXCEPTION 'foreign/global role was accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  END IF;
 END LOOP;
END $actors$;RESET ROLE;`;
success('actual native owner/accountant/cashier scoped PT rows; foreign/global denied',inside(candidate)+'\n'+fixtures);assert.equal(sql(factsSql),factsBefore);pass('all non-system facts unchanged after fixture rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_PT364_READER',cases:cases.length,passed:cases,originalInstallerByteIdentical:true,actualOriginalCrLfAndNewLfFullMd5:result,fixtureRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Native synthetic identities and PT rows, no persisted/nonzero accrued wage/payment or genuine Auth/browser qualification.'},null,2));
