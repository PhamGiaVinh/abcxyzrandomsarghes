import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {intentKey} from './tournamentIntent';

const id=z.string().uuid().transform(v=>v.toLowerCase()),hash=z.string().regex(/^[a-f0-9]{64}$/);
const vnd=z.string().regex(/^(0|[1-9][0-9]*)$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n);
const receipt=z.object({ok:z.literal(true),status:z.enum(['redeemed','reversed']),ticketId:id,sourceTournamentId:id,targetTournamentId:id,winnerPlayerId:id,redeemedForPlayerId:id,
 registrationId:id,entryId:id,seatId:id.nullable(),receiptId:id,receiptCode:z.string().min(1),sourceDebitVnd:vnd,targetCreditVnd:vnd,buyInVnd:vnd,feeVnd:vnd,effectiveRequestId:id,redeemedBy:id,reversalRequestId:id.nullable()});
const verified=z.object({version:z.literal(1),actorId:id,clubId:id,ticketId:id,codeHash:hash,status:z.enum(['issued','redeemed','voided','reversed']),serial:z.number().int().positive(),
 winnerPlayerId:id,winnerName:z.string().nullable(),targetTournamentId:id,targetTournamentName:z.string().min(1),targetEntryPriceVnd:vnd,targetBuyInVnd:vnd,targetFeeVnd:vnd,redeemedForPlayerId:id.nullable(),effectiveReceipt:receipt.nullable()});
const choice=z.object({playerId:id,displayName:z.string().nullable(),entryMode:z.enum(['fresh','reentry','unavailable']),sourceEntryId:id.nullable(),latestEntryNumber:z.number().int().positive().nullable(),latestEntryStatus:z.string().nullable()});
const choicesSchema=z.object({version:z.literal(1),actorId:id,clubId:id,ticketId:id,targetTournamentId:id,query:z.string(),choices:z.array(choice).max(20)});
const payload=z.object({ticketId:id,targetTournamentId:id,codeHash:hash,redeemedForPlayerId:id,sourceEntryId:id.nullable()}).strict();
const intentSchema=z.object({version:z.literal(1),actorId:id,backend:z.string(),clubId:id,requestId:id,operation:z.literal('redeem'),payload,
 expected:z.object({winnerPlayerId:id,recipientName:z.string().nullable(),targetName:z.string().min(1),buyInVnd:vnd,feeVnd:vnd,entryPriceVnd:vnd}).strict()}).strict();
export type TicketView=z.infer<typeof verified>;
export type BearerChoices=z.infer<typeof choicesSchema>;
export type TicketIntent=z.infer<typeof intentSchema>;
export type TicketReceipt=z.infer<typeof receipt>;
export {receipt as ticketReceiptSchema};
export type TicketProof={kind:'missing'}|{kind:'rejected';reason:string}|{kind:'confirmed';originalReceipt:TicketReceipt;effectiveReceipt:TicketReceipt};
type Client=SupabaseClient<Database>;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Locks=Pick<LockManager,'request'>;
const rejection=z.enum(['satellite_redeem_request_conflict','satellite_ticket_not_current','satellite_ticket_or_target_not_ready','satellite_player_already_seated','satellite_initial_entry_already_exists','satellite_reentry_not_eligible','satellite_reentry_confirm_unavailable','satellite_redeem_effective_intent_conflict','satellite_ticket_target_changed']);

export function parseTicketView(value:unknown,actorId:string,clubId:string):TicketView{
 const v=verified.parse(value);
 if(v.actorId!==actorId||v.clubId!==clubId||BigInt(v.targetBuyInVnd)<=0n||BigInt(v.targetBuyInVnd)+BigInt(v.targetFeeVnd)!==BigInt(v.targetEntryPriceVnd))throw Error('TICKET_VIEW_CHANGED');
 return v;
}
export function parseBearerChoices(value:unknown,view:TicketView,query:string):BearerChoices{
 const v=choicesSchema.parse(value);
 if(v.actorId!==view.actorId||v.clubId!==view.clubId||v.ticketId!==view.ticketId||v.targetTournamentId!==view.targetTournamentId||v.query!==query.trim()||new Set(v.choices.map(c=>c.playerId)).size!==v.choices.length)throw Error('TICKET_CHOICES_CHANGED');
 if(v.choices.some(c=>(c.entryMode==='fresh'&&(c.sourceEntryId!==null||c.latestEntryNumber!==null||c.latestEntryStatus!==null))||(c.entryMode==='reentry'&&(!c.sourceEntryId||!c.latestEntryNumber||c.latestEntryStatus!=='busted'))))throw Error('TICKET_ENTRY_CHOICE_CHANGED');
 return v;
}
export function ticketIntentKey(actorId:string,backend:string,clubId:string){return intentKey(actorId,backend,clubId).replace(':tournament-intent:',':ticket-redeem:');}
function parseIntent(raw:string,actorId:string,backend:string,clubId:string):TicketIntent{
 ticketIntentKey(actorId,backend,clubId);const i=intentSchema.parse(JSON.parse(raw));
 if(i.actorId!==actorId||i.backend!==backend||i.clubId!==clubId||BigInt(i.expected.buyInVnd)<=0n||BigInt(i.expected.buyInVnd)+BigInt(i.expected.feeVnd)!==BigInt(i.expected.entryPriceVnd))throw Error('TICKET_INTENT_SCOPE_CHANGED');return i;
}
export function captureTicketIntent(view:TicketView,options:BearerChoices,selectedPlayerId:string,backend:string,requestId:string,activeTournamentId:string|null,currentCodeHash:string):TicketIntent{
 const v=parseTicketView(view,view.actorId,view.clubId),list=parseBearerChoices(options,v,options.query),selected=list.choices.find(c=>c.playerId===selectedPlayerId);
 if(v.status!=='issued'||activeTournamentId!==v.targetTournamentId||currentCodeHash!==v.codeHash||!selected||selected.entryMode==='unavailable')throw Error('TICKET_NOT_READY');
 return parseIntent(JSON.stringify({version:1,actorId:v.actorId,backend,clubId:v.clubId,requestId,operation:'redeem',
  payload:{ticketId:v.ticketId,targetTournamentId:v.targetTournamentId,codeHash:v.codeHash,redeemedForPlayerId:selected.playerId,sourceEntryId:selected.sourceEntryId},
  expected:{winnerPlayerId:v.winnerPlayerId,recipientName:selected.displayName,targetName:v.targetTournamentName,buyInVnd:v.targetBuyInVnd,feeVnd:v.targetFeeVnd,entryPriceVnd:v.targetEntryPriceVnd}}),v.actorId,backend,v.clubId);
}
export async function hashTicketCode(code:string):Promise<string>{
 const canonical=id.parse(code.trim());if(!globalThis.crypto?.subtle)throw Error('TICKET_CRYPTO_UNAVAILABLE');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export function readTicketIntent(storage:Store,actorId:string,backend:string,clubId:string){
 const raw=storage.getItem(ticketIntentKey(actorId,backend,clubId));return{raw,intent:raw===null?null:parseIntent(raw,actorId,backend,clubId)};
}
function lockedStore<T>(locks:Locks|undefined,key:string,work:()=>T,signal?:AbortSignal):Promise<T>{
 if(!locks)return Promise.reject(Error('TICKET_STORAGE_LOCK_UNAVAILABLE'));return signal?locks.request(key,{signal},work):locks.request(key,work);
}
export function saveTicketIntent(storage:Store,locks:Locks|undefined,intent:TicketIntent,signal?:AbortSignal):Promise<string>{
 const key=ticketIntentKey(intent.actorId,intent.backend,intent.clubId);
 return lockedStore(locks,key,()=>{const raw=JSON.stringify(parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId));if(storage.getItem(key)!==null)throw Error('TICKET_INTENT_EXISTS');storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('TICKET_INTENT_SAVE_FAILED');return raw;},signal);
}
export function clearTicketIntent(storage:Store,locks:Locks|undefined,intent:TicketIntent,expectedRaw:string,signal?:AbortSignal):Promise<void>{
 const key=ticketIntentKey(intent.actorId,intent.backend,intent.clubId);
 return lockedStore(locks,key,()=>{if(storage.getItem(key)!==expectedRaw)throw Error('TICKET_INTENT_CHANGED');const old=parseIntent(expectedRaw,intent.actorId,intent.backend,intent.clubId);if(JSON.stringify(old)!==JSON.stringify(intent))throw Error('TICKET_INTENT_CHANGED');storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('TICKET_INTENT_CLEAR_FAILED');},signal);
}
export function parseTicketProof(value:unknown,intent:TicketIntent):TicketProof{
 const p=z.object({version:z.literal(1),operation:z.literal('redeem'),actorId:id,clubId:id,requestId:id,ticketId:id,targetTournamentId:id,payload,status:z.enum(['confirmed','rejected','missing']),reason:z.string().nullable(),originalReceipt:z.unknown(),effectiveReceipt:z.unknown()}).parse(value);
 if(p.actorId!==intent.actorId||p.clubId!==intent.clubId||p.requestId!==intent.requestId||p.ticketId!==intent.payload.ticketId||p.targetTournamentId!==intent.payload.targetTournamentId||JSON.stringify(p.payload)!==JSON.stringify(intent.payload))throw Error('TICKET_PROOF_SCOPE_CHANGED');
 if(p.status!=='confirmed'){
  if(p.originalReceipt!==null||p.effectiveReceipt!==null)throw Error('TICKET_PROOF_CHANGED');
  if(p.status==='missing'){if(p.reason!==null)throw Error('TICKET_PROOF_CHANGED');return{kind:'missing'};}
  return{kind:'rejected',reason:rejection.parse(p.reason)};
 }
 if(p.reason!==null)throw Error('TICKET_PROOF_CHANGED');
 const originalReceipt=receipt.parse(p.originalReceipt),effectiveReceipt=receipt.parse(p.effectiveReceipt);
 for(const r of[originalReceipt,effectiveReceipt]){
  if(r.ticketId!==intent.payload.ticketId||r.targetTournamentId!==intent.payload.targetTournamentId||r.winnerPlayerId!==intent.expected.winnerPlayerId||r.redeemedForPlayerId!==intent.payload.redeemedForPlayerId||
   r.buyInVnd!==intent.expected.buyInVnd||r.feeVnd!==intent.expected.feeVnd||r.sourceDebitVnd!==intent.expected.entryPriceVnd||r.targetCreditVnd!==intent.expected.entryPriceVnd)throw Error('TICKET_RECEIPT_CHANGED');
 }
 if(originalReceipt.entryId!==effectiveReceipt.entryId||originalReceipt.registrationId!==effectiveReceipt.registrationId||originalReceipt.receiptId!==effectiveReceipt.receiptId||originalReceipt.effectiveRequestId!==effectiveReceipt.effectiveRequestId)throw Error('TICKET_EFFECTIVE_RECEIPT_CHANGED');
 return{kind:'confirmed',originalReceipt,effectiveReceipt};
}
const identity=(actorId:string,clubId:string)=>({p_expected_actor_id:actorId,p_expected_club_id:clubId});
async function call(client:Client,name:string,args:Record<string,unknown>,signal:AbortSignal):Promise<unknown>{
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 const{data,error}=await client.rpc(name as never,args as never).abortSignal(signal);if(signal.aborted)throw new DOMException('Aborted','AbortError');
 if(error)throw Object.assign(Error('TICKET_RESULT_UNCONFIRMED'),{reason:error.code==='42501'?'not_allowed':error.code==='23514'&&error.message==='satellite_seating_failed: no_table_available'?'target_table_required':'unconfirmed'});return data;
}
export async function verifyTicket(client:Client,code:string,actorId:string,clubId:string,signal:AbortSignal){
 return parseTicketView(await call(client,'op_satellite_verify_ticket_v1',{...identity(actorId,clubId),p_code:id.parse(code.trim())},signal),actorId,clubId);
}
export async function readBearerChoices(client:Client,view:TicketView,query:string,signal:AbortSignal){
 return parseBearerChoices(await call(client,'op_satellite_get_bearer_choices_v1',{...identity(view.actorId,view.clubId),p_ticket_id:view.ticketId,p_query:query.trim()},signal),view,query);
}
export async function readTicketReceipt(client:Client,intent:TicketIntent,signal:AbortSignal){
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId);
 return parseTicketProof(await call(client,'op_satellite_get_redemption_receipt_v1',{...identity(i.actorId,i.clubId),p_intent:i.payload,p_request_id:i.requestId},signal),i);
}
export async function applyTicketIntent(client:Client,intent:TicketIntent,code:string,signal:AbortSignal){
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId),currentCode=id.parse(code.trim());
 if(await hashTicketCode(currentCode)!==i.payload.codeHash)throw Error('TICKET_RESCAN_CHANGED');
 return parseTicketProof(await call(client,'op_satellite_redeem_ticket_v1',{...identity(i.actorId,i.clubId),p_intent:i.payload,p_request_id:i.requestId,p_current_code:currentCode},signal),i);
}
const issued=z.object({version:z.literal(1),actorId:id,clubId:id,tournamentId:id,resultId:id,resultRevision:z.string().regex(/^[1-9][0-9]*$/),tickets:z.array(z.object({ticketId:id,serial:z.number().int().positive(),position:z.number().int().positive(),winnerPlayerId:id,winnerName:z.string().nullable(),code:id.nullable(),status:z.enum(['issued','redeemed','voided','reversed']),targetTournamentId:id,targetTournamentName:z.string().min(1)}))});
export type IssuedTickets=z.infer<typeof issued>;
export async function readIssuedTickets(client:Client,tournamentId:string,actorId:string,clubId:string,signal:AbortSignal):Promise<IssuedTickets>{
 const v=issued.parse(await call(client,'op_tournament_get_issued_tickets_v1',{...identity(actorId,clubId),p_tournament_id:tournamentId},signal));
 if(v.actorId!==actorId||v.clubId!==clubId||v.tournamentId!==tournamentId||new Set(v.tickets.map(t=>t.ticketId)).size!==v.tickets.length)throw Error('ISSUED_TICKET_SCOPE_CHANGED');return v;
}
