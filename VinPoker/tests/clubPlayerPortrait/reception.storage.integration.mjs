import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {whileStoragePublicationBlocked} from './reception.storageLock.mjs';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),base=new URL(env.API_URL),database=new URL(env.DB_URL);
for(const url of [base,database])assert.equal(url.hostname,'127.0.0.1','owned loopback fixture required');
const jpeg=readFileSync(new URL('./swatch.jpg',import.meta.url)),results=[];
const sql=query=>execFileSync('psql',[database.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
async function signup(label){
 const response=await fetch(new URL('/auth/v1/signup',base),{method:'POST',headers:{apikey:env.ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:`portrait-${label}-${randomUUID()}@example.test`,password:randomBytes(24).toString('hex')})});
 assert(response.ok,`local signup HTTP ${response.status}`);const session=await response.json();assert(session.user?.id&&session.access_token);const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));assert.equal(sql(`SELECT count(*) FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${session.user.id}'`),'1');return {id:session.user.id,token:session.access_token};
}
function safe(value){let text=String(value??'');for(const secret of [env.ANON_KEY,env.SERVICE_ROLE_KEY,env.DB_URL])if(secret)text=text.replaceAll(secret,'[local-fixture-credential]');return text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[fixture-jwt]').replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi,'[fixture-id]');}
const headers=user=>({apikey:env.ANON_KEY,Authorization:'Bearer '+user.token,'Content-Type':'application/json'});
const club=randomUUID(),member=randomUUID(),upload=randomUUID();let stage='setup';
async function rpc(user,action,expected=null,id=null,consent=true){const response=await fetch(new URL('/rest/v1/rpc/club_player_portrait_v1',base),{method:'POST',headers:headers(user),body:JSON.stringify({p_context:{kind:'member',club,member,expected_member:member,allow_table_display:consent},p_action:action,p_expected:expected,p_upload:id})});const data=await response.json();return {status:response.status,data};}
const imageUrl=id=>new URL('/storage/v1/object/public/club-player-portraits/'+id+'.jpg',base);
async function uploadJpeg(user,id){return fetch(new URL('/storage/v1/object/club-player-portraits/'+id+'.jpg',base),{method:'POST',headers:{...headers(user),'Content-Type':'image/jpeg','x-upsert':'false'},body:jpeg,signal:AbortSignal.timeout(20000)});}
try{
 const owner=await signup('owner'),reception=await signup('reception');
 sql(`INSERT INTO public.clubs(id,owner_id) VALUES('${club}','${owner.id}');INSERT INTO public.club_members VALUES('${member}','${club}','TEST Reception Portrait',NULL);INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${club}','${reception.id}',true,'${owner.id}');`);
 stage='existing_owner_storage_control';assert.equal((await rpc(owner,'prepare',null,upload)).status,200);
 const response=await fetch(new URL('/storage/v1/object/club-player-portraits/'+upload+'.jpg',base),{method:'POST',headers:{...headers(owner),'Content-Type':'image/jpeg','x-upsert':'false'},body:jpeg});assert(response.ok,`owner JPEG upload HTTP ${response.status}`);
 const saved=await rpc(owner,'read');assert.equal(saved.status,200);assert.equal(saved.data.version,upload);assert.equal(new URL(saved.data.url).origin,base.origin);const image=await fetch(saved.data.url);assert.equal(image.status,200);assert.deepEqual(Buffer.from(await image.arrayBuffer()),jpeg);results.push({name:stage,status:'PASS'});
 stage='assigned_reception_reads_exact_member_portrait';const read=await rpc(reception,'read');assert.equal(read.status,200,`assigned Reception must read its club member portrait, HTTP ${read.status}`);assert.equal(read.data.member,member);assert.equal(read.data.version,upload);results.push({name:stage,status:'PASS'});
 stage='assigned_reception_uploads_and_reads_real_jpeg';let next=randomUUID();assert.equal((await rpc(reception,'prepare',upload,next)).status,200);const put=await uploadJpeg(reception,next);assert(put.ok,`Reception JPEG upload HTTP ${put.status}`);const current=await rpc(reception,'read');assert.equal(current.status,200);assert.equal(current.data.version,next);const downloaded=await fetch(current.data.url);assert.equal(downloaded.status,200);assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),jpeg);assert.equal((await fetch(imageUrl(upload))).status,200,'old published thumbnail preserved');results.push({name:stage,status:'PASS'});
 stage='server_requires_display_consent';const noConsent=randomUUID();assert.equal((await rpc(owner,'prepare',next,noConsent,false)).status,400);assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${noConsent}'`),'0');results.push({name:stage,status:'PASS'});
 stage='role_revocation_denies_rpc_and_unpublished_upload';const deniedByRole=randomUUID();assert.equal((await rpc(reception,'prepare',next,deniedByRole)).status,200);sql(`UPDATE public.club_reception_staff SET enabled=false WHERE club_id='${club}' AND user_id='${reception.id}'`);assert.equal((await rpc(reception,'read')).status,403);assert(!(await uploadJpeg(reception,deniedByRole)).ok);assert(!(await fetch(imageUrl(deniedByRole))).ok);assert.equal((await rpc(owner,'read')).data.version,next);results.push({name:stage,status:'PASS'});
 stage='session_revocation_denies_rpc_and_unpublished_upload';sql(`UPDATE public.club_reception_staff SET enabled=true WHERE club_id='${club}' AND user_id='${reception.id}'`);const deniedBySession=randomUUID();assert.equal((await rpc(reception,'prepare',next,deniedBySession)).status,200);const claims=JSON.parse(Buffer.from(reception.token.split('.')[1],'base64url'));sql(`DELETE FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${reception.id}'`);assert.equal((await rpc(reception,'read')).status,403);assert(!(await uploadJpeg(reception,deniedBySession)).ok);assert(!(await fetch(imageUrl(deniedBySession))).ok);assert.equal((await rpc(owner,'read')).data.version,next);results.push({name:stage,status:'PASS'});
 for(const mode of ['control','role','session']){
  stage='actual_storage_member_wait_'+mode;
  const actor=await signup('wait-'+mode),id=randomUUID();
  sql(`INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${club}','${actor.id}',true,'${owner.id}')`);
  assert.equal((await rpc(actor,'prepare',next,id)).status,200);
  const before=sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`);
  const held=await whileStoragePublicationBlocked({database:database.href,member,sql,upload:()=>uploadJpeg(actor,id),revoke:async()=>{
   if(mode==='role')sql(`UPDATE public.club_reception_staff SET enabled=false WHERE club_id='${club}' AND user_id='${actor.id}'`);
   if(mode==='session'){const claims=JSON.parse(Buffer.from(actor.token.split('.')[1],'base64url'));sql(`DELETE FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${actor.id}'`);}
  }});
  if(mode==='control'){assert(held.response.ok,'unchanged role/session must publish after real wait');next=id;assert.equal((await fetch(imageUrl(id))).status,200);}
  else{assert(!held.response.ok,'revoked actor must not publish after real wait');assert(!(await fetch(imageUrl(id))).ok);assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${id}' AND published_at IS NOT NULL`),'0');}
  assert.equal((await rpc(owner,'read')).data.version,next);
  assert.equal(sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`),before);
  results.push({name:stage,status:'PASS',blockingObserved:held.blockingObserved,waitEventType:held.waitEventType});
 }
 stage='pinned_rollback_disables_upload_lease_preserving_thumbnails';const stopped=randomUUID();assert.equal((await rpc(owner,'prepare',next,stopped)).status,200);assert.equal(sql(`SELECT floor_private.club_portrait_session_current_v1('${stopped}')`),'t');const fingerprint=()=>sql("SELECT md5((SELECT string_agg(to_jsonb(v)::text,'|' ORDER BY id) FROM floor_private.club_member_portrait_versions v))||'|'||md5((SELECT string_agg(to_jsonb(m)::text,'|' ORDER BY id) FROM public.club_members m))"),before=fingerprint();sql(readFileSync(new URL('../../supabase/pending-tests/reception_portrait_sessions_v1_revoke_rollback.sql',import.meta.url),'utf8'));assert.equal((await rpc(owner,'read')).status,403);assert.equal(sql(`SELECT floor_private.club_portrait_session_current_v1('${stopped}')`),'f','revoked API stops an existing publication lease');assert.equal(sql("SELECT has_function_privilege('authenticated','floor_private.club_portrait_upload_allowed(text)','EXECUTE')"),'t','Storage policy predicate stays callable and denies through the revoked API guard');stage='rollback_rejects_prepared_upload';assert(!(await uploadJpeg(owner,stopped)).ok);stage='rollback_unpublished_image_not_public';assert(!(await fetch(imageUrl(stopped))).ok);stage='rollback_existing_thumbnail_remains_readable';assert.equal((await fetch(imageUrl(next))).status,200);assert.equal((await fetch(imageUrl(upload))).status,200);assert.equal(fingerprint(),before);results.push({name:stage,status:'PASS'});
}catch(error){results.push({name:stage,status:'FAIL',error:safe(error instanceof Error?error.message:'fixture failed'),stack:safe(error instanceof Error?error.stack:'')});process.exitCode=1;}
finally{
 const diagnosticsErrors=[];let functions=[],probe=[],databaseHealth=null;
 try{functions=JSON.parse(sql("SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'bodyMd5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'authenticatedExecute',has_function_privilege('authenticated',p.oid,'EXECUTE')) ORDER BY n.nspname,p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='floor_private' AND p.proname IN ('club_portrait_staff','club_portrait_session_current_v1','club_portrait_upload_allowed','commit_club_portrait_object')) OR (n.nspname='public' AND p.proname='club_player_portrait_v1')"));}catch(error){diagnosticsErrors.push(safe(error.message));}
 try{probe=JSON.parse(sql("SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM floor_private.reception_storage_probe p"));}catch(error){diagnosticsErrors.push(safe(error.message));}
 if(diagnosticsErrors.length){try{
  const ids=execFileSync('docker',['ps','-aq','--filter','name=supabase_db_reception-portrait-stack'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split(/\s+/).filter(Boolean);databaseHealth=[];
  for(const id of ids){const state=JSON.parse(execFileSync('docker',['inspect','--format','{{json .State}}',id],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));const logResult=spawnSync('docker',['logs','--tail','160',id],{encoding:'utf8',stdio:['ignore','pipe','pipe']});const logs=(logResult.stdout??'')+'\n'+(logResult.stderr??'');databaseHealth.push({status:state.Status,oomKilled:state.OOMKilled,exitCode:state.ExitCode,error:safe(state.Error),events:logs.split(/\r?\n/).filter(line=>/PANIC|FATAL|signal|Failed process|out of memory|recovery|shut.*down|database system.*ready/i.test(line)).slice(-25).map(safe)});}
 }catch(error){diagnosticsErrors.push(safe(error.message));}}
 writeFileSync(process.argv[3],JSON.stringify({scope:'Owned minimal portrait fixture with real GoTrue/PostgREST/Storage; no final app-schema or browser proof.',results,storageDatabaseContext:probe,functions,diagnosticsErrors,databaseHealth},null,2));
 console.log(JSON.stringify({results:results.map(({name,status,error})=>({name,status,error})),diagnosticsErrors,databaseHealth}));
}
