import {supabase} from '@/integrations/supabase/client';

export type CrmCounts={registered_count:number;played_entries:number;played_flights:number;played_parents:number;unconfirmed_entries:number};
export type CrmPerson=CrmCounts&{person_key:string;display_name:string;identity_hash:string;aliases:{key:string;name:string}[]};
export type CrmReport={club_id:string|null;clubs:{id:string;name:string}[];as_of:string;totals:(CrmCounts&{played_people:number})|null;
 people:CrmPerson[];total_count:number;merges:{id:string;source_name:string;target_name:string;reason:string;actor_id:string;created_at:string}[]};
export type CrmPayload={club_id:string;source_key:string;target_key:string;source_hash:string;target_hash:string;reason:string};
export type CrmIntent={actorId:string;requestId:string;payload:CrmPayload};
export type CrmResolution={status:'unknown'|'denied'|'not_found'|'cancelled'|'rejected'}|{status:'merged';mergeId:string};
type Store=Pick<Storage,'getItem'|'setItem'>;
type Journal={state:'pending'|'settled';intent:CrmIntent};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const identity=(v:unknown):v is string=>typeof v==='string'&&/^(member|user):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const hash=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{32}$/.test(v);
const integer=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==='string';
const date=(v:unknown)=>text(v)&&Number.isFinite(Date.parse(v));
const countKeys=['registered_count','played_entries','played_flights','played_parents','unconfirmed_entries'] as const;
const counts=(v:unknown)=>obj(v)&&countKeys.every(k=>integer(v[k]));
function payload(v:unknown):v is CrmPayload{
 return obj(v)&&Object.keys(v).length===6&&uuid(v.club_id)&&identity(v.source_key)&&identity(v.target_key)
  &&v.source_key!==v.target_key&&hash(v.source_hash)&&hash(v.target_hash)&&text(v.reason)&&v.reason.trim().length>=3&&v.reason.trim().length<=500;
}
const same=(a:CrmPayload,b:unknown)=>payload(b)&&Object.entries(a).every(([k,v])=>b[k as keyof CrmPayload]===v);
export function parsePlayerCrm(v:unknown,club:string|null):CrmReport{
 if(!obj(v)||v.ok!==true||v.version!==1||v.club_id!==club||!date(v.as_of)||!Array.isArray(v.clubs)
  ||v.clubs.some(c=>!obj(c)||!uuid(c.id)||!text(c.name))||!integer(v.total_count)||!Array.isArray(v.people)||!Array.isArray(v.merges)
  ||(club===null?v.totals!==null:!counts(v.totals)||!obj(v.totals)||!integer(v.totals.played_people))
  ||v.people.some(p=>!obj(p)||!identity(p.person_key)||!text(p.display_name)||!hash(p.identity_hash)||!counts(p)
   ||!Array.isArray(p.aliases)||!p.aliases.length||p.aliases.some(a=>!obj(a)||!identity(a.key)||!text(a.name)))
  ||v.merges.some(m=>!obj(m)||!uuid(m.id)||!uuid(m.actor_id)||!text(m.source_name)||!text(m.target_name)||!text(m.reason)||!date(m.created_at)))throw Error('CRM_READ_UNVERIFIED');
 return v as unknown as CrmReport;
}
export function parseCrmMerge(intent:CrmIntent,v:unknown):CrmResolution{
 if(obj(v)&&v.ok===false&&v.error==='actor_not_allowed')return{status:'denied'};
 if(!obj(v)||v.ok!==true||v.actor_id!==intent.actorId||v.request_id!==intent.requestId||!same(intent.payload,v.intent))return{status:'unknown'};
 if(v.status==='not_found'||v.status==='cancelled')return{status:v.status};
 if(v.status==='rejected'&&v.error==='merge_context_changed')return{status:'rejected'};
 const m=v.merge;
 if(v.status!=='merged'||!obj(m)||!uuid(m.id)||m.club_id!==intent.payload.club_id||m.source_key!==intent.payload.source_key
  ||m.target_key!==intent.payload.target_key||!text(m.source_name)||!text(m.target_name)||!date(m.created_at))return{status:'unknown'};
 return{status:'merged',mergeId:m.id};
}
export const crmJournalKey=(actor:string,club:string)=>`vp:player-crm-merge:v1:${actor}:${club}`;
export function readCrmJournal(storage:Pick<Store,'getItem'>,actor:string,club:string):Journal|null{
 const raw=storage.getItem(crmJournalKey(actor,club));if(raw===null)return null;const v:unknown=JSON.parse(raw);
 if(!obj(v)||Object.keys(v).length!==2||!['pending','settled'].includes(String(v.state))||!obj(v.intent)||Object.keys(v.intent).length!==3
  ||v.intent.actorId!==actor||!uuid(v.intent.requestId)||!payload(v.intent.payload)||v.intent.payload.club_id!==club)throw Error('CRM_JOURNAL_INVALID');
 return v as Journal;
}
export function saveCrmJournal(storage:Store,intent:CrmIntent,state:'pending'|'settled'){
 if(!uuid(intent.actorId)||!uuid(intent.requestId)||!payload(intent.payload))throw Error('CRM_JOURNAL_INVALID');
 const old=readCrmJournal(storage,intent.actorId,intent.payload.club_id);
 if(old?.state==='pending'&&(old.intent.requestId!==intent.requestId||!same(old.intent.payload,intent.payload)))throw Error('CRM_JOURNAL_CHANGED');
 if(state==='settled'&&(!old||old.intent.requestId!==intent.requestId||!same(old.intent.payload,intent.payload)))throw Error('CRM_JOURNAL_CHANGED');
 const key=crmJournalKey(intent.actorId,intent.payload.club_id),raw=JSON.stringify({state,intent});storage.setItem(key,raw);
 if(storage.getItem(key)!==raw)throw Error('CRM_JOURNAL_WRITE_FAILED');
}
export async function loadPlayerCrm(club:string|null,query:string,offset:number,signal:AbortSignal){
 const {data,error}=await supabase.rpc('get_owner_player_crm_v1' as never,{p_club_id:club,p_query:query,p_offset:offset,p_limit:25} as never).abortSignal(signal);
 if(error)throw error;return parsePlayerCrm(data,club);
}
export async function resolveCrmMerge(intent:CrmIntent,action:'merge'|'read'|'cancel',signal:AbortSignal){
 const {data,error}=await supabase.rpc('resolve_player_crm_merge_v1' as never,{p_actor_id:intent.actorId,p_request_id:intent.requestId,p_intent:intent.payload,p_action:action} as never).abortSignal(signal);
 if(error)throw error;return parseCrmMerge(intent,data);
}
