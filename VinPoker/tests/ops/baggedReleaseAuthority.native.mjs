import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';
import {spawnSync}from'node:child_process';
assert.equal(process.env.VINPOKER_BAGGED_AUTHORITY_NATIVE,'owned-canonical64i-only');
const root=new URL('../../',import.meta.url),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'71');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='net'"),'0');
const read=p=>readFileSync(new URL(p,root),'utf8').replace(/\r\n?/g,'\n'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''),original=read('supabase/migrations/20270128000212_multiday_bagged_table_release_v1.sql'),context=read('supabase/migrations/20270128000213_multiday_bagged_table_context_v1.sql'),patch=read('supabase/pending-migrations/20261211035837_bagged_release_current_authority_v1.sql'),bridge=read('supabase/pending-migrations/20270128000392_satellite_result_bridge_v1.sql'),parents=original+'\n'+context,pipeline=parents+'\n'+inside(patch),target='public.release_bagged_flight_table_v1(uuid,uuid,bigint,text,integer,uuid)',catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY oid)::text)FROM pg_proc p',before=sql(catalogSql),cases=[],qs=s=>"'"+s.replaceAll("'","''")+"'";
const factsSql="SELECT jsonb_agg(jsonb_build_array(ns.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',ns.nspname,c.relname),false,true,'')))[1]::text)ORDER BY ns.nspname,c.relname)FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE c.relkind IN('r','p')AND ns.nspname NOT LIKE 'pg_%'AND ns.nspname<>'information_schema'",facts=sql(factsSql);
function unchanged(){assert.equal(sql(catalogSql),before);assert.equal(sql("SELECT to_regprocedure("+qs(target)+")IS NULL"),'t');}
function success(name,s){const r=run('BEGIN;\n'+s+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();cases.push(name);return r.stdout.trim();}
function failure(name,s,message){const r=run('BEGIN;\n'+s+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();cases.push(name);}
failure('unchanged392 refuses pre212 status CHECK',inside(bridge),'tournament_result_seat_status_source_drift');
const hashQuery="SELECT md5(replace(pg_get_functiondef("+qs(target)+"::regprocedure),chr(13),''));";
assert.equal(success('full212/213 and restrictive patch admit',pipeline+'\n'+hashQuery),'0afd2a3ebb2d2e85788e6e6f458f5902');
assert.equal(success('patch safe repeat',pipeline+'\n'+inside(patch)+'\n'+hashQuery),'0afd2a3ebb2d2e85788e6e6f458f5902');
success('unchanged392 admits full protected ancestry',pipeline+'\n'+inside(bridge)+"DO $$BEGIN ASSERT to_regclass('online_tournament_private.result_cases_v1')IS NOT NULL;ASSERT(SELECT md5(pg_get_constraintdef(oid))FROM pg_constraint WHERE conrelid='public.tournament_seats'::regclass AND conname='tournament_seats_status_check')IS DISTINCT FROM 'c84b33cc9bd6d04c6aad290c4fa90c87';END $$;");
success('patch only changes release prosrc',parents+"CREATE TEMP TABLE bagged_before AS SELECT oid,to_jsonb(p)j FROM pg_proc p WHERE oid<>"+qs(target)+"::regprocedure;\n"+inside(patch)+"DO $$BEGIN ASSERT NOT EXISTS(SELECT 1 FROM bagged_before b FULL JOIN(SELECT oid,to_jsonb(p)j FROM pg_proc p WHERE oid<>"+qs(target)+"::regprocedure)a USING(oid)WHERE a.j IS DISTINCT FROM b.j);END $$;");
failure('missing release writer refused',inside(patch),'bagged_authority_missing_writer_or_wrong_operator');
failure('untrusted installer refused',parents+'\nSET LOCAL ROLE authenticated;\n'+inside(patch),'bagged_authority_missing_writer_or_wrong_operator');
for(const[name,change]of[['owner','ALTER FUNCTION '+target+' OWNER TO authenticator;'],['ACL','GRANT EXECUTE ON FUNCTION '+target+' TO anon;'],['configuration','ALTER FUNCTION '+target+' SET search_path=public;'],['overload',"CREATE FUNCTION public.release_bagged_flight_table_v1(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;"]])failure('writer '+name+' drift',parents+'\n'+change+'\n'+inside(patch),'bagged_authority_metadata_drift');
const pins=JSON.parse(patch.match(/pins constant jsonb:='(.*)'::jsonb;/)[1].replaceAll("''","'"));
for(const p of pins)failure('dependency '+p.signature+' drift',parents+'\nALTER FUNCTION '+p.signature+' OWNER TO authenticator;\n'+inside(patch),'bagged_authority_dependency_drift');
failure('permit RLS drift',parents+'\nALTER TABLE floor_private.bagged_flight_release_permits_v1 DISABLE ROW LEVEL SECURITY;\n'+inside(patch),'bagged_authority_permit_storage_drift');
failure('permit client write grant drift',parents+'\nGRANT INSERT ON floor_private.bagged_flight_release_permits_v1 TO authenticated;\n'+inside(patch),'bagged_authority_permit_storage_drift');
const definition=success('capture exact source writer without calling it',parents+'SELECT pg_get_functiondef('+qs(target)+'::regprocedure);');
failure('unknown release body refused',parents+'\n'+definition.replace('AS $function$',()=> 'AS $function$\n-- unknown body')+';\n'+inside(patch),'bagged_authority_definition_drift');
let fixture=read('tests/floorTableControlV3/floor345.currentSchema.sql');fixture=fixture.slice(0,fixture.indexOf('DO $$\nDECLARE c jsonb; r jsonb; again jsonb;'));
const behavior=[
'CREATE FUNCTION fast_bust_test.release(c jsonb,key uuid)RETURNS jsonb LANGUAGE plpgsql AS $$DECLARE r jsonb;BEGIN SET LOCAL ROLE authenticated;r:=public.release_bagged_flight_table_v1((c->>\'table\')::uuid,(c->>\'session\')::uuid,1,\'TEST trusted bag receipt\',1,key);RESET ROLE;RETURN r;END $$;',
'DO $behavior$',
'DECLARE c jsonb; fl uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();key uuid:=gen_random_uuid();fingerprint text;receipt jsonb:=\'{"ok":true,"testOnly":"trusted receipt reader fixture; no release performed"}\';r jsonb;',
'BEGIN',
' c:=fast_bust_test.seed();INSERT INTO auth.users(id)VALUES(fl),(outsider);',
" INSERT INTO public.club_floors(club_id,user_id)VALUES('00000000-0000-0000-0000-000000000010',fl);",
" INSERT INTO public.multi_day_package_release_v1(id,enabled,allowed_club_ids)VALUES(true,true,ARRAY['00000000-0000-0000-0000-000000000010'::uuid]);",
" UPDATE public.tournaments SET phase='flight',flight_label='TEST A'WHERE id=(c->>'tour')::uuid;",
" fingerprint:=jsonb_build_object('table',(c->>'table')::uuid,'session',(c->>'session')::uuid,'revision',1::bigint,'rosterHash','TEST trusted bag receipt','dayVersion',1)::text;",
" PERFORM floor_private.floor_table_v3_save_receipt(fl,'release_bagged_flight_table_v1',key,fingerprint,receipt);",
" PERFORM set_config('request.jwt.claim.sub',fl::text,false);",
' ASSERT fast_bust_test.release(c,key)=receipt;',
" UPDATE public.multi_day_package_release_v1 SET enabled=false WHERE id;",
" BEGIN PERFORM fast_bust_test.release(c,key);RAISE EXCEPTION 'test_expected_gate_refusal';EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='multi_day_package_release_off';END;",
" UPDATE public.multi_day_package_release_v1 SET enabled=true WHERE id;",
" DELETE FROM public.club_floors WHERE user_id=fl;",
" BEGIN PERFORM fast_bust_test.release(c,key);RAISE EXCEPTION 'test_expected_revoke_refusal';EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='bagged_release_actor_or_scope_denied';END;",
" PERFORM set_config('request.jwt.claim.sub',outsider::text,false);",
" BEGIN PERFORM fast_bust_test.release(c,key);RAISE EXCEPTION 'test_expected_outsider_refusal';EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='bagged_release_actor_or_scope_denied';END;",
" INSERT INTO public.club_floors(club_id,user_id)VALUES('00000000-0000-0000-0000-000000000010',fl);PERFORM set_config('request.jwt.claim.sub',fl::text,false);",
" UPDATE public.tournaments SET deleted_at=now()WHERE id=(c->>'tour')::uuid;",
" BEGIN PERFORM fast_bust_test.release(c,key);RAISE EXCEPTION 'test_expected_deleted_refusal';EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='bagged_release_actor_or_scope_denied';END;",
" UPDATE public.tournaments SET deleted_at=NULL WHERE id=(c->>'tour')::uuid;",
" BEGIN UPDATE public.tournament_entries SET status='bagged'WHERE id=(c->>'entry')::uuid;RAISE EXCEPTION 'test_expected_entry_permit_refusal';EXCEPTION WHEN check_violation THEN ASSERT SQLERRM='bagged_release_permit_required';END;",
" BEGIN UPDATE public.tournament_seats SET status='bagged',is_active=false WHERE id=(c->>'seat')::uuid;RAISE EXCEPTION 'test_expected_seat_permit_refusal';EXCEPTION WHEN check_violation THEN ASSERT SQLERRM='bagged_release_permit_required';END;",
" ASSERT(SELECT is_active AND status='active'AND chip_count=1000 FROM public.tournament_seats WHERE id=(c->>'seat')::uuid);",
" ASSERT(SELECT count(*)FROM public.table_operation_receipts WHERE operation_type='release_bagged_flight_table_v1')=1;",
" ASSERT NOT EXISTS(SELECT 1 FROM floor_private.bagged_flight_release_permits_v1);",
'END $behavior$;'].join('\n');
success('protected synthetic receipt reader: current Floor, revoked Floor, foreign actor, disabled gate, deleted tour; raw bagged writes denied',pipeline+'\n'+fixture+'\n'+behavior);
assert.equal(sql(factsSql),facts);unchanged();cases.push('all non-system table facts and original catalog restored');
console.log(JSON.stringify({kind:'OWNED_BAGGED_AUTHORITY_ADMISSION_AND_RECEIPT_READER_ONLY',cases:cases.length,passed:cases,original212213392Unchanged:true,onlyReleaseProsrcChangedByPatch:true,fixturesRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Original392 schema admission and synthetic trusted saved-receipt reading only; no locked-bag release, bag sealing/flight-end writer, actual concurrency, genuine Auth/browser or full64 qualification.'},null,2));
