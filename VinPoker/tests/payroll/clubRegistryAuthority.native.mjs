import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
assert.equal(process.env.VINPOKER_REGISTRY_NATIVE,'owned-canonical64i-only');
const root=fileURLToPath(new URL('../../',import.meta.url)),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'32');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT md5(pg_get_functiondef('public.initialize_club_tables()'::regprocedure))"),'9e096f276b9fd41f0a2212ef14ad1bdc');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''),parent=inside(read('supabase/migrations/20270128000221_new_club_canonical_table_pool_v1.sql')),guard=inside(read('supabase/pending-migrations/20270128000368_club_registry_owner_status_authority_v1.sql')),fixture=read('tests/payroll/capturedPayrollClub.fixture.sql'),catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',catalogBefore=sql(catalogSql),factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,factsBefore=sql(factsSql),cases=[],pass=name=>cases.push(name);
function unchanged(){assert.equal(sql(catalogSql),catalogBefore);assert.equal(sql("SELECT to_regprocedure('floor_private.guard_club_registry_authority_v1()')IS NULL"),'t');}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
failure('original368 refuses missing221 parent without mutation',guard,'club_registry_guard_catalog_drift');
success('unchanged221 and368 admit exact reviewed catalog',parent+'\n'+guard);
failure('repeat guard installation refused',parent+'\n'+guard+'\n'+guard,'club_registry_guard_target_already_present');
failure('table ACL drift rejected',parent+'\nREVOKE UPDATE ON public.clubs FROM authenticated;\n'+guard,'club_registry_guard_catalog_drift');
failure('column nullability drift rejected',parent+'\nALTER TABLE public.clubs ALTER COLUMN description SET NOT NULL;\n'+guard,'club_registry_guard_catalog_drift');
failure('trigger function metadata drift rejected',parent+'\nALTER FUNCTION public.enforce_single_club_per_owner()COST 50;\n'+guard,'club_registry_guard_catalog_drift');
failure('private schema CREATE drift rejected',parent+'\nGRANT CREATE ON SCHEMA floor_private TO authenticated;\n'+guard,'club_registry_guard_private_schema_drift');
const role=sql("SELECT pg_get_functiondef('public.has_role(uuid,public.app_role)'::regprocedure)");failure('role-helper body drift rejected',parent+'\n'+role.replace('AS $function$',()=> 'AS $function$\n-- unknown body')+';\n'+guard,'club_registry_guard_role_helper_drift');
const legacy=`INSERT INTO auth.users(id)VALUES('ab368000-0000-4000-8000-000000000006');
INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES('cb368000-0000-4000-8000-000000000006','ab368000-0000-4000-8000-000000000006','Native legacy assets TEST','TEST','approved');
CREATE TEMP TABLE native368_old_asset_hash AS SELECT md5(jsonb_agg(to_jsonb(t)ORDER BY id)::text)AS hash FROM public.game_tables t WHERE club_id='cb368000-0000-4000-8000-000000000006';`;
const behavior=`INSERT INTO public.user_roles(user_id,role)VALUES('ab363000-0000-4000-8000-000000000003','media');
DO $assets$BEGIN
 ASSERT(SELECT count(*)=100 AND count(DISTINCT table_number)=100 AND min(table_number)=1 AND max(table_number)=100 AND bool_and(table_type='tournament'AND status='inactive'AND game_type='NLH'AND operational_status='available')FROM public.game_tables WHERE club_id='cb363000-0000-4000-8000-000000000001');
 ASSERT(SELECT hash FROM native368_old_asset_hash)=(SELECT md5(jsonb_agg(to_jsonb(t)ORDER BY id)::text)FROM public.game_tables t WHERE club_id='cb368000-0000-4000-8000-000000000006'),'legacy assets changed';
END $assets$;
SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated;
DO $clients$DECLARE actor text;msg text;BEGIN
 FOREACH actor IN ARRAY ARRAY['ab363000-0000-4000-8000-000000000001','ab363000-0000-4000-8000-000000000003']LOOP
  PERFORM set_config('request.jwt.claim.sub',actor,true);
  BEGIN UPDATE public.clubs SET status='pending'WHERE id='cb363000-0000-4000-8000-000000000001';RAISE EXCEPTION 'protected status changed';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='club ownership and review status require administrator authority';END;
  BEGIN UPDATE public.clubs SET owner_id='ab363000-0000-4000-8000-000000000004'WHERE id='cb363000-0000-4000-8000-000000000001';RAISE EXCEPTION 'protected owner changed';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='club ownership and review status require administrator authority';END;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000003',true);
 UPDATE public.clubs SET schedule='Native media content TEST'WHERE id='cb363000-0000-4000-8000-000000000001';ASSERT FOUND;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000001',true);
 UPDATE public.clubs SET name='Native owner content TEST'WHERE id='cb363000-0000-4000-8000-000000000001';ASSERT FOUND;
END $clients$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='ab363000-0000-4000-8000-000000000003';
DO $authenticated_context$DECLARE msg text;BEGIN
 ASSERT current_user='postgres';
 BEGIN UPDATE public.clubs SET status='pending'WHERE id='cb363000-0000-4000-8000-000000000001';RAISE EXCEPTION 'authenticated elevated context accepted';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='club ownership and review status require administrator authority';END;
END $authenticated_context$;
INSERT INTO public.user_roles(user_id,role)VALUES('ab363000-0000-4000-8000-000000000005','super_admin');
SET LOCAL request.jwt.claim.sub='ab363000-0000-4000-8000-000000000005';SET LOCAL ROLE authenticated;
UPDATE public.clubs SET owner_id='ab363000-0000-4000-8000-000000000004',status='pending'WHERE id='cb363000-0000-4000-8000-000000000001';
RESET ROLE;
DO $admin_result$BEGIN ASSERT(SELECT owner_id='ab363000-0000-4000-8000-000000000004'AND status='pending'FROM public.clubs WHERE id='cb363000-0000-4000-8000-000000000001');END $admin_result$;
SET LOCAL request.jwt.claim.role='service_role';SET LOCAL request.jwt.claim.sub='';SET LOCAL ROLE service_role;
UPDATE public.clubs SET owner_id='ab363000-0000-4000-8000-000000000001',status='approved'WHERE id='cb363000-0000-4000-8000-000000000001';
RESET ROLE;
DO $service_result$BEGIN ASSERT(SELECT owner_id='ab363000-0000-4000-8000-000000000001'AND status='approved'AND schedule='Native media content TEST'AND name='Native owner content TEST'FROM public.clubs WHERE id='cb363000-0000-4000-8000-000000000001');ASSERT(SELECT count(*)=100 FROM public.game_tables WHERE club_id='cb363000-0000-4000-8000-000000000001');END $service_result$;`;
success('post-guard native owner/Media restrictions, admin/service paths, canonical100 assets and legacy preservation',legacy+'\n'+parent+'\n'+guard+'\n'+fixture+'\n'+behavior);
assert.equal(sql(factsSql),factsBefore);pass('all non-system facts unchanged after complete fixture rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_ORIGINAL221_AND368_AUTHORITY',cases:cases.length,passed:cases,originalSourcesUnchanged:true,preFixUnauthorizedWritesExecuted:false,postGuardOwnerAndMediaAuthorityChangesDenied:true,authenticatedClaimsAlsoEnforcedUnderPostgres:true,adminAndServicePathsVerified:true,legitimateContentEditsPreserved:true,futureClubCanonicalAssets:100,legacyAssetsUnchanged:true,fixturesRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Native synthetic SQL claims and isolated rollback-only club fixtures; not genuine Auth/browser or final64/420/421/V04 release qualification.'},null,2));
