import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

/** Own TEST harness supplies a real held member-row transaction and blocker PID. */
export async function receptionProfileLockWaitAcceptance({rpc,sql,users,club,member,proof,withMemberLock}){
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const args={p_club_id:club,p_member_id:member};
 const fingerprint=()=>sql(`SELECT md5(to_jsonb(m)::text)||'|'||(SELECT count(*) FROM public.member_profile_change_requests) FROM public.club_members m WHERE m.club_id='${club}' AND m.id='${member}'`);
 const waitBlocked=async pid=>{
  let observed=false;for(let i=0;i<50;i++){
   if(sql(`SELECT count(*) FROM pg_stat_activity a WHERE a.datname=current_database() AND ${pid}=ANY(pg_blocking_pids(a.pid))`)!=='0'){observed=true;break;}
   await new Promise(r=>setTimeout(r,100));
  }assert(observed,'Actual RPC must be blocked by the owned member-row holder');
 };
 const write=async()=>{
  const current=ok(await rpc(users.reception,'get_reception_member_profile_v1',args));
  return {...args,p_request_id:randomUUID(),p_expected_version:current.version,p_full_name:'TEST MUST NOT COMMIT',p_phone:null,p_cccd:null,p_reason:'TEST delayed authority check'};
 };
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:true,p_expected_revision:0}));
 let intent=await write(),before=fingerprint();
 await withMemberLock(async({pid,release})=>{
  const pending=rpc(users.reception,'update_reception_member_profile_v1',intent);await waitBlocked(pid);
  ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:false,p_expected_revision:1}));
  await release();assert.equal((await pending).status,403);
 });assert.equal(fingerprint(),before);proof('role_revoked_during_actual_member_lock_wait_prevents_profile_and_audit_write');
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:true,p_expected_revision:2}));
 intent=await write();before=fingerprint();
 await withMemberLock(async({pid,release})=>{
  const pending=rpc(users.reception,'update_reception_member_profile_v1',intent);await waitBlocked(pid);
  sql(`DELETE FROM auth.sessions WHERE user_id='${users.reception.id}'`);await release();assert.equal((await pending).status,403);
 });assert.equal(fingerprint(),before);proof('actual_auth_session_deleted_during_member_lock_wait_prevents_profile_and_audit_write');
 before=fingerprint();
 await withMemberLock(async({pid,release})=>{
  const pending=rpc(users.cashier,'get_reception_member_profile_v1',args);await waitBlocked(pid);
  sql(`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${users.cashier.id}'`);await release();assert.equal((await pending).status,403);
 });assert.equal(fingerprint(),before);proof('scoped_profile_read_rechecks_current_club_role_after_member_lock_wait');
}
