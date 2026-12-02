import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {intentKey} from './tournamentIntent';

const id=z.string().uuid(),epoch=z.string().regex(/^[1-9][0-9]*$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n),seat=z.number().int().min(1).max(10);
const positions=z.object({buttonSeat:seat,sbPosition:seat,sbSeat:seat.nullable(),bbSeat:seat,deadButton:z.boolean(),deadSb:z.boolean()});
const decision=positions.extend({decisionId:id,handNo:epoch,runtimeEpoch:epoch,tableEpoch:epoch,roundNo:epoch,reason:z.string().min(5).max(500),confirmedBy:id,confirmedAt:z.string().min(1)});
const placement=z.object({version:z.literal(1),actorId:id,tableId:id,tournamentId:id,phase:z.enum(['prepared','running','paused','awaiting_td','complete']),runtimeEpoch:epoch,tableEpoch:epoch,roundNo:epoch.nullable(),roundState:z.enum(['open','awaiting_td','complete']).nullable(),status:z.enum(['waiting_for_round','hand_started','confirmed','placement_required','not_required']),placementRequired:z.boolean(),expectedHandNo:epoch.optional(),handId:id.nullish(),buttonChoices:z.array(positions).max(10),confirmedPlacement:decision.nullable()});
const intentSchema=z.object({version:z.literal(1),kind:z.literal('blind'),actorId:id,backend:z.string(),tableId:id,requestId:id,payload:z.object({runtimeEpoch:epoch,tableEpoch:epoch,roundNo:epoch,expectedHandNo:epoch,buttonSeat:seat,reason:z.string().trim().min(5).max(500)}).strict()}).strict();
const proof=z.object({version:z.literal(1),status:z.literal('confirmed'),actorId:id,tableId:id,tournamentId:id,requestId:id,decision,alreadyConfirmed:z.boolean(),replayed:z.boolean()});
export type BlindPlacement=z.infer<typeof placement>;
export type BlindIntent=z.infer<typeof intentSchema>;
type Client=SupabaseClient<Database>;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Locks=Pick<LockManager,'request'>;

export function blindPlacementScope(v:BlindPlacement|null):string{
 return v?.status==='placement_required'?JSON.stringify([v.actorId,v.tableId,v.runtimeEpoch,v.tableEpoch,v.roundNo,v.expectedHandNo,v.buttonChoices]):'none';
}

export function parseBlindPlacement(value:unknown,tableId:string,actorId:string):BlindPlacement{
 const v=placement.parse(value);
 if(v.actorId!==actorId||v.tableId!==tableId||new Set(v.buttonChoices.map(x=>x.buttonSeat)).size!==v.buttonChoices.length)throw Error('BLIND_SCOPE_CHANGED');
 if(v.status==='placement_required'&&(!v.placementRequired||!v.roundNo||!v.expectedHandNo||BigInt(v.expectedHandNo)<2n||v.handId||!v.buttonChoices.length||v.confirmedPlacement))throw Error('BLIND_CONTEXT_CHANGED');
 if(v.confirmedPlacement&&(v.confirmedPlacement.runtimeEpoch!==v.runtimeEpoch||v.confirmedPlacement.tableEpoch!==v.tableEpoch||v.confirmedPlacement.roundNo!==v.roundNo||v.confirmedPlacement.handNo!==v.expectedHandNo))throw Error('BLIND_CONTEXT_CHANGED');
 return v;
}
export function blindIntentKey(actorId:string,backend:string,tableId:string):string{
 return intentKey(actorId,backend,tableId).replace(':tournament-intent:',':tournament-blind:');
}
function parseIntent(raw:string,actorId:string,backend:string,tableId:string):BlindIntent{
 blindIntentKey(actorId,backend,tableId);const intent=intentSchema.parse(JSON.parse(raw));
 if(intent.actorId!==actorId||intent.backend!==backend||intent.tableId!==tableId)throw Error('BLIND_INTENT_SCOPE_CHANGED');
 return intent;
}
export function captureBlindIntent(v:BlindPlacement,backend:string,requestId:string,buttonSeat:number,reason:string):BlindIntent{
 if(v.status!=='placement_required'||!v.placementRequired||!v.roundNo||!v.expectedHandNo||!v.buttonChoices.some(x=>x.buttonSeat===buttonSeat))throw Error('BLIND_CHOICE_CHANGED');
 return parseIntent(JSON.stringify({version:1,kind:'blind',actorId:v.actorId,backend,tableId:v.tableId,requestId,payload:{runtimeEpoch:v.runtimeEpoch,tableEpoch:v.tableEpoch,roundNo:v.roundNo,expectedHandNo:v.expectedHandNo,buttonSeat,reason:reason.trim()}}),v.actorId,backend,v.tableId);
}
export function readBlindIntent(storage:Store,actorId:string,backend:string,tableId:string){
 const raw=storage.getItem(blindIntentKey(actorId,backend,tableId));
 return {raw,intent:raw===null?null:parseIntent(raw,actorId,backend,tableId)};
}
function locked<T>(locks:Locks|undefined,key:string,work:()=>T,signal?:AbortSignal):Promise<T>{
 if(!locks)return Promise.reject(Error('BLIND_STORAGE_LOCK_UNAVAILABLE'));
 return signal?locks.request(key,{signal},work):locks.request(key,work);
}
export function saveBlindIntent(storage:Store,locks:Locks|undefined,intent:BlindIntent,signal?:AbortSignal):Promise<string>{
 const key=blindIntentKey(intent.actorId,intent.backend,intent.tableId);
 return locked(locks,key,()=>{
  const raw=JSON.stringify(parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.tableId));
  if(storage.getItem(key)!==null)throw Error('BLIND_INTENT_EXISTS');
  storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('BLIND_INTENT_SAVE_FAILED');return raw;
 },signal);
}
export function clearBlindIntent(storage:Store,locks:Locks|undefined,intent:BlindIntent,expectedRaw:string,signal?:AbortSignal):Promise<void>{
 const key=blindIntentKey(intent.actorId,intent.backend,intent.tableId);
 return locked(locks,key,()=>{
  if(storage.getItem(key)!==expectedRaw)throw Error('BLIND_INTENT_CHANGED');
  const stored=parseIntent(expectedRaw,intent.actorId,intent.backend,intent.tableId),expected=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.tableId);
  if(JSON.stringify(stored)!==JSON.stringify(expected))throw Error('BLIND_INTENT_CHANGED');
  storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('BLIND_INTENT_CLEAR_FAILED');
 },signal);
}
function unavailable(error:{code?:string}|null):Error{
 return Object.assign(Error('BLIND_RESULT_UNCONFIRMED'),{code:['42501','22023','23505','PT409'].includes(error?.code??'')?error.code:'unavailable'});
}
export async function readBlindPlacement(client:Client,tableId:string,actorId:string,signal:AbortSignal):Promise<BlindPlacement>{
 const{data,error}=await client.rpc('op_tournament_get_blind_placement_v2' as never,{p_table_id:tableId,p_expected_actor_id:actorId} as never).abortSignal(signal);
 if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw unavailable(error);
 return parseBlindPlacement(data,tableId,actorId);
}
/** May apply only this original decision, or recover its immutable receipt. */
export async function confirmBlindIntent(client:Client,intent:BlindIntent,signal:AbortSignal){
 const p=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.tableId).payload;
 const{data,error}=await client.rpc('op_tournament_confirm_blind_placement_v2' as never,{p_table_id:intent.tableId,p_runtime_epoch:p.runtimeEpoch,p_table_epoch:p.tableEpoch,p_round_no:p.roundNo,p_expected_hand_no:p.expectedHandNo,p_button_seat:p.buttonSeat,p_reason:p.reason,p_request_id:intent.requestId,p_expected_actor_id:intent.actorId} as never).abortSignal(signal);
 if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw unavailable(error);
 const r=proof.parse(data),d=r.decision;
 if(r.actorId!==intent.actorId||r.tableId!==intent.tableId||r.requestId!==intent.requestId||d.runtimeEpoch!==p.runtimeEpoch||d.tableEpoch!==p.tableEpoch||d.roundNo!==p.roundNo||d.handNo!==p.expectedHandNo||d.buttonSeat!==p.buttonSeat||d.reason!==p.reason)throw Error('BLIND_RECEIPT_CHANGED');
 return d;
}
