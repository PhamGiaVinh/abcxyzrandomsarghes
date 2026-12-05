import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function memberHandoffPagination({rpc,sql,users,club,other,member,proof}){
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const create=(target,note)=>rpc(users.cashier,'create_member_handoff_v1',{p_club_id:club,p_member_id:target,p_request_id:randomUUID(),p_note:note,p_priority:note.endsWith('0')?'urgent':'normal',p_target_shift:'TEST paginated shift'});
 const ids=[];for(let start=0;start<201;start+=10){const batch=await Promise.all(Array.from({length:Math.min(10,201-start)},(_,i)=>create(member,'TEST page note '+(start+i))));for(const r of batch)ids.push(ok(r).id);}
 const another=randomUUID();sql(`INSERT INTO public.club_members(id,club_id,member_card_id,full_name,source) VALUES('${another}','${club}','PAGED-OTHER','TEST other paged customer','csv')`);ok(await create(another,'TEST excluded customer'));
 const args={p_club_id:club,p_member_id:member};
 const first=ok(await rpc(users.cashier,'list_member_handoffs_v1',args));assert.equal(first.tasks.length,100);assert.equal(first.has_more,true);assert.equal(first.next_cursor.offset,100);assert.match(first.version,/^[a-f0-9]{32}$/);assert.equal(first.next_cursor.member_id,member);proof('first_page_has_bounded_scope_bound_cursor');
 const second=ok(await rpc(users.owner,'list_member_handoffs_v1',{...args,p_cursor:first.next_cursor}));assert.equal(second.tasks.length,100);assert.equal(second.next_cursor.offset,200);
 const third=ok(await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:second.next_cursor}));assert.equal(third.tasks.length,1);assert.equal(third.has_more,false);assert.equal(third.next_cursor,null);
 const all=[...first.tasks,...second.tasks,...third.tasks];assert.equal(new Set(all.map(x=>x.id)).size,201);assert.deepEqual(new Set(all.map(x=>x.id)),new Set(ids));assert(all.every(x=>x.club_id===club&&x.member_id===member));proof('three_pages_cover_201_tasks_without_duplicates_or_other_customer');
 assert.deepEqual(ok(await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:first.next_cursor})),second);proof('same_cursor_retry_returns_same_page_without_write');
 assert.equal((await rpc(users.foreign,'list_member_handoffs_v1',{...args,p_cursor:first.next_cursor})).status,403);
 assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{p_club_id:other,p_member_id:member,p_cursor:first.next_cursor})).status,403);
 assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{p_club_id:club,p_member_id:another,p_cursor:first.next_cursor})).status,400);proof('cursor_cannot_cross_actor_authority_club_or_customer');
 for(const cursor of [{...first.next_cursor,offset:-1},{...first.next_cursor,offset:1},{...first.next_cursor,version:'bad'}])assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:cursor})).status,400);proof('malformed_or_unaligned_cursor_rejected');
 ok(await create(another,'TEST unrelated next shift task'));assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:first.next_cursor})).status,200);proof('other_customer_change_does_not_invalidate_this_list');
 const task=first.tasks[0];ok(await rpc(users.cashier,'transition_member_handoff_v1',{p_club_id:club,p_member_id:member,p_task_id:task.id,p_request_id:randomUUID(),p_expected_revision:1,p_action:'claim'}));
 assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:first.next_cursor})).status,409);proof('task_revision_change_rejects_old_list_cursor');
 const refreshed=ok(await rpc(users.cashier,'list_member_handoffs_v1',args));ok(await create(member,'TEST newly arrived handoff'));assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:refreshed.next_cursor})).status,409);proof('new_task_rejects_old_list_cursor');
 const latest=ok(await rpc(users.cashier,'list_member_handoffs_v1',args));sql(`DELETE FROM public.club_cashiers WHERE club_id='${club}' AND user_id='${users.cashier.id}'`);assert.equal((await rpc(users.cashier,'list_member_handoffs_v1',{...args,p_cursor:latest.next_cursor})).status,403);proof('revoked_staff_cannot_load_next_page');
}
