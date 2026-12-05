import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Owned disposable DB + actual GoTrue/PostgREST only. Never use a live club.
export async function memberHandoffWaitAuthority({rpc,sql,users,club,member,block,proof}){
 const intent=request=>({p_club_id:club,p_member_id:member,p_request_id:request,p_note:'TEST late authority handoff',p_priority:'normal',p_target_shift:'TEST next shift'});
 const observe=()=>sql("SELECT jsonb_build_object('tasks',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.member_handoff_tasks t),'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]') FROM public.member_handoff_events e))::text");
 async function waitForBlock(pid){
  for(let i=0;i<50;i++){
   const count=Number(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND ${pid}=ANY(pg_blocking_pids(pid))`));
   if(count===1)return;assert(count<2,'Unexpected extra waiter in owned fixture');await new Promise(r=>setTimeout(r,100));
  }
  throw Error('Actual RPC never observed blocked by the owned lock');
 }
 const revoke=()=>sql(`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${users.cashier.id}'`);
 const restore=()=>sql(`INSERT INTO public.club_cashiers(club_id,user_id) VALUES('${club}','${users.cashier.id}')`);
 const beforeCreate=observe(),createLock=await block(`SELECT 1 FROM public.club_members WHERE id='${member}' FOR UPDATE`);
 const creating=rpc(users.cashier,'create_member_handoff_v1',intent(randomUUID()));creating.catch(()=>{});
 try{await waitForBlock(createLock.pid);revoke();}finally{await createLock.release();}
 assert.equal((await creating).status,403);assert.equal(observe(),beforeCreate);proof('role_revoked_during_member_lock_wait_denies_create_no_note_or_event');restore();
 const request=randomUUID(),created=await rpc(users.cashier,'create_member_handoff_v1',intent(request));assert.equal(created.status,200);const task=created.data;
 const beforeClaim=observe(),claimLock=await block(`SELECT 1 FROM public.member_handoff_tasks WHERE id='${task.id}' FOR UPDATE`);
 const claiming=rpc(users.cashier,'transition_member_handoff_v1',{p_club_id:club,p_member_id:member,p_task_id:task.id,p_request_id:randomUUID(),p_expected_revision:1,p_action:'claim'});claiming.catch(()=>{});
 try{await waitForBlock(claimLock.pid);revoke();}finally{await claimLock.release();}
 assert.equal((await claiming).status,403);assert.equal(observe(),beforeClaim);proof('role_revoked_during_task_lock_wait_denies_claim_preserves_revision');restore();
 const beforeReplay=observe(),replayLock=await block(`SELECT pg_advisory_xact_lock(hashtextextended('handoff:${users.cashier.id}:${request}',0))`);
 const replaying=rpc(users.cashier,'create_member_handoff_v1',intent(request));replaying.catch(()=>{});
 try{
  await waitForBlock(replayLock.pid);
  const claims=JSON.parse(Buffer.from(users.cashier.token.split('.')[1],'base64url'));
  assert.equal(sql(`DELETE FROM auth.sessions WHERE id='${claims.session_id}' RETURNING id`),claims.session_id);
 }finally{await replayLock.release();}
 const replay=await replaying;assert.equal(replay.status,403);assert.equal(replay.data?.code,'42501');assert.equal(observe(),beforeReplay);proof('session_deleted_during_intent_lock_wait_denies_prior_receipt_replay');
}
