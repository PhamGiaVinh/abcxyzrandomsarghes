import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
assert.equal(process.env.VINPOKER_MEDIA_NATIVE,'owned-canonical64i-only');
const root=fileURLToPath(new URL('../../',import.meta.url)),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'35');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''),parent=inside(read('supabase/migrations/20270128000156_active_group_membership_scope_v1.sql'))+'\n'+inside(read('supabase/migrations/20270128000207_private_chat_attachment_bucket_v1.sql')),guard=inside(read('supabase/pending-migrations/20270128000370_club_media_storage_gallery_v1.sql')),fixture=read('tests/payroll/capturedPayrollClub.fixture.sql'),catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',catalogBefore=sql(catalogSql),factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,factsBefore=sql(factsSql),cases=[],pass=name=>cases.push(name);
function unchanged(){assert.equal(sql(catalogSql),catalogBefore);assert.equal(sql("SELECT to_regprocedure('floor_private.club_media_storage_path_v1(text,text,boolean)')IS NULL"),'t');}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
const bucket="INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)VALUES('tournament-photos','tournament-photos',true,5242880,ARRAY['image/*']);";
failure('original370 refuses missing207 Storage policies',guard,'club_media_storage_policy_drift');
failure('original207 refuses missing156 active-member helper',inside(read('supabase/migrations/20270128000207_private_chat_attachment_bucket_v1.sql')),'private_chat207_dependency_drift_or_collision');
failure('original370 refuses omitted baseline bucket',parent+'\n'+guard,'club_media_gallery_bucket_drift');
success('unchanged156207 and synthetic baseline bucket admit unchanged370',parent+'\n'+bucket+'\n'+guard);
failure('original370 refuses policy drift',parent+'\n'+bucket+"\nALTER POLICY \"Private chat attachment read v1\" ON storage.objects USING(false);\n"+guard,'club_media_storage_policy_drift');
failure('original370 refuses private gallery bucket',parent+'\n'+bucket+"\nUPDATE storage.buckets SET public=false WHERE id='tournament-photos';\n"+guard,'club_media_gallery_bucket_drift');
failure('original370 refuses size drift',parent+'\n'+bucket+"\nUPDATE storage.buckets SET file_size_limit=10485760 WHERE id='tournament-photos';\n"+guard,'club_media_gallery_bucket_drift');
failure('original370 refuses MIME drift',parent+'\n'+bucket+"\nUPDATE storage.buckets SET allowed_mime_types=ARRAY['image/png'] WHERE id='tournament-photos';\n"+guard,'club_media_gallery_bucket_drift');
failure('original370 refuses repeat installation',parent+'\n'+bucket+'\n'+guard+'\n'+guard,'club_media_storage_target_present');
const behavior=[
"INSERT INTO public.club_media(club_id,user_id,granted_by)VALUES('cb363000-0000-4000-8000-000000000001','ab363000-0000-4000-8000-000000000003','ab363000-0000-4000-8000-000000000001');",
"INSERT INTO public.chat_groups(id,name,created_by,is_public)VALUES('ae370000-0000-4000-8000-000000000001','Native media ancestry TEST','ab363000-0000-4000-8000-000000000001',false);",
"INSERT INTO public.chat_group_members(group_id,user_id)VALUES('ae370000-0000-4000-8000-000000000001','ab363000-0000-4000-8000-000000000003');",
"SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL request.jwt.claim.sub='ab363000-0000-4000-8000-000000000003';SET LOCAL ROLE authenticated;",
"SELECT public.publish_club_media_post_v1('cb363000-0000-4000-8000-000000000001','ae370000-0000-4000-8000-000000000002','Native post TEST','Scoped body',ARRAY[]::text[]);",
"INSERT INTO storage.objects(bucket_id,name,metadata)VALUES('club-media-posts','cb363000-0000-4000-8000-000000000001/ae370000-0000-4000-8000-000000000003/ae370000-0000-4000-8000-000000000004.jpg','{\"mimetype\":\"image/jpeg\",\"size\":100}');",
"INSERT INTO storage.objects(bucket_id,name,metadata)VALUES('chat-private-v1','ab363000-0000-4000-8000-000000000003/groups/ae370000-0000-4000-8000-000000000001/file.jpg','{\"mimetype\":\"image/jpeg\",\"size\":100}');",
"DO $scoped$BEGIN",
" ASSERT(SELECT count(*)=1 FROM storage.objects WHERE bucket_id='chat-private-v1');",
" BEGIN INSERT INTO storage.objects(bucket_id,name)VALUES('club-media-posts','cb363000-0000-4000-8000-000000000002/ae370000-0000-4000-8000-000000000003/ae370000-0000-4000-8000-000000000004.jpg');RAISE EXCEPTION 'foreign club storage write accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;",
" BEGIN INSERT INTO storage.objects(bucket_id,name)VALUES('club-media-posts','../image.jpg');RAISE EXCEPTION 'malformed storage write accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;",
"END $scoped$;RESET ROLE;",
"UPDATE public.chat_groups SET deleted_at=clock_timestamp()WHERE id='ae370000-0000-4000-8000-000000000001';",
"DELETE FROM public.club_media WHERE club_id='cb363000-0000-4000-8000-000000000001'AND user_id='ab363000-0000-4000-8000-000000000003';",
"SET LOCAL ROLE authenticated;",
"DO $revoked$BEGIN",
" ASSERT(SELECT count(*)=0 FROM storage.objects WHERE bucket_id='chat-private-v1');",
" BEGIN INSERT INTO storage.objects(bucket_id,name)VALUES('club-media-posts','cb363000-0000-4000-8000-000000000001/ae370000-0000-4000-8000-000000000005/ae370000-0000-4000-8000-000000000006.jpg');RAISE EXCEPTION 'revoked Media storage write accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;",
"END $revoked$;RESET ROLE;"
].join('\n');
success('scoped Media paths, foreign/malformed denial, revocation and deleted-group attachment denial',parent+'\n'+bucket+'\n'+guard+'\n'+fixture+'\n'+behavior);
assert.equal(sql(factsSql),factsBefore);pass('all table facts unchanged after complete fixture rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_ORIGINAL156207_AND370_ANCESTRY',cases:cases.length,passed:cases,originalSourcesUnchanged:true,fixtureBucketExplicitlySynthetic:true,baselineBucketWasAbsent:true,mediaScopeAndRevocationVerified:true,deletedGroupAttachmentDenied:true,fixturesRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Rollback-only native SQL claims/path helpers; not Storage HTTP upload, gallery publication/concurrency, genuine Auth/browser or final64 qualification.'},null,2));
