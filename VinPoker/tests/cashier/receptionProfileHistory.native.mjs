import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function receptionProfileHistoryAcceptance({rpc,sql,users,club,other,member,proof}){
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const args={p_club_id:club,p_member_id:member};
 const history=(actor=users.reception,extra={})=>rpc(actor,'list_reception_profile_history_v1',{...args,...extra});
 assert.equal((await history()).status,403);proof('unassigned_history_read_denied');
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:true,p_expected_revision:0}));
 const empty=ok(await history());assert.deepEqual(empty.events,[]);assert.equal(empty.has_more,false);assert.equal(empty.next_cursor,null);proof('empty_scoped_history_is_explicit');
 for(let i=0;i<32;i++){
  const baseline=ok(await rpc(users.owner,'get_reception_member_profile_v1',args));
  ok(await rpc(i%2?users.cashier:users.owner,'update_reception_member_profile_v1',{...args,p_request_id:randomUUID(),p_expected_version:baseline.version,p_full_name:'TEST History Guest '+i,p_phone:null,p_cccd:null,p_reason:'TEST History '+i}));
 }
 const first=ok(await history());assert.equal(first.club_id,club);assert.equal(first.member_id,member);assert.equal(first.events.length,30);assert.equal(first.has_more,true);assert.equal(first.events[0].reason,'TEST History 31');assert.equal(first.next_cursor.id,first.events.at(-1).id);proof('history_page_caps_at_thirty_newest_immutable_events');
 const cursor={p_before_created_at:first.next_cursor.created_at,p_before_id:first.next_cursor.id};
 const last=ok(await history(users.reception,cursor));assert.equal(last.events.length,2);assert.equal(last.has_more,false);assert.equal(last.next_cursor,null);assert.equal(new Set([...first.events,...last.events].map(e=>e.id)).size,32);assert.equal(last.events.at(-1).reason,'TEST History 0');proof('second_history_page_has_no_gap_or_duplicate');
 for(const extra of [{p_before_id:first.next_cursor.id},{...cursor,p_before_id:randomUUID()},{...cursor,p_before_created_at:'2000-01-01T00:00:00Z'}])assert.equal((await history(users.reception,extra)).status,400);proof('incomplete_or_unrecognized_history_cursor_rejected');
 assert.equal((await rpc(users.reception,'list_reception_profile_history_v1',{p_club_id:other,p_member_id:member})).status,403);assert.equal((await rpc(users.owner,'list_reception_profile_history_v1',{...args,p_member_id:randomUUID()})).status,404);proof('history_tenant_and_member_scope_fail_closed');
 assert.deepEqual(ok(await history(users.reception,cursor)),last);assert.equal(sql('SELECT count(*) FROM public.member_profile_change_requests'),'32');proof('history_reads_and_cursor_replays_make_no_writes');
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:false,p_expected_revision:1}));assert.equal((await history()).status,403);assert.equal((await history(null)).status,401);proof('current_role_and_authenticated_session_required_for_history');
}
