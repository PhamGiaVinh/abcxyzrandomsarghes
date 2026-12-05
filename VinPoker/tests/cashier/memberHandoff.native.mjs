import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Only the owned disposable native harness supplies these actual Auth actors.
export async function memberHandoffAcceptance({rpc,sql,users,club,other,member,proof}){
 const request=randomUUID();
 const intent={p_club_id:club,p_member_id:member,p_request_id:request,p_note:'Khách TEST cần hỗ trợ hồ sơ ở ca sau',p_priority:'urgent',p_target_shift:'Ca sáng TEST'};
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const task=ok(await rpc(users.cashier,'create_member_handoff_v1',intent));
 assert.equal(task.member_id,member);assert.equal(task.club_id,club);assert.equal(task.status,'open');assert.equal(task.priority,'urgent');assert.equal(task.created_by,users.cashier.id);assert.equal(task.revision,1);proof('cashier_creates_customer_scoped_task');
 assert.deepEqual(ok(await rpc(users.cashier,'create_member_handoff_v1',intent)),task);assert.equal(sql('SELECT count(*) FROM public.member_handoff_events'),'1');proof('create_retry_same_receipt_no_duplicate');
 assert.deepEqual(ok(await rpc(users.cashier,'get_member_handoff_request_v1',{p_club_id:club,p_member_id:member,p_request_id:request})),task);assert.equal(ok(await rpc(users.owner,'get_member_handoff_request_v1',{p_club_id:club,p_member_id:member,p_request_id:request})),null);proof('lost_ack_read_recovers_only_own_request');
 const collision=await rpc(users.cashier,'create_member_handoff_v1',{...intent,p_note:'Changed'});assert.equal(collision.status,409);proof('changed_payload_same_request_conflicts');
 for(const actor of [users.foreign,null])assert.equal((await rpc(actor,'list_member_handoffs_v1',{p_club_id:club,p_member_id:member})).status,actor?403:401);
 assert.equal((await rpc(users.cashier,'create_member_handoff_v1',{...intent,p_request_id:randomUUID(),p_club_id:other})).status,403);proof('foreign_and_anonymous_cannot_read_or_write');
 const list=ok(await rpc(users.owner,'list_member_handoffs_v1',{p_club_id:club,p_member_id:member}));assert.equal(list.tasks.length,1);assert.equal(list.tasks[0].id,task.id);assert.equal(list.has_more,false);proof('next_authorized_staff_reads_persisted_handoff');
 const change=(actor,action,revision,req=randomUUID())=>rpc(actor,'transition_member_handoff_v1',{p_club_id:club,p_member_id:member,p_task_id:task.id,p_request_id:req,p_expected_revision:revision,p_action:action});
 const claimRequest=randomUUID();const claims=await Promise.all([change(users.cashier,'claim',1,claimRequest),change(users.owner,'claim',1)]);assert.equal(claims.filter(x=>x.status===200).length,1);assert.equal(claims.filter(x=>x.status===409).length,1);const claimed=claims.find(x=>x.status===200).data;assert.equal(claimed.revision,2);assert.equal(claimed.status,'in_progress');proof('two_staff_claim_one_winner');
 const winner=claimed.assigned_to===users.cashier.id?users.cashier:users.owner,loser=winner===users.cashier?users.owner:users.cashier;
 assert.equal((await change(loser,'complete',2)).status,403);const done=ok(await change(winner,'complete',2));assert.equal(done.status,'done');assert.equal(done.revision,3);assert.equal(sql('SELECT count(*) FROM public.member_handoff_events'),'3');proof('only_assignee_completes_and_audit_is_append_only');
 assert.equal((await change(winner,'release',2)).status,409);proof('stale_revision_cannot_overwrite_completion');
 assert.equal((await rpc(winner,'transition_member_handoff_v1',{p_club_id:club,p_member_id:randomUUID(),p_task_id:task.id,p_request_id:randomUUID(),p_expected_revision:3,p_action:'claim'})).status,404);proof('same_club_wrong_customer_cannot_change_task');
 const history=ok(await rpc(users.owner,'list_member_handoffs_v1',{p_club_id:club,p_member_id:member}));assert.deepEqual(history.tasks[0].history.map(x=>x.revision),[1,2,3]);assert.equal(sql("SELECT has_table_privilege('authenticated','public.member_handoff_events','UPDATE') OR has_table_privilege('authenticated','public.member_handoff_tasks','DELETE')"),'f');proof('receiver_reads_ordered_history_no_direct_mutation_grant');
 const second=ok(await rpc(users.owner,'create_member_handoff_v1',{...intent,p_request_id:randomUUID(),p_note:'TEST second shift task'}));
 const secondChange=(action,revision,request=randomUUID())=>rpc(users.owner,'transition_member_handoff_v1',{p_club_id:club,p_member_id:member,p_task_id:second.id,p_request_id:request,p_expected_revision:revision,p_action:action});
 ok(await secondChange('claim',1));const releaseRequest=randomUUID(),released=ok(await secondChange('release',2,releaseRequest));assert.equal(released.status,'open');assert.equal(released.assigned_to,null);assert.equal(released.revision,3);assert.deepEqual(ok(await secondChange('release',2,releaseRequest)),released);proof('release_to_next_shift_and_retry_preserves_one_event');
 const before=sql('SELECT count(*) FROM public.member_handoff_events');sql(`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${users.cashier.id}'`);assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{p_club_id:club,p_member_id:member})).status,403);assert.equal(sql('SELECT count(*) FROM public.member_handoff_events'),before);proof('revoked_staff_cannot_read_history');
 const claimsOwner=JSON.parse(Buffer.from(users.owner.token.split('.')[1],'base64url'));sql(`DELETE FROM auth.sessions WHERE id='${claimsOwner.session_id}'`);assert.equal((await rpc(users.owner,'list_member_handoffs_v1',{p_club_id:club,p_member_id:member})).status,403);proof('deleted_real_auth_session_cannot_read_history');
}
