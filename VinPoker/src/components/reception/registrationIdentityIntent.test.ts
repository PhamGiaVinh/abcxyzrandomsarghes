import {beforeEach,describe,expect,it} from 'vitest';
import {redactIdentityJournal,resolveRedactedIdentity,identityKey,readIdentityJournal,persistIdentityIntent,settleIdentityIntent,validateIdentityReceipt,validateIdentityPacket,type IdentityIntent} from './registrationIdentityIntent';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const scope={actor:id(1),club:id(2),intent:id(3),player:id(4),backend:'https://identity.example.test'};
const draft=():IdentityIntent=>({...scope,id:id(5),revision:0,cccd:'000000000001',note:'TEST note',reason:'TEST check',jpeg:null});
const profile=(revision=0)=>({club_id:scope.club,intent_id:scope.intent,player_id:scope.player,revision,cccd:revision?'000000000001':null,note:revision?'TEST note':'',portrait_id:null,updated_by:revision?scope.actor:null,updated_at:revision?'2026-12-09T00:00:00Z':null});
const receipt=()=>({state:'saved',id:id(6),actor_id:scope.actor,request_id:id(5),club_id:scope.club,intent_id:scope.intent,player_id:scope.player,
 payload:{club_id:scope.club,intent_id:scope.intent,player_id:scope.player,request_id:id(5),expected_revision:0,cccd:'000000000001',note:'TEST note',reason:'TEST check',portrait:false},before:profile(),after:profile(1),created_at:'2026-12-09T00:00:00Z'});
describe('private registration identity durable command',()=>{
 beforeEach(()=>localStorage.clear());
 it('requires an exact authorized receipt before settling a redacted reference',()=>{
  persistIdentityIntent(localStorage,draft());redactIdentityJournal(localStorage,scope);
  const ref={...scope,id:id(5)};
  expect(()=>persistIdentityIntent(localStorage,{...draft(),id:id(7)})).toThrow();
  for(const key of ['actor_id','request_id','club_id','intent_id','player_id']){
   expect(()=>resolveRedactedIdentity(localStorage,ref,{...receipt(),[key]:id(8)})).toThrow();
   expect(readIdentityJournal(localStorage,scope)).toEqual({state:'redacted',intent:ref});
  }
  expect(resolveRedactedIdentity(localStorage,ref,receipt())?.state).toBe('saved');
  expect(readIdentityJournal(localStorage,scope)).toEqual({state:'saved',intent:ref});
 });
 it('allows a new command only after the exact redacted request was checked and not found',()=>{
  persistIdentityIntent(localStorage,draft());redactIdentityJournal(localStorage,scope);
  expect(()=>resolveRedactedIdentity(localStorage,{...scope,id:id(9)},null)).toThrow();
  expect(resolveRedactedIdentity(localStorage,{...scope,id:id(5)},null)).toBeNull();
  expect(()=>persistIdentityIntent(localStorage,draft())).toThrow();
  persistIdentityIntent(localStorage,{...draft(),id:id(9)});
  expect(readIdentityJournal(localStorage,scope)?.intent.id).toBe(id(9));
 });
 it('separates backend actor club original intent and player without a member or payment stage',()=>{
  const key=identityKey(scope);expect(key).not.toContain('access_token');
  for(const [field,value]of [['actor',id(11)],['club',id(12)],['intent',id(13)],['player',id(14)],['backend','https://other.example.test']])expect(identityKey({...scope,[field]:value})).not.toBe(key);
 });
 it('persists the complete immutable payload before transport; blocks replacement while unknown',()=>{
  persistIdentityIntent(localStorage,draft());expect(readIdentityJournal(localStorage,scope)).toEqual({state:'pending',intent:draft()});
  expect(()=>persistIdentityIntent(localStorage,{...draft(),id:id(7),note:'changed'})).toThrow();
  persistIdentityIntent(localStorage,draft());
 });
 it('refuses corrupt or foreign persisted commands instead of treating them as no pending work',()=>{
  localStorage.setItem(identityKey(scope),JSON.stringify({state:'pending',intent:{...draft(),player:id(9)}}));expect(()=>readIdentityJournal(localStorage,scope)).toThrow();
  localStorage.setItem(identityKey(scope),'broken');expect(()=>readIdentityJournal(localStorage,scope)).toThrow();
 });
 it('requires normalized input and refuses invalid JPEG bytes before any persistence',()=>{
  for(const change of [{cccd:'not-id'},{cccd:'000 000 000 001'},{note:' padded '},{reason:''},{revision:-1},{jpeg:'bad'}])expect(()=>persistIdentityIntent(localStorage,{...draft(),...change})).toThrow();
  expect(localStorage.length).toBe(0);
 });
 it('settles only an exact immutable saved receipt and removes sensitive pending fields',()=>{
  persistIdentityIntent(localStorage,draft());expect(validateIdentityReceipt(draft(),receipt())).toBeTruthy();settleIdentityIntent(localStorage,draft(),receipt());
  expect(readIdentityJournal(localStorage,scope)?.state).toBe('saved');expect(JSON.parse(localStorage.getItem(identityKey(scope))!).intent).not.toHaveProperty('cccd');expect(localStorage.getItem(identityKey(scope))).not.toContain('TEST note');
 });
 it.each(['club_id','intent_id','player_id','actor_id','request_id'])('refuses saved receipt with wrong %s',field=>{
  expect(validateIdentityReceipt(draft(),{...receipt(),[field]:id(99)})).toBeNull();
 });
 it('refuses altered payload or after image and cannot settle a merely prepared capture',()=>{
  const r=receipt();for(const altered of [{...r,payload:{...r.payload,note:'changed'}},{...r,after:{...r.after,revision:4}},{...r,after:{...r.after,cccd:'000000000009'}}])expect(validateIdentityReceipt(draft(),altered)).toBeNull();
  const photo={...draft(),jpeg:'/9j/2Q=='};persistIdentityIntent(localStorage,photo);const prepared={...r,state:'prepared',payload:{...r.payload,portrait:true},portrait_id:photo.id,expires_at:'2026-12-09T01:00:00Z',cancelled_at:null,can_retry:true};expect(validateIdentityReceipt(photo,prepared)).toBeTruthy();expect(()=>settleIdentityIntent(localStorage,photo,prepared)).toThrow();
 });
 it('validates the exact current/history envelope and fails closed for partial pagination',()=>{
  const packet={club_id:scope.club,intent_id:scope.intent,player_id:scope.player,profile:profile(),events:[],has_more:false,next_cursor:null};
  expect(validateIdentityPacket(scope,packet)).toBeTruthy();for(const altered of [{...packet,player_id:id(99)},{...packet,profile:{...profile(),intent_id:id(99)}},{...packet,has_more:true},{...packet,events:[receipt(),receipt()]}])expect(()=>validateIdentityPacket(scope,altered)).toThrow();
 });
});
