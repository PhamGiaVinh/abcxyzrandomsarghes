import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Called only by an owned disposable DB harness with actual Auth-issued sessions.
// rpc must use the real Data API; SQL is an independent post-commit observer.
export async function runCardIssuanceNative({rpc,sql,auth,users,club,other,member}) {
 const results=[];
 const pass=name=>results.push({name,status:'PASS'});
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const intent={p_club_id:club,p_member_id:member,p_request_id:randomUUID(),p_expected_name:'TEST Original',p_expected_card:'CARD-NATIVE-TEST',p_full_name:'TEST Issued',p_member_card_id:'CARD-NATIVE-TEST',p_reason:'TEST replacement'};
 const name='request_member_card_issuance_v1';
 const denied=await rpc(users.foreign,name,intent);assert.equal(denied.status,403,JSON.stringify(denied.data));pass('foreign_club_actor_denied');
 const pair=await Promise.all([rpc(users.cashier,name,intent),rpc(users.cashier,name,intent)]);
 const first=ok(pair[0]);assert.deepEqual(ok(pair[1]),first);
 assert.equal(first.member.full_name,'TEST Issued');assert.equal(first.state,'print_requested');
 assert.equal(first.actor_id,users.cashier.id);assert.equal(first.member.id,member);assert.equal(first.club_id,club);
 assert.equal(sql(`SELECT count(*) FROM public.member_card_issuance_requests WHERE actor_id='${users.cashier.id}' AND request_id='${intent.p_request_id}'`),'1');
 assert.equal(sql(`SELECT full_name FROM public.club_members WHERE id='${member}'`),'TEST Issued');pass('concurrent_same_intent_one_atomic_member_and_receipt');
 assert.deepEqual(ok(await rpc(users.cashier,name,intent)),first);pass('retry_returns_original_snapshot_without_second_write');
 const changed=await rpc(users.cashier,name,{...intent,p_full_name:'MUST NOT CHANGE'});assert.equal(changed.status,409);pass('same_request_different_payload_rejected');
 const get={p_club_id:club,p_request_id:intent.p_request_id};
 assert.deepEqual(ok(await rpc(users.cashier,'get_member_card_issuance_v1',get)),first);pass('read_only_lost_ack_receipt');
 const stale=await rpc(users.owner,name,{...intent,p_request_id:randomUUID(),p_full_name:'STALE MUST NOT SAVE'});assert.equal(stale.status,409);pass('second_operator_stale_identity_rejected');
 const wrong=await rpc(users.cashier,name,{...intent,p_club_id:other,p_request_id:randomUUID()});assert.equal(wrong.status,403);pass('wrong_club_intent_denied');
 const collision=await rpc(users.cashier,name,{...intent,p_request_id:randomUUID(),p_expected_name:'TEST Issued',p_full_name:'MUST ROLL BACK',p_member_card_id:'CARD-NATIVE-DUPLICATE'});assert.equal(collision.status,409);
 assert.equal(sql(`SELECT count(*) FROM public.member_card_issuance_requests WHERE club_id='${club}'`),'1');assert.equal(sql(`SELECT full_name||'|'||member_card_id FROM public.club_members WHERE id='${member}'`),'TEST Issued|CARD-NATIVE-TEST');pass('unique_card_failure_rolls_back_member_and_history');
 const list=ok(await rpc(users.owner,'list_member_card_issuances_v1',{p_club_id:club}));assert.equal(list.length,1);assert.deepEqual(list[0],first);pass('owner_history_has_same_immutable_snapshot');
 assert.equal((await rpc(users.foreign,'list_member_card_issuances_v1',{p_club_id:club})).status,403);pass('history_does_not_cross_clubs');
 assert.equal((await rpc(null,name,intent)).status,401);pass('anonymous_cannot_request_issuance');
 assert.equal((await rpc(users.cashier,name,{...intent,p_request_id:randomUUID(),p_full_name:'   '})).status,400);pass('empty_identity_rejected');
 assert.equal(sql("SELECT has_table_privilege('authenticated','public.member_card_issuance_requests','UPDATE') OR has_table_privilege('authenticated','public.member_card_issuance_requests','DELETE') OR has_table_privilege('authenticated','public.member_card_issuance_requests','INSERT')"),'f');pass('client_cannot_mutate_snapshot_table');
 sql(`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${users.cashier.id}'`);
 assert.equal((await rpc(users.cashier,'get_member_card_issuance_v1',get)).status,403);
 sql(`INSERT INTO public.club_cashiers(club_id,user_id) VALUES('${club}','${users.cashier.id}')`);pass('removed_club_role_cannot_recover_old_receipt');
 const cancelName='cancel_member_card_issuance_v1',cancelArgs={p_club_id:club,p_member_id:member,p_request_id:randomUUID()};
 const cancelled=ok(await rpc(users.cashier,cancelName,cancelArgs));assert.equal(cancelled.state,'cancelled');
 assert.deepEqual(ok(await rpc(users.cashier,name,{...intent,p_request_id:cancelArgs.p_request_id,p_expected_name:'TEST Issued',p_full_name:'CANCELLED MUST NOT APPLY'})),cancelled);
 assert.equal(sql(`SELECT full_name FROM public.club_members WHERE id='${member}'`),'TEST Issued');pass('cancel_tombstone_prevents_late_request_from_reopening');
 assert.deepEqual(ok(await rpc(users.cashier,cancelName,{...get,p_member_id:member})),first);pass('cancel_after_commit_returns_original_receipt_without_undo');
 const raceId=randomUUID(),race=await Promise.all([rpc(users.cashier,name,{...intent,p_request_id:raceId,p_expected_name:'TEST Issued',p_full_name:'TEST Race'}),rpc(users.cashier,cancelName,{...cancelArgs,p_request_id:raceId})]);
 assert.deepEqual(ok(race[0]),ok(race[1]));assert(['cancelled','print_requested'].includes(race[0].data.state));
 assert.equal(sql(`SELECT count(*) FROM public.member_card_issuance_requests WHERE actor_id='${users.cashier.id}' AND request_id='${raceId}'`),'1');pass('concurrent_cancel_and_send_have_one_canonical_outcome');
 assert.equal((await rpc(users.foreign,cancelName,cancelArgs)).status,403);pass('foreign_actor_cannot_cancel_request');
 assert.equal((await auth('/logout?scope=local',{},users.cashier.token)).status,204);
 for(const [fn,args] of [[name,intent],['get_member_card_issuance_v1',get],['list_member_card_issuances_v1',{p_club_id:club}],[cancelName,cancelArgs]])assert.equal((await rpc(users.cashier,fn,args)).status,403);
 assert.equal(ok(await rpc(users.owner,'list_member_card_issuances_v1',{p_club_id:club})).length,3);pass('revoked_exact_session_denied_all_four_rpcs_owner_unchanged');
 return results;
}
