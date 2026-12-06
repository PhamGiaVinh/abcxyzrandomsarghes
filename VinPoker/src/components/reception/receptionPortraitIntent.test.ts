import {beforeEach,describe,expect,it} from 'vitest';
import {portraitKey,readPortraitJournal,persistPortraitIntent,settlePortraitIntent,validatePortraitReceipt,type PortraitIntent} from './receptionPortraitIntent';
const actor='00000000-0000-4000-8000-000000000001',club='00000000-0000-4000-8000-000000000002',member='00000000-0000-4000-8000-000000000003',id='00000000-0000-4000-8000-000000000004';
const backend='https://portrait.example.test',intent:PortraitIntent={actor,club,member,backend,id,expected:null,jpeg:'/9j/2Q=='};
const packet={id,actor_id:actor,club_id:club,member_id:member,state:'published',published_at:'2026-12-06T00:00:00Z',expires_at:'2026-12-06T00:30:00Z',is_current:true,current_version:id,replaces:null,url:backend+'/storage/v1/object/public/club-player-portraits/'+id+'.jpg',can_retry:false};
describe('durable exact Reception portrait intent',()=>{
 beforeEach(()=>localStorage.clear());
 it('scopes by backend, actor, club and exact member; rejects unsafe backend URLs',()=>{
  const key=portraitKey(intent);for(const field of ['actor','club','member'] as const)expect(portraitKey({...intent,[field]:'00000000-0000-4000-8000-000000000099'})).not.toBe(key);
  expect(portraitKey({...intent,backend:'https://other.example.test'})).not.toBe(key);expect(()=>portraitKey({...intent,backend:'https://user:password@portrait.example.test'})).toThrow();
 });
 it('persists exactly one pending JPEG; refuses replacement while outcome is unresolved',()=>{
  persistPortraitIntent(localStorage,intent);expect(readPortraitJournal(localStorage,intent)).toEqual({state:'pending',intent});
  expect(()=>persistPortraitIntent(localStorage,{...intent,id:'00000000-0000-4000-8000-000000000005'})).toThrow();
  expect(()=>persistPortraitIntent(localStorage,{...intent,jpeg:'/9j/AA=='})).toThrow();expect(readPortraitJournal(localStorage,intent)?.intent.id).toBe(id);
 });
 it('preserves corrupt journal data and fails closed',()=>{
  const key=portraitKey(intent);localStorage.setItem(key,'{broken');expect(()=>readPortraitJournal(localStorage,intent)).toThrow();expect(localStorage.getItem(key)).toBe('{broken');
 });
 it('only settles after an exact server publication; drops thumbnail bytes from settled storage',()=>{
  persistPortraitIntent(localStorage,intent);expect(()=>settlePortraitIntent(localStorage,intent,{...packet,id:club})).toThrow();expect(readPortraitJournal(localStorage,intent)?.state).toBe('pending');
  settlePortraitIntent(localStorage,intent,packet);const row=readPortraitJournal(localStorage,intent);expect(row?.state).toBe('settled');expect(row?.intent.id).toBe(id);expect(localStorage.getItem(portraitKey(intent))).not.toContain('/9j/2Q==');
  expect(()=>persistPortraitIntent(localStorage,intent)).toThrow();
 });
 it('validates actor/scope/baseline, exact image URL and publication state',()=>{
  expect(validatePortraitReceipt(intent,packet)).toEqual(packet);
  for(const patch of [{actor_id:club},{member_id:club},{club_id:member},{replaces:id},{url:'https://elsewhere.example.test/a.jpg'},{can_retry:true},{is_current:false},{published_at:'invalid'}])expect(validatePortraitReceipt(intent,{...packet,...patch})).toBeNull();
  expect(validatePortraitReceipt(intent,{...packet,is_current:false,current_version:club})).toBeTruthy();
  expect(validatePortraitReceipt(intent,{...packet,state:'prepared',published_at:null,url:null,is_current:false,current_version:null,can_retry:true})).toBeTruthy();
 });
 it('only releases a cancelled intent after an exact server cancellation receipt',()=>{
  persistPortraitIntent(localStorage,intent);const cancelled={...packet,state:'cancelled',published_at:null,cancelled_at:'2026-12-06T00:05:00Z',url:null,is_current:false,current_version:null,can_retry:false};
  expect(validatePortraitReceipt(intent,cancelled)).toEqual(cancelled);
  for(const patch of [{cancelled_at:null},{cancelled_at:'invalid'},{can_retry:true},{published_at:'2026-12-06T00:01:00Z'},{url:packet.url},{current_version:id}])expect(validatePortraitReceipt(intent,{...cancelled,...patch})).toBeNull();
  settlePortraitIntent(localStorage,intent,cancelled);expect(readPortraitJournal(localStorage,intent)?.state).toBe('cancelled');expect(localStorage.getItem(portraitKey(intent))).not.toContain('/9j/2Q==');expect(()=>persistPortraitIntent(localStorage,intent)).toThrow();
  persistPortraitIntent(localStorage,{...intent,id:'00000000-0000-4000-8000-000000000005'});expect(readPortraitJournal(localStorage,intent)?.state).toBe('pending');
 });
 it('rejects quota failure or unverified storage writes before any server action',()=>{
  const broken={getItem:()=>null,setItem:()=>{throw Error('quota');}};expect(()=>persistPortraitIntent(broken,intent)).toThrow();
  const dropped={getItem:()=>null,setItem:()=>{}};expect(()=>persistPortraitIntent(dropped,intent)).toThrow();
 });
});
