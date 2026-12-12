import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.VINPOKER_FLOOR_FAST_AUTHORITY_NATIVE,'owned-canonical64i-only');
const root=new URL('../../',import.meta.url),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');
assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'66');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='net'"),'0');
const read=p=>readFileSync(new URL(p,root),'utf8').replace(/\r\n?/g,'\n'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''),original=read('supabase/migrations/20270128000345_floor_operator_fast_bust_v1.sql'),patch=read('supabase/pending-migrations/20261211034052_floor_fast_bust_current_authority_v1.sql'),jit=read('supabase/pending-migrations/20270128000388_floor_roster_v7_avoid_short_query_jit_v1.sql'),pipeline=inside(original)+'\n'+inside(patch)+'\n'+inside(jit),target='public.floor_operator_bust_seat_v1(uuid,uuid,uuid,uuid,uuid,integer,uuid,bigint,uuid,text)',catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY oid)::text)FROM pg_proc p',before=sql(catalogSql),cases=[];
const factsSql="SELECT jsonb_agg(jsonb_build_array(ns.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',ns.nspname,c.relname),false,true,'')))[1]::text)ORDER BY ns.nspname,c.relname)FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE c.relkind IN('r','p')AND ns.nspname NOT LIKE 'pg_%'AND ns.nspname<>'information_schema'",facts=sql(factsSql);
function unchanged(){assert.equal(sql(catalogSql),before);assert.equal(sql("SELECT to_regprocedure('"+target+"')IS NULL"),'t');}
function success(name,s){const r=run('BEGIN;\n'+s+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();cases.push(name);return r.stdout.trim();}
function failure(name,s,message){const r=run('BEGIN;\n'+s+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();cases.push(name);}
assert.doesNotMatch(original,/-- Current authority gates saved receipts after both receipt locks\./);
assert.match(patch,/-- Current authority gates saved receipts after both receipt locks\./);assert.match(patch,/-- Current authority gates writes after business-row locks\./);cases.push('unprotected original refused by admission contract without invoking revoked replay');
const hashQuery="SELECT md5(replace(pg_get_functiondef('"+target+"'::regprocedure),chr(13),''));";
assert.equal(success('protected original345 plus unchanged388 admission',pipeline+'\n'+hashQuery),'89e005bbacf0fed080dfba623b2556f2');
assert.equal(success('authority patch safe repeat',pipeline+'\n'+inside(patch)+'\n'+hashQuery),'89e005bbacf0fed080dfba623b2556f2');
failure('missing writer refused',inside(patch),'floor_fast_authority_missing_writer_or_wrong_operator');
failure('untrusted installer refused',inside(original)+'\nSET LOCAL ROLE authenticated;\n'+inside(patch),'floor_fast_authority_missing_writer_or_wrong_operator');
for(const [name,change]of [['owner','ALTER FUNCTION '+target+' OWNER TO authenticator;'],['ACL','GRANT EXECUTE ON FUNCTION '+target+' TO anon;'],['configuration','ALTER FUNCTION '+target+' SET search_path=public;'],['overload',"CREATE FUNCTION public.floor_operator_bust_seat_v1(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;"]])failure('writer '+name+' drift',inside(original)+'\n'+change+'\n'+inside(patch),'floor_fast_authority_metadata_drift');
const pins=JSON.parse(patch.match(/pins constant jsonb:='(.*)'::jsonb;/)[1].replaceAll("''","'"));
for(const p of pins)failure('dependency '+p.signature+' drift',inside(original)+'\nALTER FUNCTION '+p.signature+' OWNER TO authenticator;\n'+inside(patch),'floor_fast_authority_dependency_drift');
const definition=success('capture original exact writer without invoking it',inside(original)+"SELECT pg_get_functiondef('"+target+"'::regprocedure);");
failure('unknown writer body refused',inside(original)+'\n'+definition.replace('AS $function$',()=> 'AS $function$\n-- unknown body')+';\n'+inside(patch),'floor_fast_authority_definition_drift');
success('only exact fast writer prosrc changes; all other pg_proc records preserved',inside(original)+"CREATE TEMP TABLE protected_before AS SELECT oid,to_jsonb(p) j FROM pg_proc p WHERE oid<>'"+target+"'::regprocedure;\n"+inside(patch)+"DO $$BEGIN ASSERT NOT EXISTS(SELECT 1 FROM protected_before b FULL JOIN(SELECT oid,to_jsonb(p)j FROM pg_proc p WHERE oid<>'"+target+"'::regprocedure)a USING(oid)WHERE a.j IS DISTINCT FROM b.j);END $$;");
failure('dependency ACL drift',inside(original)+'\nGRANT EXECUTE ON FUNCTION floor_private.floor_table_v3_lock_receipt(uuid,text,uuid)TO anon;\n'+inside(patch),'floor_fast_authority_dependency_drift');
failure('dependency configuration drift',inside(original)+'\nALTER FUNCTION public.get_floor_tournament_table_roster_v6(uuid)SET jit=on;\n'+inside(patch),'floor_fast_authority_dependency_drift');
let fixture=read('tests/floorTableControlV3/floor345.currentSchema.sql');const end="SELECT 'FLOOR_FAST_BUST_NATIVE_CASES_PASS' AS result;";assert.equal(fixture.split(end).length,2);fixture=fixture.split(end)[0]+end;
assert.ok(success('original currentSchema writer, retry, roster, chip rollback, tenant and hand/session cases under protected wrapper',pipeline+'\n'+fixture).includes('FLOOR_FAST_BUST_NATIVE_CASES_PASS'));
const setup=fixture.slice(0,fixture.indexOf('DO $$\nDECLARE c jsonb; r jsonb; again jsonb;'));
const authority=[
'DO $test$',
'DECLARE c jsonb; r jsonb; req uuid:=gen_random_uuid(); fl uuid:=gen_random_uuid(); fresh_owner uuid:=gen_random_uuid(); before_count bigint;',
'BEGIN',
' INSERT INTO auth.users(id)VALUES(fl),(fresh_owner);',
" INSERT INTO public.club_floors(club_id,user_id)VALUES('00000000-0000-0000-0000-000000000010',fl);",
' c:=fast_bust_test.seed();',
" PERFORM set_config('request.jwt.claim.sub',fl::text,false);",
' r:=fast_bust_test.invoke(c,req);',
" PERFORM public.floor_table_v3_assert(r->>'outcome'='busted','dedicated Floor can bust');",
' SELECT count(*)INTO before_count FROM public.table_operation_receipts;',
" DELETE FROM public.club_floors WHERE club_id='00000000-0000-0000-0000-000000000010'AND user_id=fl;",
' r:=fast_bust_test.invoke(c,req);',
" PERFORM public.floor_table_v3_assert(r->>'error'='actor_not_allowed','revoked Floor receipt denied');",
" PERFORM public.floor_table_v3_assert((SELECT count(*)=before_count FROM public.table_operation_receipts),'denied replay no receipt mutation');",
' c:=fast_bust_test.seed();req:=gen_random_uuid();r:=fast_bust_test.invoke(c,req);',
" PERFORM public.floor_table_v3_assert(r->>'outcome'='busted','owner successful original');",
" UPDATE public.clubs SET owner_id=fresh_owner WHERE id='00000000-0000-0000-0000-000000000010';",
' r:=fast_bust_test.invoke(c,req);',
" PERFORM public.floor_table_v3_assert(r->>'error'='actor_not_allowed','former owner receipt denied');",
" UPDATE public.clubs SET owner_id='00000000-0000-0000-0000-000000000001' WHERE id='00000000-0000-0000-0000-000000000010';",
' c:=fast_bust_test.seed();req:=gen_random_uuid();r:=fast_bust_test.invoke(c,req);',
" UPDATE public.tournaments SET deleted_at=now()WHERE id=(c->>'tour')::uuid;",
' r:=fast_bust_test.invoke(c,req);',
" PERFORM public.floor_table_v3_assert(r->>'error'='actor_not_allowed','deleted tournament saved receipt denied');",
'END $test$;'].join('\n');
success('protected dedicated Floor revocation, owner transfer and soft-deleted tournament saved-receipt denial',pipeline+'\n'+setup+'\n'+authority);
assert.equal(sql(factsSql),facts);unchanged();cases.push('all non-system table and procedure facts unchanged after rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_PROTECTED_FLOOR345_AND_ORIGINAL388',cases:cases.length,passed:cases,original345And388Unchanged:true,legacy382Preserved:true,authorityPatchSafeRepeat:true,fixturesRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Synthetic native SQL with authenticated SET ROLE; no genuine Auth/browser, actual concurrency, full64 or production qualification.'},null,2));
