import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {whilePortraitRequestBlocked} from './reception.storageLock.mjs';

// Real managed users/HTTP/Storage from the owned acceptance fixture, no mocks.
export async function verifyPortraitCancellation({database,owner,reception,outsider,club,member,otherMember,otherClub,otherClubMember,expected,originalUpload,cancelled,sql,rpc,cancel,receiptRead,uploadJpeg,imageUrl,versionsFingerprint,signup,login,onStage,proof}){
 let name='cancel_duplicate_keeps_original_marker_and_receipt';onStage(name);
 const beforeDuplicate=versionsFingerprint(),first=await receiptRead(owner,cancelled),again=await cancel(owner,cancelled,expected);
 assert.equal(again.status,200);assert.equal(again.data.state,'cancelled');assert.equal(typeof again.data.cancelled_at,'string');assert(Number.isFinite(Date.parse(again.data.cancelled_at)));assert.equal(again.data.cancelled_at,first.data.cancelled_at);assert.equal(versionsFingerprint(),beforeDuplicate);proof(name);

 name='cancel_unknown_nonce_tombstone_survives_late_prepare';onStage(name);
 const missing=randomUUID();assert.equal((await receiptRead(owner,missing)).data,null);
 const tombstone=await cancel(owner,missing,expected);assert.equal(tombstone.status,200);assert.equal(tombstone.data.state,'cancelled');assert.equal(tombstone.data.id,missing);
 assert.equal((await rpc(owner,'prepare',expected,missing)).status,200,'legacy prepare may acknowledge the same inert reservation');
 assert.equal((await receiptRead(owner,missing)).data.state,'cancelled');assert(!(await uploadJpeg(owner,missing)).ok);assert(!(await fetch(imageUrl(missing))).ok);
 assert.equal((await rpc(owner,'read')).data.version,expected);proof(name);

 name='cancelled_marker_check_rejects_publication_even_by_database_writer';onStage(name);
 assert.throws(()=>sql(`UPDATE floor_private.club_member_portrait_versions SET published_at=clock_timestamp() WHERE id='${missing}'`),/club_member_portrait_cancellation_state_v1/);
 assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${missing}' AND cancelled_at IS NOT NULL AND published_at IS NULL AND NOT is_current`),'1');proof(name);

 name='cancel_published_historical_photo_returns_published_unchanged';onStage(name);
 const beforePublished=versionsFingerprint(),published=await cancel(owner,originalUpload,null);assert.equal(published.status,200);assert.equal(published.data.state,'published');assert.equal(published.data.cancelled_at,null);assert.equal(published.data.url,imageUrl(originalUpload).href);assert.equal(versionsFingerprint(),beforePublished);assert.equal((await fetch(imageUrl(originalUpload))).status,200);assert.equal((await rpc(owner,'read')).data.version,expected);proof(name);

 name='cancel_wrong_actor_member_club_baseline_and_anon_denied';onStage(name);
 const protectedId=randomUUID();assert.equal((await rpc(owner,'prepare',expected,protectedId)).status,200);const beforeDenied=versionsFingerprint();
 for(const [user,id,baseline,c,m] of [[reception,protectedId,expected,club,member],[outsider,protectedId,expected,club,member],[owner,protectedId,null,club,member],[owner,protectedId,expected,club,otherMember],[owner,protectedId,expected,otherClub,otherClubMember],[owner,protectedId,expected,otherClub,member]])assert.equal((await cancel(user,id,baseline,c,m)).status,403);
 assert.equal((await cancel(null,protectedId,expected)).status,401);assert.equal((await cancel(owner,null,expected)).status,400);
 const invalidBaseline=randomUUID();assert.equal((await cancel(owner,invalidBaseline,originalUpload,club,otherMember)).status,400);assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${invalidBaseline}'`),'0');assert.equal(versionsFingerprint(),beforeDenied);proof(name);

 name='cancel_current_role_and_session_removal_deny_without_marker_changes';onStage(name);
 const actor=await signup('cancel-revoked'),id=randomUUID();sql(`INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${club}','${actor.id}',true,'${owner.id}')`);assert.equal((await rpc(actor,'prepare',expected,id)).status,200);const beforeRevoked=versionsFingerprint();
 sql(`UPDATE public.club_reception_staff SET enabled=false WHERE club_id='${club}' AND user_id='${actor.id}'`);assert.equal((await cancel(actor,id,expected)).status,403);assert.equal(versionsFingerprint(),beforeRevoked);
 sql(`UPDATE public.club_reception_staff SET enabled=true WHERE club_id='${club}' AND user_id='${actor.id}'`);const claims=JSON.parse(Buffer.from(actor.token.split('.')[1],'base64url'));sql(`DELETE FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${actor.id}'`);assert.equal((await cancel(actor,id,expected)).status,403);assert.equal(versionsFingerprint(),beforeRevoked);proof(name);

 name='cancel_from_new_real_session_stops_original_still_valid_session_upload';onStage(name);
 const fromOldSession=randomUUID();assert.equal((await rpc(owner,'prepare',expected,fromOldSession)).status,200);
 const nextSession=await login(owner),oldClaims=JSON.parse(Buffer.from(owner.token.split('.')[1],'base64url')),newClaims=JSON.parse(Buffer.from(nextSession.token.split('.')[1],'base64url'));
 assert.notEqual(newClaims.session_id,oldClaims.session_id);assert.equal((await receiptRead(nextSession,fromOldSession)).data.can_retry,false);
 assert.equal((await cancel(nextSession,fromOldSession,expected)).status,200);assert.equal((await receiptRead(nextSession,fromOldSession)).data.state,'cancelled');
 assert.equal(sql(`SELECT count(*) FROM auth.sessions WHERE id='${oldClaims.session_id}' AND user_id='${owner.id}'`),'1');
 assert(!(await uploadJpeg(owner,fromOldSession)).ok);assert(!(await fetch(imageUrl(fromOldSession))).ok);assert.equal((await rpc(owner,'read')).data.version,expected);proof(name);

 for(const mode of ['control','role','session','endpoint','receipt','photo_api']){
  name='cancel_real_member_wait_'+mode;onStage(name);const actor=await signup('cancel-wait-'+mode),id=randomUUID();
  sql(`INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${club}','${actor.id}',true,'${owner.id}')`);assert.equal((await rpc(actor,'prepare',expected,id)).status,200);
  const beforeWait=versionsFingerprint(),memberBeforeWait=sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`);
  const held=await whilePortraitRequestBlocked({database,member,sql,upload:()=>cancel(actor,id,expected),revoke:async()=>{
   if(mode==='role')sql(`UPDATE public.club_reception_staff SET enabled=false WHERE club_id='${club}' AND user_id='${actor.id}'`);
   if(mode==='session'){const claims=JSON.parse(Buffer.from(actor.token.split('.')[1],'base64url'));sql(`DELETE FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${actor.id}'`);}
   if(mode==='endpoint')sql('REVOKE ALL ON FUNCTION public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) FROM authenticated');
   if(mode==='receipt')sql('REVOKE ALL ON FUNCTION public.reception_portrait_receipt_v1(uuid,uuid,uuid) FROM authenticated');
   if(mode==='photo_api')sql('REVOKE ALL ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid) FROM authenticated');
  }});
  assert.equal(held.response.status,mode==='control'?200:403);
  if(mode==='control')assert.equal(held.response.data.state,'cancelled');else{assert.equal(held.response.data.code,'42501');assert.equal(versionsFingerprint(),beforeWait);}
  assert.equal(sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`),memberBeforeWait);
  // TEST-only restore of the same declared grant after each isolated revoke.
  if(mode==='endpoint')sql('GRANT EXECUTE ON FUNCTION public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) TO authenticated');
  if(mode==='receipt')sql('GRANT EXECUTE ON FUNCTION public.reception_portrait_receipt_v1(uuid,uuid,uuid) TO authenticated');
  if(mode==='photo_api')sql('GRANT EXECUTE ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid) TO authenticated');
  proof(name,{blockingObserved:held.blockingObserved,waitEventType:held.waitEventType});
 }

 const observeSecondWaiter=async holderPid=>{
  const deadline=Date.now()+10000;while(Date.now()<deadline){
   const count=Number(sql(`WITH RECURSIVE waits AS (SELECT pid,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE wait_event_type='Lock'),reachable(pid) AS (SELECT pid FROM waits WHERE ${holderPid}=ANY(blockers) UNION SELECT w.pid FROM waits w JOIN reachable r ON r.pid=ANY(w.blockers)) SELECT count(*) FROM reachable`));
   if(count>=2)return count;await new Promise(resolve=>setTimeout(resolve,30));
  }throw Error('both real requests must be observed waiting behind the member holder');
 };
 for(const first of ['cancel','publication']){
  name='cancel_publication_real_queue_'+first+'_wins';onStage(name);const id=randomUUID();assert.equal((await rpc(owner,'prepare',expected,id)).status,200);
  const memberBeforeRace=sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`);let secondary,observed=0,held;
  try{held=await whilePortraitRequestBlocked({database,member,sql,upload:()=>first==='cancel'?cancel(owner,id,expected):uploadJpeg(owner,id),revoke:async({holderPid})=>{
   secondary=(first==='cancel'?uploadJpeg(owner,id):cancel(owner,id,expected)).then(response=>({response}),error=>({error}));observed=await observeSecondWaiter(holderPid);
  }});}finally{if(secondary)await secondary;}
  const other=await secondary;if(other.error)throw other.error;
  if(first==='cancel'){
   assert.equal(held.response.status,200);assert.equal(held.response.data.state,'cancelled');assert(!other.response.ok);assert(!(await fetch(imageUrl(id))).ok);assert.equal((await rpc(owner,'read')).data.version,expected);
   assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${id}' AND cancelled_at IS NOT NULL AND published_at IS NULL AND NOT is_current`),'1');
  }else{
   assert(held.response.ok);assert.equal(other.response.status,200);assert.equal(other.response.data.state,'published');assert.equal(other.response.data.cancelled_at,null);assert.equal((await fetch(imageUrl(id))).status,200);assert.equal((await fetch(imageUrl(expected))).status,200);expected=id;
   assert.equal((await rpc(owner,'read')).data.version,id);assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${id}' AND cancelled_at IS NULL AND published_at IS NOT NULL AND is_current`),'1');
  }
  assert.equal(sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`),memberBeforeRace);proof(name,{blockingObserved:held.blockingObserved,reachableWaitingRequests:observed,ordering:first+' queued before '+(first==='cancel'?'publication':'cancellation')});
 }
 return expected;
}
