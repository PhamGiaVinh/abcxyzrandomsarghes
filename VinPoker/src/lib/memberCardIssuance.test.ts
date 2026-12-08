import {afterEach,expect,it,vi} from 'vitest';
import {cardIssuanceKey,readCardIssuance,persistCardIssuance,settleCardIssuance,validateCardIssuanceReceipt,resolveCardIssuance,type CardIssuanceIntent} from './memberCardIssuance';
const i:CardIssuanceIntent={actorId:'e3030000-0000-4000-8000-000000000001',clubId:'e3030000-0000-4000-8000-000000000002',backend:'https://club.example.test',requestId:'e3030000-0000-4000-8000-000000000003',memberId:'e3030000-0000-4000-8000-000000000004',expectedName:'Old TEST',expectedCard:'CARD-OLD',fullName:'New TEST',memberCardId:'CARD-NEW',reason:'TEST replacement'};
const receipt=()=>({id:'e3030000-0000-4000-8000-000000000005',actor_id:i.actorId,club_id:i.clubId,request_id:i.requestId,state:'print_requested',reissue_code:'R-e3030000-0000-4000-8000-000000000005',created_at:'2026-12-06T00:00:00Z',reason:i.reason,member:{id:i.memberId,club_id:i.clubId,full_name:i.fullName,member_card_id:i.memberCardId,player_user_id:null}});
afterEach(()=>{localStorage.clear();vi.useRealTimers();});
it('persists exact original intent and does not replace an unresolved request',()=>{
 persistCardIssuance(localStorage,i);expect(readCardIssuance(localStorage,i.actorId,i.clubId,i.backend)).toEqual({state:'pending',intent:i});
 expect(()=>persistCardIssuance(localStorage,{...i,requestId:crypto.randomUUID()})).toThrow('UNRESOLVED');
 persistCardIssuance(localStorage,i);expect(readCardIssuance(localStorage,i.actorId,i.clubId,i.backend)?.intent).toEqual(i);
});
it('fences late settlement after another request takes the slot',()=>{
 persistCardIssuance(localStorage,i);settleCardIssuance(localStorage,i);
 const next={...i,requestId:crypto.randomUUID()};persistCardIssuance(localStorage,next);
 expect(()=>settleCardIssuance(localStorage,i)).toThrow('CHANGED');
 expect(()=>persistCardIssuance(localStorage,{...next,fullName:'Other TEST'})).toThrow('UNRESOLVED');
});
it('binds storage to backend, actor and club without bearer credentials',()=>{
 persistCardIssuance(localStorage,i);
 for(const [actor,club,backend] of [[crypto.randomUUID(),i.clubId,i.backend],[i.actorId,crypto.randomUUID(),i.backend],[i.actorId,i.clubId,'https://other.example.test']])expect(readCardIssuance(localStorage,actor,club,backend)).toBeNull();
 const key=cardIssuanceKey(i.actorId,i.clubId,i.backend);localStorage.setItem(key,JSON.stringify({state:'pending',intent:{...i,actorId:crypto.randomUUID()}}));
 expect(()=>readCardIssuance(localStorage,i.actorId,i.clubId,i.backend)).toThrow();
});
it('fails closed on corrupt and silently dropped storage writes',()=>{
 const key=cardIssuanceKey(i.actorId,i.clubId,i.backend);localStorage.setItem(key,'{');expect(()=>persistCardIssuance(localStorage,i)).toThrow();
 expect(()=>persistCardIssuance({getItem:()=>null,setItem:()=>{}},i)).toThrow('WRITE_FAILED');
});
it('accepts only the canonical receipt for this exact intent',()=>{
 expect(validateCardIssuanceReceipt(i,receipt())).toEqual(receipt());
 for(const value of [{...receipt(),actor_id:crypto.randomUUID()},{...receipt(),club_id:crypto.randomUUID()},{...receipt(),request_id:crypto.randomUUID()},{...receipt(),state:'printed'},{...receipt(),reissue_code:'CLIENT-CODE'},{...receipt(),member:{...receipt().member,full_name:'Other TEST'}}])expect(validateCardIssuanceReceipt(i,value)).toBeNull();
});
it('recovers by GET RPC without another write or a new UUID',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:receipt(),error:null});expect(await resolveCardIssuance(rpc,i,'read')).toEqual({status:'confirmed',receipt:receipt()});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('get_member_card_issuance_v1',{p_club_id:i.clubId,p_request_id:i.requestId});
});
it('does not accept a matching packet for an invalid original intent',()=>{
 expect(validateCardIssuanceReceipt({...i,memberId:'invalid'}, {...receipt(),member:{...receipt().member,id:'invalid'}})).toBeNull();
});
it('distinguishes read absence from unconfirmed write or invalid receipt',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:null,error:null});expect(await resolveCardIssuance(rpc,i,'read')).toEqual({status:'absent'});expect(await resolveCardIssuance(rpc,i,'send')).toEqual({status:'unknown'});
 rpc.mockResolvedValue({data:{...receipt(),actor_id:crypto.randomUUID()},error:null});expect(await resolveCardIssuance(rpc,i,'send')).toEqual({status:'unknown'});
});
it('bounds a hung write, retains its journal and does not retry automatically',async()=>{
 persistCardIssuance(localStorage,i);vi.useFakeTimers();const rpc=vi.fn().mockReturnValue(new Promise(()=>{})),pending=resolveCardIssuance(rpc,i,'send');
 await vi.advanceTimersByTimeAsync(20001);expect(await pending).toEqual({status:'unknown'});expect(rpc).toHaveBeenCalledTimes(1);expect(readCardIssuance(localStorage,i.actorId,i.clubId,i.backend)?.state).toBe('pending');
});
it('uses server cancellation rather than treating an absent read as cancellation',async()=>{
 const cancelled={id:receipt().id,actor_id:i.actorId,club_id:i.clubId,request_id:i.requestId,member_id:i.memberId,state:'cancelled',created_at:receipt().created_at};
 const rpc=vi.fn().mockResolvedValue({data:cancelled,error:null});
 expect(await resolveCardIssuance(rpc,i,'cancel')).toEqual({status:'cancelled',receipt:cancelled});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('cancel_member_card_issuance_v1',{p_club_id:i.clubId,p_member_id:i.memberId,p_request_id:i.requestId});
 rpc.mockResolvedValue({data:{...cancelled,member_id:crypto.randomUUID()},error:null});expect(await resolveCardIssuance(rpc,i,'cancel')).toEqual({status:'unknown'});
});
it('keeps the committed receipt when cancellation loses the server race',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:receipt(),error:null});expect(await resolveCardIssuance(rpc,i,'cancel')).toEqual({status:'confirmed',receipt:receipt()});
});
