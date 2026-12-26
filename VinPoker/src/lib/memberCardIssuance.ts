import {canonicalVoiceJson} from './trackerVoice/canonicalRequest';
import {waitForManualPlayerResponse} from './floorManualPlayerIntent';

export type CardIssuanceIntent={actorId:string;clubId:string;backend:string;requestId:string;memberId:string;expectedName:string|null;expectedCard:string;fullName:string;memberCardId:string;reason:string|null};
export type CardIssuanceReceipt={id:string;actor_id:string;club_id:string;request_id:string;state:'print_requested';reissue_code:string;created_at:string;reason:string|null;member:{id:string;club_id:string;full_name:string;member_card_id:string;player_user_id:string|null}};
type Store=Pick<Storage,'getItem'|'setItem'>;
type Journal={state:'pending'|'settled';intent:CardIssuanceIntent};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export function cardIssuanceBackend(value:string):string {
 const url=new URL(value);
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('CARD_BACKEND_INVALID');
 return url.origin+url.pathname.replace(/\/+$/,'');
}
function intent(value:unknown,actor:string,club:string,source:string):CardIssuanceIntent {
 if(!object(value)||Object.keys(value).length!==10||value.actorId!==actor||value.clubId!==club||value.backend!==cardIssuanceBackend(source)
  ||![value.actorId,value.clubId,value.requestId,value.memberId].every(uuid)
  ||!(value.expectedName===null||typeof value.expectedName==='string')||typeof value.expectedCard!=='string'
  ||typeof value.fullName!=='string'||value.fullName!==value.fullName.trim()||value.fullName.length<1||value.fullName.length>200
  ||typeof value.memberCardId!=='string'||value.memberCardId!==value.memberCardId.trim()||value.memberCardId.length<1||value.memberCardId.length>128
  ||!(value.reason===null||typeof value.reason==='string'&&value.reason===value.reason.trim()&&value.reason.length>0&&value.reason.length<=2000))throw Error('CARD_JOURNAL_INVALID');
 return value as unknown as CardIssuanceIntent;
}
export function cardIssuanceKey(actor:string,club:string,source:string):string {
 if(!uuid(actor)||!uuid(club))throw Error('CARD_SCOPE_INVALID');
 return `vinpoker:card-issuance:v1:${JSON.stringify([cardIssuanceBackend(source),actor,club])}`;
}
export function readCardIssuance(storage:Store,actor:string,club:string,source:string):Journal|null {
 const raw=storage.getItem(cardIssuanceKey(actor,club,source));if(raw===null)return null;
 const row:unknown=JSON.parse(raw);
 if(!object(row)||Object.keys(row).length!==2||!['pending','settled'].includes(String(row.state)))throw Error('CARD_JOURNAL_INVALID');
 return {state:row.state as Journal['state'],intent:intent(row.intent,actor,club,source)};
}
/** Caller must hold the origin-wide Web Lock for this exact backend/actor/club. */
export function persistCardIssuance(storage:Store,value:CardIssuanceIntent):void {
 intent(value,value.actorId,value.clubId,value.backend);
 const prior=readCardIssuance(storage,value.actorId,value.clubId,value.backend);
 if(prior?.state==='pending'&&canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(value))throw Error('CARD_INTENT_UNRESOLVED');
 if(prior?.state==='settled'&&prior.intent.requestId===value.requestId)throw Error('CARD_INTENT_SETTLED');
 const key=cardIssuanceKey(value.actorId,value.clubId,value.backend),raw=canonicalVoiceJson({state:'pending',intent:value});
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('CARD_JOURNAL_WRITE_FAILED');
}
export function settleCardIssuance(storage:Store,value:CardIssuanceIntent):void {
 const prior=readCardIssuance(storage,value.actorId,value.clubId,value.backend);
 if(!prior||canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(value))throw Error('CARD_JOURNAL_CHANGED');
 const key=cardIssuanceKey(value.actorId,value.clubId,value.backend),raw=canonicalVoiceJson({state:'settled',intent:value});
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('CARD_JOURNAL_SETTLE_FAILED');
}
export function validateCardIssuanceReceipt(value:CardIssuanceIntent,packet:unknown):CardIssuanceReceipt|null {
 try { intent(value,value.actorId,value.clubId,value.backend); } catch { return null; }
 if(!object(packet)||!uuid(packet.id)||packet.actor_id!==value.actorId||packet.club_id!==value.clubId||packet.request_id!==value.requestId
  ||packet.state!=='print_requested'||packet.reissue_code!==`R-${packet.id}`||packet.reason!==value.reason
  ||typeof packet.created_at!=='string'||!Number.isFinite(Date.parse(packet.created_at))||!object(packet.member))return null;
 const member=packet.member;
 if(member.id!==value.memberId||member.club_id!==value.clubId||member.full_name!==value.fullName||member.member_card_id!==value.memberCardId
  ||!(member.player_user_id===null||uuid(member.player_user_id)))return null;
 return packet as unknown as CardIssuanceReceipt;
}
export type CardIssuanceCancellation={id:string;actor_id:string;club_id:string;request_id:string;member_id:string;state:'cancelled';created_at:string};
export type CardIssuanceOutcome={status:'confirmed';receipt:CardIssuanceReceipt}|{status:'cancelled';receipt:CardIssuanceCancellation}|{status:'absent'|'unknown'};
type Rpc=(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>;
export async function resolveCardIssuance(rpc:Rpc,value:CardIssuanceIntent,mode:'send'|'read'|'cancel'):Promise<CardIssuanceOutcome> {
 try {
  intent(value,value.actorId,value.clubId,value.backend);
  const response=await waitForManualPlayerResponse(rpc(mode==='read'?'get_member_card_issuance_v1':mode==='cancel'?'cancel_member_card_issuance_v1':'request_member_card_issuance_v1',mode==='read'
   ?{p_club_id:value.clubId,p_request_id:value.requestId}
   :mode==='cancel'?{p_club_id:value.clubId,p_member_id:value.memberId,p_request_id:value.requestId}
   :{p_club_id:value.clubId,p_member_id:value.memberId,p_request_id:value.requestId,p_expected_name:value.expectedName,p_expected_card:value.expectedCard,p_full_name:value.fullName,p_member_card_id:value.memberCardId,p_reason:value.reason}));
  if(response.error)return {status:'unknown'};
  if(mode==='read'&&response.data===null)return {status:'absent'};
  const packet=response.data;
  if(object(packet)&&packet.state==='cancelled'&&uuid(packet.id)&&packet.actor_id===value.actorId&&packet.club_id===value.clubId
   &&packet.request_id===value.requestId&&packet.member_id===value.memberId&&typeof packet.created_at==='string'&&Number.isFinite(Date.parse(packet.created_at)))
   return {status:'cancelled',receipt:packet as unknown as CardIssuanceCancellation};
  const receipt=validateCardIssuanceReceipt(value,response.data);
  return receipt?{status:'confirmed',receipt}:{status:'unknown'};
 }catch{return {status:'unknown'};}
}
