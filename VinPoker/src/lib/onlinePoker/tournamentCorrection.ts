import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {ticketIntentKey,ticketReceiptSchema} from './tournamentTicket';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const vnd=z.string().regex(/^(0|[1-9][0-9]*)$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n);
const reason=z.string().trim().min(8).max(500),operation=z.enum(['request','approve']);
const subjectSchema=z.object({ticketId:id,targetTournamentId:id,entryId:id,recipientPlayerId:id,recipientName:z.string().nullable(),targetName:z.string().min(1),entryPriceVnd:vnd,buyInVnd:vnd,feeVnd:vnd}).strict();
const payloadSchema=z.object({ticketId:id,correctionRequestId:id.nullable(),reason}).strict();
const intentSchema=z.object({version:z.literal(1),actorId:id,backend:z.string(),clubId:id,requestId:id,operation,payload:payloadSchema,expected:subjectSchema}).strict();
export type CorrectionSubject=z.infer<typeof subjectSchema>;
export type CorrectionIntent=z.infer<typeof intentSchema>;
export type CorrectionSelection={subject:CorrectionSubject;correctionRequestId:string|null;canApprove:boolean;blockedByParticipation:boolean};
const held=z.object({status:z.literal('held'),ticketId:id,requestId:id,requestedBy:id,reason,recordedAt:z.string().datetime({offset:true})});
const reversed=z.object({status:z.literal('reversed'),ticketId:id,requestId:id,correctionRequestId:id,registrationId:id,entryId:id,seatId:id,receiptId:id,approvedBy:id,reason,recordedAt:z.string().datetime({offset:true}),targetDebitVnd:vnd,sourceCreditVnd:vnd});
const rejection=z.enum(['satellite_correction_requires_redemption','satellite_correction_transfer_missing','satellite_reversal_ticket_not_redeemed','satellite_ticket_already_reversed','satellite_reversal_evidence_not_ready','satellite_reversal_unsafe_after_play_or_move','satellite_reversal_after_floor_arrival']);
type Effective=z.infer<typeof ticketReceiptSchema>;
export type CorrectionProof={kind:'missing'}|{kind:'rejected';reason:string;effectiveReceipt:Effective|null}|{kind:'confirmed';originalReceipt:z.infer<typeof held>|z.infer<typeof reversed>;effectiveReceipt:Effective};
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Client=SupabaseClient<Database>;
function validateSubject(value:CorrectionSubject){
 const s=subjectSchema.parse(value);if(BigInt(s.buyInVnd)<=0n||BigInt(s.buyInVnd)+BigInt(s.feeVnd)!==BigInt(s.entryPriceVnd))throw Error('CORRECTION_PRICE_CHANGED');return s;
}
export function correctionIntentKey(actorId:string,backend:string,clubId:string){return ticketIntentKey(actorId,backend,clubId).replace(':ticket-redeem:',':ticket-correction:');}
function parseIntent(raw:string,actorId:string,backend:string,clubId:string):CorrectionIntent{
 correctionIntentKey(actorId,backend,clubId);const i=intentSchema.parse(JSON.parse(raw));validateSubject(i.expected);
 if(i.actorId!==actorId||i.backend!==backend||i.clubId!==clubId||i.payload.ticketId!==i.expected.ticketId||
  (i.operation==='request'&&i.payload.correctionRequestId!==null)||(i.operation==='approve'&&i.payload.correctionRequestId===null))throw Error('CORRECTION_INTENT_CHANGED');return i;
}
export function captureCorrectionIntent(op:'request'|'approve',selection:CorrectionSelection,actorId:string,backend:string,clubId:string,requestId:string,explicitReason:string):CorrectionIntent{
 if(op==='approve'&&(!selection.canApprove||selection.blockedByParticipation))throw Error('CORRECTION_OWNER_APPROVAL_UNAVAILABLE');
 const expected=validateSubject(selection.subject);
 return parseIntent(JSON.stringify({version:1,actorId,backend,clubId,requestId,operation:op,payload:{ticketId:expected.ticketId,correctionRequestId:selection.correctionRequestId,reason:explicitReason},expected}),actorId,backend,clubId);
}
export function readCorrectionIntent(storage:Store,actorId:string,backend:string,clubId:string){const raw=storage.getItem(correctionIntentKey(actorId,backend,clubId));return{raw,intent:raw===null?null:parseIntent(raw,actorId,backend,clubId)};}
function locked<T>(locks:Pick<LockManager,'request'>|undefined,key:string,work:()=>T,signal?:AbortSignal):Promise<T>{
 if(!locks)return Promise.reject(Error('CORRECTION_STORAGE_LOCK_UNAVAILABLE'));return signal?locks.request(key,{signal},work):locks.request(key,work);
}
export function saveCorrectionIntent(storage:Store,locks:Pick<LockManager,'request'>|undefined,intent:CorrectionIntent,signal?:AbortSignal){
 const key=correctionIntentKey(intent.actorId,intent.backend,intent.clubId);
 return locked(locks,key,()=>{const raw=JSON.stringify(parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId));if(storage.getItem(key)!==null)throw Error('CORRECTION_INTENT_EXISTS');storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('CORRECTION_INTENT_SAVE_FAILED');return raw;},signal);
}
export function clearCorrectionIntent(storage:Store,locks:Pick<LockManager,'request'>|undefined,intent:CorrectionIntent,expectedRaw:string,signal?:AbortSignal){
 const key=correctionIntentKey(intent.actorId,intent.backend,intent.clubId);
 return locked(locks,key,()=>{if(storage.getItem(key)!==expectedRaw)throw Error('CORRECTION_INTENT_CHANGED');const old=parseIntent(expectedRaw,intent.actorId,intent.backend,intent.clubId);if(JSON.stringify(old)!==JSON.stringify(intent))throw Error('CORRECTION_INTENT_CHANGED');storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('CORRECTION_INTENT_CLEAR_FAILED');},signal);
}
export function parseCorrectionProof(value:unknown,intent:CorrectionIntent):CorrectionProof{
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId),p=z.object({version:z.literal(1),operation,actorId:id,clubId:id,requestId:id,ticketId:id,payload:payloadSchema,status:z.enum(['missing','confirmed','rejected']),reason:z.string().nullable(),originalReceipt:z.unknown(),effectiveReceipt:ticketReceiptSchema.nullable()}).parse(value);
 if(p.operation!==i.operation||p.actorId!==i.actorId||p.clubId!==i.clubId||p.requestId!==i.requestId||p.ticketId!==i.payload.ticketId||JSON.stringify(p.payload)!==JSON.stringify(i.payload))throw Error('CORRECTION_PROOF_CHANGED');
 const effective=p.effectiveReceipt,s=i.expected;
 if(effective&&(effective.ticketId!==s.ticketId||effective.targetTournamentId!==s.targetTournamentId||effective.entryId!==s.entryId||effective.redeemedForPlayerId!==s.recipientPlayerId||effective.buyInVnd!==s.buyInVnd||effective.feeVnd!==s.feeVnd||effective.sourceDebitVnd!==s.entryPriceVnd||effective.targetCreditVnd!==s.entryPriceVnd))throw Error('CORRECTION_RECEIPT_CHANGED');
 if(p.status==='missing'){if(p.originalReceipt!==null||effective!==null||p.reason!==null)throw Error('CORRECTION_PROOF_CHANGED');return{kind:'missing'};}
 if(p.status==='rejected'){if(p.originalReceipt!==null)throw Error('CORRECTION_PROOF_CHANGED');return{kind:'rejected',reason:rejection.parse(p.reason),effectiveReceipt:effective};}
 if(p.reason!==null||!effective)throw Error('CORRECTION_RECEIPT_UNAVAILABLE');
 const originalReceipt=i.operation==='request'?held.parse(p.originalReceipt):reversed.parse(p.originalReceipt);
 if(originalReceipt.ticketId!==s.ticketId||originalReceipt.requestId!==i.requestId||originalReceipt.reason!==i.payload.reason)throw Error('CORRECTION_RECEIPT_CHANGED');
 if(originalReceipt.status==='held'){if(originalReceipt.requestedBy!==i.actorId)throw Error('CORRECTION_ACTOR_CHANGED');}
 else if(originalReceipt.approvedBy!==i.actorId||originalReceipt.correctionRequestId!==i.payload.correctionRequestId||originalReceipt.entryId!==s.entryId||originalReceipt.registrationId!==effective.registrationId||originalReceipt.seatId!==effective.seatId||originalReceipt.receiptId!==effective.receiptId||originalReceipt.targetDebitVnd!==s.entryPriceVnd||originalReceipt.sourceCreditVnd!==s.entryPriceVnd||effective.status!=='reversed'||effective.reversalRequestId!==i.requestId)throw Error('CORRECTION_REVERSAL_CHANGED');
 return{kind:'confirmed',originalReceipt,effectiveReceipt:effective};
}
const queueItem=z.object({correctionRequestId:id,ticketId:id,reason,requestedBy:id,requesterName:z.string().nullable(),requestedAt:z.string().datetime({offset:true}),sourceTournamentId:id,sourceName:z.string().min(1),targetTournamentId:id,targetName:z.string().min(1),recipientPlayerId:id,recipientName:z.string().nullable(),entryId:id,entryNumber:z.number().int().positive(),entryPriceVnd:vnd,buyInVnd:vnd,feeVnd:vnd,receivedSeat:z.boolean(),blockedByParticipation:z.boolean(),status:z.enum(['held','reversed']),reversalRequestId:id.nullable()});
const queueSchema=z.object({version:z.literal(1),actorId:id,clubId:id,canApprove:z.boolean(),offset:z.number().int().min(0).max(100000),total:vnd,items:z.array(queueItem).max(25)});
export type CorrectionQueue=z.infer<typeof queueSchema>;
export type CorrectionQueueItem=z.infer<typeof queueItem>;
export function parseCorrectionQueue(value:unknown,actorId:string,clubId:string,offset:number):CorrectionQueue{
 const q=queueSchema.parse(value);
 if(q.actorId!==actorId||q.clubId!==clubId||q.offset!==offset||BigInt(q.total)<BigInt(q.items.length)||new Set(q.items.map(r=>r.correctionRequestId)).size!==q.items.length||q.items.some(r=>(!q.canApprove&&r.requestedBy!==actorId)||(r.receivedSeat&&!r.blockedByParticipation)||(r.status==='held')!==(r.reversalRequestId===null)))throw Error('CORRECTION_QUEUE_CHANGED');
 for(const r of q.items)validateSubject({ticketId:r.ticketId,targetTournamentId:r.targetTournamentId,entryId:r.entryId,recipientPlayerId:r.recipientPlayerId,recipientName:r.recipientName,targetName:r.targetName,entryPriceVnd:r.entryPriceVnd,buyInVnd:r.buyInVnd,feeVnd:r.feeVnd});return q;
}
async function call(client:Client,name:string,args:Record<string,unknown>,signal:AbortSignal):Promise<unknown>{
 if(signal.aborted)throw new DOMException('Aborted','AbortError');const{data,error}=await client.rpc(name as never,args as never).abortSignal(signal);if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw Object.assign(Error('CORRECTION_UNCONFIRMED'),{code:error.code,reason:error.code==='42501'?'not_allowed':'unconfirmed'});return data;
}
export async function resolveCorrection(client:Client,intent:CorrectionIntent,action:'apply'|'read',signal:AbortSignal){
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId);
 return parseCorrectionProof(await call(client,'op_satellite_resolve_correction_v1',{p_operation:i.operation,p_intent:i.payload,p_request_id:i.requestId,p_action:action,p_expected_actor_id:i.actorId,p_expected_club_id:i.clubId},signal),i);
}
export async function readCorrectionQueue(client:Client,actorId:string,clubId:string,offset:number,signal:AbortSignal){
 return parseCorrectionQueue(await call(client,'op_satellite_get_correction_queue_v1',{p_expected_actor_id:actorId,p_expected_club_id:clubId,p_offset:offset},signal),actorId,clubId,offset);
}
