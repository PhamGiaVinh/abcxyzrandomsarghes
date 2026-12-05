import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function receptionProfileAcceptance({rpc,sql,users,club,other,member,proof}){
 const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const get=()=>rpc(users.reception,'get_reception_member_profile_v1',{p_club_id:club,p_member_id:member});
 assert.equal((await get()).status,403);proof('unassigned_account_cannot_read_member_profile');
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:true,p_expected_revision:0}));
 sql(`UPDATE public.club_members SET phone='0900000000',phone_canonical=public.normalize_phone('0900000000') WHERE id='${member}'`);
 const baseline=ok(await get());assert.equal(baseline.member_id,member);assert.equal(baseline.club_id,club);assert.match(baseline.version,/^[0-9a-f]{32}$/);proof('scoped_profile_read_has_server_content_version');
 const intent={p_club_id:club,p_member_id:member,p_request_id:randomUUID(),p_expected_version:baseline.version,p_full_name:'TEST Updated Guest',p_phone:' +84 900000001 ',p_cccd:' 0123 4567 8901 ',p_reason:'TEST staff corrected guest-provided details'};
 const write=(actor,args)=>rpc(actor,'update_reception_member_profile_v1',args);
 const doubleClick=await Promise.all([write(users.reception,intent),write(users.reception,intent)]),saved=ok(doubleClick[0]);assert.deepEqual(ok(doubleClick[1]),saved);proof('simultaneous_same_request_converges_to_one_change_receipt');
 assert.equal(saved.before.full_name,'TEST Original');assert.equal(saved.after.full_name,'TEST Updated Guest');assert.equal(saved.after.phone,'+84 900000001');assert.equal(saved.after.cccd,'012345678901');assert.equal(saved.after.member_card_id,baseline.member_card_id);assert.equal(saved.after.player_user_id,baseline.player_user_id);assert.notEqual(saved.after.version,baseline.version);proof('edit_commits_exact_member_and_immutable_before_after_receipt');
 assert.equal(sql(`SELECT phone_canonical=public.normalize_phone(phone) FROM public.club_members WHERE id='${member}'`),'t');proof('phone_identity_uses_existing_server_normalizer');
 assert.deepEqual(ok(await write(users.reception,intent)),saved);assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'1');proof('same_request_retry_has_one_profile_change');
 assert.equal((await write(users.reception,{...intent,p_full_name:'Different'})).status,409);proof('same_request_cannot_change_intent');
 assert.equal((await write(users.reception,{...intent,p_request_id:randomUUID()})).status,409);proof('stale_profile_version_cannot_overwrite_current_data');
 const version=ok(await get()).version;
 for(const patch of [{p_full_name:''},{p_phone:'not-a-phone'},{p_phone:'......'},{p_cccd:'abc'},{p_reason:''},{p_expected_version:'bad'}]){
  const response=await write(users.reception,{...intent,p_request_id:randomUUID(),p_expected_version:version,...patch});assert.equal(response.status,400,JSON.stringify(response.data));
 }assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'1');proof('invalid_profile_fields_leave_no_member_change_receipt');
 const competing=await Promise.all([write(users.reception,{...intent,p_request_id:randomUUID(),p_expected_version:version,p_full_name:'TEST Concurrent A'}),write(users.cashier,{...intent,p_request_id:randomUUID(),p_expected_version:version,p_full_name:'TEST Concurrent B'})]);
 assert.equal(competing.filter(r=>r.status===200).length,1);assert.equal(competing.filter(r=>r.status===409).length,1);assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'2');proof('two_actual_actors_one_content_version_winner');
 assert.equal((await rpc(users.reception,'get_reception_member_profile_v1',{p_club_id:other,p_member_id:member})).status,403);
 assert.equal((await rpc(users.owner,'get_reception_member_profile_v1',{p_club_id:club,p_member_id:randomUUID()})).status,404);proof('foreign_club_and_missing_member_do_not_fall_back');
 const receiptArgs={p_club_id:club,p_member_id:member,p_request_id:intent.p_request_id};assert.deepEqual(ok(await rpc(users.reception,'get_reception_profile_request_v1',receiptArgs)),saved);assert.equal(ok(await rpc(users.owner,'get_reception_profile_request_v1',receiptArgs)),null);proof('receipt_recovery_is_original_actor_and_exact_member_bound');
 assert.equal(sql(`SELECT bool_or(has_table_privilege(role,'public.member_profile_change_requests','SELECT,INSERT,UPDATE,DELETE')) FROM unnest(ARRAY['anon','authenticated','service_role']) role`),'f');
 assert.equal(sql(`SELECT bool_or(has_function_privilege(role,'public._reception_member_snapshot_v1(public.club_members)','EXECUTE')) FROM unnest(ARRAY['anon','authenticated','service_role']) role`),'f');proof('clients_have_no_direct_audit_or_internal_snapshot_grants');
 const noOp=sql(`DO $body$ BEGIN BEGIN UPDATE public.member_profile_change_requests SET created_at=created_at;RAISE EXCEPTION 'mutation unexpectedly allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $body$;SELECT count(*) FROM public.member_profile_change_requests`);assert.equal(noOp,'2');proof('history_rejects_even_owner_direct_update');
 const beforeFailure=ok(await get());
 const duplicate=randomUUID();sql(`INSERT INTO public.club_members(id,club_id,member_card_id,full_name,phone,phone_canonical,source) VALUES('${duplicate}','${club}','TEST-DUPLICATE-${duplicate}','TEST Other Member','0999999999',public.normalize_phone('0999999999'),'csv')`);
 assert.equal((await write(users.reception,{...intent,p_request_id:randomUUID(),p_expected_version:beforeFailure.version,p_phone:'0999999999'})).status,409);assert.deepEqual(ok(await get()),beforeFailure);assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'2');proof('duplicate_canonical_phone_preserves_both_members_and_audit');
 sql(`ALTER TABLE public.member_profile_change_requests ADD CONSTRAINT fixture_reject_profile_reason CHECK ((intent->>'reason')<>'TEST atomic reject')`);
 assert.equal((await write(users.reception,{...intent,p_request_id:randomUUID(),p_expected_version:beforeFailure.version,p_full_name:'SHOULD ROLL BACK',p_reason:'TEST atomic reject'})).status,400);
 assert.deepEqual(ok(await get()),beforeFailure);assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'2');
 sql(`ALTER TABLE public.member_profile_change_requests DROP CONSTRAINT fixture_reject_profile_reason`);proof('audit_storage_failure_rolls_back_member_edit_atomically');
 const cleared=ok(await write(users.reception,{...intent,p_request_id:randomUUID(),p_expected_version:beforeFailure.version,p_full_name:beforeFailure.full_name,p_phone:' ',p_cccd:' ',p_reason:'TEST clear corrected contact'}));assert.equal(cleared.after.phone,null);assert.equal(cleared.after.cccd,null);assert.equal(sql(`SELECT phone_canonical IS NULL FROM public.club_members WHERE id='${member}'`),'t');proof('explicit_empty_contact_fields_are_saved_as_null');
 assert.deepEqual(ok(await write(users.reception,intent)),saved);assert.equal(ok(await get()).cccd,null);assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'3');proof('old_receipt_replay_does_not_restore_older_sensitive_profile_values');
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:false,p_expected_revision:1}));
 assert.equal((await get()).status,403);assert.equal((await rpc(users.reception,'get_reception_profile_request_v1',receiptArgs)).status,403);assert.equal((await write(users.reception,intent)).status,403);proof('revoked_reception_cannot_read_write_or_recover_sensitive_history');
 ok(await rpc(users.owner,'set_club_reception_staff_v1',{p_club_id:club,p_user_id:users.reception.id,p_request_id:randomUUID(),p_enabled:true,p_expected_revision:2}));
 sql(`DELETE FROM auth.sessions WHERE user_id='${users.reception.id}'`);assert.equal((await get()).status,403);assert.equal((await rpc(null,'get_reception_member_profile_v1',{p_club_id:club,p_member_id:member})).status,401);proof('deleted_auth_session_and_anonymous_reads_denied');
 const final=ok(await rpc(users.cashier,'get_reception_member_profile_v1',{p_club_id:club,p_member_id:member}));assert.equal(final.member_card_id,baseline.member_card_id);assert.equal(final.player_user_id,baseline.player_user_id);assert.equal(sql(`SELECT count(*) FROM public.member_profile_change_requests`),'3');proof('existing_cashier_can_read_current_profile_without_card_or_identity_relink');
}
