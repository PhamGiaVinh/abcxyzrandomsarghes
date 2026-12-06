import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

/** The owned native harness supplies a real exclusive history-table holder. */
export async function receptionCardHistoryLockWaitAcceptance({rpc,sql,users,club,member,proof,withHistoryLock}){
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const args={p_club_id:club,p_member_id:member};
 const list=user=>rpc(user,'list_reception_member_card_history_v1',args);
 const fingerprint=()=>sql(`SELECT md5(coalesce((SELECT string_agg(to_jsonb(m)::text,'|' ORDER BY id) FROM public.club_members m),''))||'|'||md5(coalesce((SELECT string_agg(to_jsonb(r)::text,'|' ORDER BY id) FROM public.member_card_issuance_requests r),''))`);
 const receipt=ok(await rpc(users.owner,'request_member_card_issuance_v1',{...args,p_request_id:randomUUID(),p_expected_name:'TEST Original',p_expected_card:'CARD-NATIVE-TEST',p_full_name:'TEST Original',p_member_card_id:'CARD-NATIVE-TEST',p_reason:'TEST blocked history read'}));
 assert.equal(ok(await list(users.reception)).events[0].id,receipt.id);
 const waitBlocked=async pid=>{
  for(let i=0;i<50;i++){
   const observed=JSON.parse(sql(`SELECT coalesce(jsonb_agg(jsonb_build_object('readerPid',a.pid,'waitType',a.wait_event_type,'waitEvent',a.wait_event)),'[]'::jsonb) FROM pg_stat_activity a WHERE a.datname=current_database() AND a.query LIKE '%list_reception_member_card_history_v1%' AND ${pid}=ANY(pg_blocking_pids(a.pid))`));
   if(observed.length){assert(observed.every(r=>r.waitType==='Lock'));return {blockerPid:pid,readers:observed};}
   await new Promise(r=>setTimeout(r,100));
  }assert.fail('Actual history RPC must be observed waiting on the owned table lock');
 };
 const denied=r=>{assert.equal(r.status,403,JSON.stringify(r.data));assert.equal(r.data.code,'42501');assert(!JSON.stringify(r.data).includes(receipt.id));};
 let before=fingerprint();
 await withHistoryLock(async({pid,release})=>{
  const pending=list(users.reception),block=await waitBlocked(pid);await release();const r=ok(await pending);assert.equal(r.events[0].id,receipt.id);proof('actual_blocked_history_read_succeeds_after_release_when_authority_unchanged',block);
 });assert.equal(fingerprint(),before);
 await withHistoryLock(async({pid,release})=>{
  const pending=list(users.reception),block=await waitBlocked(pid);
  ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:false,p_expected_revision:1}));
  await release();denied(await pending);proof('reception_role_revoked_during_observed_history_lock_wait_returns403_without_receipt',block);
 });assert.equal(fingerprint(),before);
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:true,p_expected_revision:2}));
 assert.equal(ok(await list(users.reception)).events[0].id,receipt.id);before=fingerprint();
 await withHistoryLock(async({pid,release})=>{
  const pending=list(users.reception),block=await waitBlocked(pid),claims=JSON.parse(Buffer.from(users.reception.token.split('.')[1],'base64url'));
  assert.equal(sql(`SELECT count(*) FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${users.reception.id}'`),'1');sql(`DELETE FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${users.reception.id}'`);
  await release();denied(await pending);proof('actual_auth_session_deleted_during_observed_history_lock_wait_returns403_without_receipt',block);
 });assert.equal(fingerprint(),before);
 assert.equal(ok(await list(users.cashier)).events[0].id,receipt.id);before=fingerprint();
 await withHistoryLock(async({pid,release})=>{
  const pending=list(users.cashier),block=await waitBlocked(pid);sql(`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${users.cashier.id}'`);
  await release();denied(await pending);proof('cashier_membership_removed_during_observed_history_lock_wait_returns403_without_receipt',block);
 });assert.equal(fingerprint(),before);
}
