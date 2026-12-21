import {isReceptionUuid as uuid} from './receptionProfileContract';
import {portraitBackend,portraitBlob} from './receptionPortraitIntent';
import {canonicalVoiceJson as json} from '@/lib/trackerVoice/canonicalRequest';

export type IdentityScope={actor:string;club:string;intent:string;player:string;backend:string};
export type IdentityReference=IdentityScope&{id:string};
export type IdentityIntent=IdentityReference&{revision:number;cccd:string|null;note:string;reason:string;jpeg:string|null};
export type IdentityProfile={club_id:string;intent_id:string;player_id:string;revision:number;cccd:string|null;note:string;portrait_id:string|null;updated_by:string|null;updated_at:string|null};
export type IdentityReceipt={state:'saved'|'prepared'|'cancelled';actor_id:string;request_id:string;club_id:string;intent_id:string;player_id:string;payload:Record<string,unknown>;id?:string;before?:IdentityProfile;after?:IdentityProfile;created_at?:string;portrait_id?:string;expires_at?:string;cancelled_at?:string|null;can_retry?:boolean};
export type IdentityPacket={club_id:string;intent_id:string;player_id:string;profile:IdentityProfile;events:IdentityReceipt[];has_more:boolean;next_cursor:{club_id:string;intent_id:string;created_at:string;id:string}|null};
export type IdentityJournal={state:'pending';intent:IdentityIntent}|{state:'saved'|'cancelled'|'superseded'|'redacted'|'unrecorded';intent:IdentityReference};
type Store=Pick<Storage,'getItem'|'setItem'>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const count=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const cccd=(v:unknown):v is string|null=>v===null||typeof v==='string'&&/^(\d{9}|\d{12})$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v===v.trim()&&v.length<=max;
const check=(v:unknown)=>{if(!v)throw Error('REGISTRATION_IDENTITY_CONTRACT');};
const identityPrefix='vinpoker:registration-identity:v1:';
export function identityKey(s:IdentityScope):string{
 check([s.actor,s.club,s.intent,s.player].every(uuid));
 return identityPrefix+json([portraitBackend(s.backend),s.actor,s.club,s.intent,s.player]);
}
function reference(v:unknown,s:IdentityScope):IdentityReference{
 check(object(v));const r=v as IdentityReference;identityKey(s);
 check(r.actor===s.actor&&r.club===s.club&&r.intent===s.intent&&r.player===s.player&&r.backend===portraitBackend(s.backend)&&uuid(r.id));
 return {actor:s.actor,club:s.club,intent:s.intent,player:s.player,backend:r.backend,id:r.id};
}
function intent(v:unknown,s:IdentityScope):IdentityIntent{
 const ref=reference(v,s),r=v as IdentityIntent;
 check(count(r.revision)&&cccd(r.cccd)&&text(r.note,1000)&&text(r.reason,2000)&&r.reason.length>0);
 check(r.jpeg===null||typeof r.jpeg==='string');if(r.jpeg!==null)portraitBlob(r.jpeg);
 return {...ref,revision:r.revision,cccd:r.cccd,note:r.note,reason:r.reason,jpeg:r.jpeg};
}
function profile(s:IdentityScope,v:unknown):IdentityProfile{
 check(object(v));const r=v as IdentityProfile;
 check(r.club_id===s.club&&r.intent_id===s.intent&&r.player_id===s.player&&count(r.revision)&&cccd(r.cccd)&&text(r.note,1000)
  &&(r.portrait_id===null||uuid(r.portrait_id))&&(r.updated_by===null||uuid(r.updated_by))&&(r.updated_at===null||date(r.updated_at))
  &&(r.revision===0?r.cccd===null&&r.note===''&&r.portrait_id===null&&r.updated_by===null&&r.updated_at===null:uuid(r.updated_by)&&date(r.updated_at)));
 return r;
}
export function identityPayload(i:IdentityIntent):Record<string,unknown>{
 intent(i,i);return {club_id:i.club,intent_id:i.intent,player_id:i.player,request_id:i.id,expected_revision:i.revision,cccd:i.cccd,note:i.note,reason:i.reason,portrait:i.jpeg!==null};
}
function saved(s:IdentityScope,v:unknown):IdentityReceipt{
 check(object(v));const r=v as IdentityReceipt,p=r.payload;
 check(r.state==='saved'&&uuid(r.id)&&uuid(r.actor_id)&&uuid(r.request_id)&&date(r.created_at)&&r.club_id===s.club&&r.intent_id===s.intent&&r.player_id===s.player&&object(p));
 check(p.club_id===s.club&&p.intent_id===s.intent&&p.player_id===s.player&&p.request_id===r.request_id&&count(p.expected_revision)&&cccd(p.cccd)
  &&text(p.note,1000)&&text(p.reason,2000)&&p.reason.length>0&&typeof p.portrait==='boolean');
 const before=profile(s,r.before),after=profile(s,r.after);
 check(before.revision===p.expected_revision&&after.revision===before.revision+1&&after.cccd===p.cccd&&after.note===p.note&&after.updated_by===r.actor_id&&after.updated_at===r.created_at
  &&after.portrait_id===(p.portrait?r.request_id:before.portrait_id));return r;
}
export function validateIdentityReceipt(i:IdentityIntent,v:unknown):IdentityReceipt|null{
 try{
  const payload=identityPayload(i);check(object(v));const r=v as IdentityReceipt;
  check(r.actor_id===i.actor&&r.request_id===i.id&&r.club_id===i.club&&r.intent_id===i.intent&&r.player_id===i.player&&json(r.payload)===json(payload));
  if(r.state==='saved')return saved(i,r);
  check(i.jpeg!==null&&(r.state==='prepared'||r.state==='cancelled')&&r.portrait_id===i.id&&date(r.expires_at)&&typeof r.can_retry==='boolean');
  check(r.state==='prepared'?r.cancelled_at===null:date(r.cancelled_at)&&r.can_retry===false);return r;
 }catch{return null;}
}
export function validateIdentityPacket(s:IdentityScope,v:unknown):IdentityPacket{
 identityKey(s);check(object(v));const r=v as IdentityPacket;
 check(r.club_id===s.club&&r.intent_id===s.intent&&r.player_id===s.player);profile(s,r.profile);
 check(Array.isArray(r.events)&&r.events.length<=30&&typeof r.has_more==='boolean');
 r.events.forEach(e=>saved(s,e));check(new Set(r.events.map(e=>e.id)).size===r.events.length);
 for(let i=1;i<r.events.length;i++){const a=r.events[i-1],b=r.events[i];check(a.created_at!>b.created_at!||a.created_at===b.created_at&&a.id!>b.id!);}
 if(r.has_more){const last=r.events.at(-1),c=r.next_cursor;check(r.events.length===30&&object(c)&&c.club_id===s.club&&c.intent_id===s.intent&&c.id===last?.id&&c.created_at===last.created_at);}
 else check(r.next_cursor===null);return r;
}
export function readIdentityJournal(store:Store,s:IdentityScope):IdentityJournal|null{
 const raw=store.getItem(identityKey(s));if(raw===null)return null;const r:unknown=JSON.parse(raw);check(object(r));
 const row=r as IdentityJournal;check(Object.keys(row).length===2);
 if(row.state==='pending'){check(json(row.intent)===json(intent(row.intent,s)));return row;}
 check(row.state==='saved'||row.state==='cancelled'||row.state==='superseded'||row.state==='redacted'||row.state==='unrecorded');const ref=reference(row.intent,s);check(json(row.intent)===json(ref));return {state:row.state,intent:ref};
}
function write(store:Store,s:IdentityScope,row:IdentityJournal){const key=identityKey(s),raw=json(row);store.setItem(key,raw);check(store.getItem(key)===raw);}
/** Caller holds the exact identityKey Web Lock through write and receipt recovery. */
export function persistIdentityIntent(store:Store,value:IdentityIntent):void{
 const clean=intent(value,value),prior=readIdentityJournal(store,value);check(json(clean)===json(value));
 if(prior?.state==='pending')check(json(prior.intent)===json(value));
 else if(prior)check(prior.state!=='redacted'&&prior.intent.id!==value.id);
 write(store,value,{state:'pending',intent:clean});
}
export function settleIdentityIntent(store:Store,value:IdentityIntent,packet:unknown):void{
 const receipt=validateIdentityReceipt(value,packet),prior=readIdentityJournal(store,value);
 check(receipt&&receipt.state!=='prepared'&&prior?.state==='pending'&&json(prior.intent)===json(value));
 write(store,value,{state:receipt!.state as 'saved'|'cancelled',intent:reference(value,value)});
}

/** Under the identity lock, after reading the current profile and then the exact request. */
export function supersedeIdentityIntent(store:Store,value:IdentityIntent,packet:IdentityPacket,receipt:IdentityReceipt|null):void{
 const current=validateIdentityPacket(value,packet),prior=readIdentityJournal(store,value);
 check(receipt===null&&current.profile.revision>value.revision&&prior?.state==='pending'&&json(prior.intent)===json(value));
 write(store,value,{state:'superseded',intent:reference(value,value)});
}

/** Run with the scope lock held. A denied reader must not retain the identity capture. */
export function redactIdentityJournal(store:Store,scope:IdentityScope):void{
 const row=readIdentityJournal(store,scope);
 if(row?.state==='pending')write(store,scope,{state:'redacted',intent:reference(row.intent,scope)});
}

/** No payload replay after redaction. Only the same authorized request can resolve the reference. */
export function resolveRedactedIdentity(store:Store,ref:IdentityReference,raw:unknown):IdentityReceipt|null{
 const row=readIdentityJournal(store,ref);
 check(row?.state==='redacted'&&json(row.intent)===json(ref));
 if(raw===null){write(store,ref,{state:'unrecorded',intent:reference(ref,ref)});return null;}
 check(object(raw));const r=raw as IdentityReceipt;
 check(r.actor_id===ref.actor&&r.request_id===ref.id&&r.club_id===ref.club&&r.intent_id===ref.intent&&r.player_id===ref.player);
 if(r.state==='saved')saved(ref,r);
 else{
  check((r.state==='prepared'||r.state==='cancelled')&&r.portrait_id===ref.id&&date(r.expires_at)&&typeof r.can_retry==='boolean');
  check(r.payload?.request_id===ref.id&&r.payload.club_id===ref.club&&r.payload.intent_id===ref.intent&&r.payload.player_id===ref.player&&r.payload.portrait===true);
  if(r.state==='prepared'){check(r.cancelled_at===null);return r;}
  check(date(r.cancelled_at)&&!r.can_retry);
 }
 write(store,ref,{state:r.state,intent:reference(ref,ref)});return r;
}

/** Only a successful full club-scope read can establish that access was withdrawn. */
export async function redactRevokedIdentityDrafts(actor:string,clubs:string[],active:()=>boolean):Promise<void>{
 if(!navigator.locks?.request||!uuid(actor)||!clubs.every(uuid))return;
 const allowed=new Set(clubs);
 const keys=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i));
 for(const key of keys){
  if(!key?.startsWith(identityPrefix))continue;
  let parts:unknown;
  try{parts=JSON.parse(key.slice(identityPrefix.length));}catch{continue;}
  if(!Array.isArray(parts)||parts.length!==5)continue;
  const [backend,user,club,intent,player]=parts;
  if(user!==actor||allowed.has(club)||![club,intent,player].every(uuid))continue;
  if(backend!==portraitBackend(import.meta.env.VITE_SUPABASE_URL))continue;
  const scope={backend,actor,club,intent,player};
  if(identityKey(scope)!==key)continue;
  await navigator.locks.request(key,()=>{
   if(active())redactIdentityJournal(localStorage,scope);
  });
 }
}
