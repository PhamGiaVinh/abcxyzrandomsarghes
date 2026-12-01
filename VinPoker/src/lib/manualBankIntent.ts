import {canonicalVoiceJson} from './trackerVoice/canonicalRequest';
import {readCashPaymentJournal} from './cashPaymentIntent';
import {waitForManualPlayerResponse} from './floorManualPlayerIntent';

type Context={version:1;actor_id:string;club_id:string;request_id:string};
export type ManualBankIntent=Context&({operation:'record';tournament_id:string;registration_id:string;
 bank_account_id:string;bank_reference:string;amount:number;note:string|null}|{operation:'reconcile';
 manual_receipt_id:string;bank_transaction_id:string;expected_token:string});
type Journal={state:'pending'|'settled';intent:ManualBankIntent};
type Store=Pick<Storage,'getItem'|'setItem'>;
export type ManualBankReceipt={id:string;club_id:string;tournament_id:string;registration_id:string;bank_account_id:string;
 account_number:string;bank_reference:string;amount:number;note:string|null;created_at:string;bank_transaction_id:string|null;
 reconciliation_state:'pending'|'reconciled';reference_code:string|null;tournament_name:string|null};
export type ManualBankWorkspace={version:1;club_id:string;registration_id:string|null;as_of:string;pending_count:number;pending_amount:number;can_record:boolean;can_reconcile:boolean;
 accounts:Array<{id:string;club_id:string;label:string;account_number:string}>;receipts:ManualBankReceipt[];
 bank:null|{id:string;club_id:string;amount:number;account_number:string;status:string;api_verified_at:string;txn_ref:string|null;provider_txn_id:string;reference_code:string|null};
 matches:Array<{manual_receipt_id:string;expected_token:string}>};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const nonnegative=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0;
const nullableText=(v:unknown)=>v===null||typeof v==='string';
const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const token=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const reference=(v:unknown)=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9._/-]{3,119}$/.test(v);
export const normalizeManualBankReference=(value:string)=>value.replace(/\s+/g,'').toUpperCase();
function validIntent(v:unknown):v is ManualBankIntent{
 if(!object(v)||v.version!==1||![v.actor_id,v.club_id,v.request_id].every(uuid))return false;
 if(v.operation==='record')return Object.keys(v).length===11&&[v.tournament_id,v.registration_id,v.bank_account_id].every(uuid)
  &&reference(v.bank_reference)&&money(v.amount)&&nullableText(v.note)&&(v.note===null||(v.note as string).length<=500);
 return v.operation==='reconcile'&&Object.keys(v).length===8&&[v.manual_receipt_id,v.bank_transaction_id].every(uuid)&&token(v.expected_token);
}
export function parseManualBankWorkspace(value:unknown,club:string,bankId:string|null,registrationId:string|null=null):ManualBankWorkspace{
 const invalid=()=>{throw new Error('MANUAL_BANK_WORKSPACE_UNVERIFIED');};
 if(!object(value)||value.version!==1||value.club_id!==club||value.registration_id!==registrationId||typeof value.can_record!=='boolean'||typeof value.can_reconcile!=='boolean'
 ||!date(value.as_of)||!nonnegative(value.pending_count)||!nonnegative(value.pending_amount)
 ||!Array.isArray(value.accounts)||!Array.isArray(value.receipts)||!Array.isArray(value.matches))return invalid();
 const ids=new Set<string>(),accountIds=new Set<string>();let shownPending=0,shownAmount=0;
 for(const a of value.accounts){if(!object(a)||!uuid(a.id)||a.club_id!==club||!text(a.label)||!text(a.account_number)||accountIds.has(a.id))return invalid();accountIds.add(a.id);}
 for(const r of value.receipts){
  if(!object(r)||![r.id,r.tournament_id,r.registration_id,r.bank_account_id].every(uuid)||r.club_id!==club
  ||!text(r.account_number)||!reference(r.bank_reference)||!money(r.amount)||!nullableText(r.note)||!date(r.created_at)
  ||!nullableText(r.reference_code)||!nullableText(r.tournament_name)||!['pending','reconciled'].includes(String(r.reconciliation_state))
  ||!(r.bank_transaction_id===null||uuid(r.bank_transaction_id))
  ||(registrationId!==null&&r.registration_id!==registrationId)
  ||(r.bank_transaction_id===null)!==(r.reconciliation_state==='pending')||ids.has(r.id as string))return invalid();
  ids.add(r.id as string);
  if(r.reconciliation_state==='pending'){shownPending++;shownAmount+=r.amount as number;}
 }
 if(!Number.isSafeInteger(shownAmount)||(value.pending_count as number)<shownPending||(value.pending_amount as number)<shownAmount)return invalid();
 if(value.bank!==null){const b=value.bank;if(!object(b)||bankId===null||b.id!==bankId||b.club_id!==club
  ||!nullableText(b.txn_ref)||!text(b.provider_txn_id)||!money(b.amount)||!text(b.account_number)||!nullableText(b.reference_code)||!['unmatched','matched','ignored'].includes(String(b.status))||!date(b.api_verified_at))return invalid();}
 const seen=new Set<string>();
 for(const m of value.matches){if(!object(m)||!uuid(m.manual_receipt_id)||!ids.has(m.manual_receipt_id)||!token(m.expected_token)
  ||value.bank===null||seen.has(m.manual_receipt_id))return invalid();
  const r=value.receipts.find(r=>object(r)&&r.id===m.manual_receipt_id),b=value.bank as Record<string,unknown>;
  if(!object(r)||r.reconciliation_state!=='pending'||r.amount!==b.amount||r.account_number!==b.account_number
   ||![b.txn_ref,b.provider_txn_id].some(ref=>typeof ref==='string'&&normalizeManualBankReference(ref)===r.bank_reference)
   ||typeof r.reference_code!=='string'||typeof b.reference_code!=='string'||r.reference_code.toUpperCase()!==b.reference_code.toUpperCase())return invalid();
  seen.add(m.manual_receipt_id);}
 return value as ManualBankWorkspace;
}
export const manualBankJournalKey=(actor:string,club:string)=>`vp:manual-bank:v1:${actor}:${club}`;
export function readManualBankJournal(storage:Store,actor:string,club:string):Journal|null{
 const raw=storage.getItem(manualBankJournalKey(actor,club));if(raw===null)return null;
 const value:unknown=JSON.parse(raw);
 if(!object(value)||Object.keys(value).length!==2||!['pending','settled'].includes(String(value.state))||!validIntent(value.intent)
 ||value.intent.actor_id!==actor||value.intent.club_id!==club)throw new Error('MANUAL_BANK_JOURNAL_INVALID');
 return value as Journal;
}
/** Use the SAME origin-wide Web Lock as cashPaymentJournalKey(actor,club). */
export function persistManualBankIntent(storage:Store,intent:ManualBankIntent):void{
 if(!validIntent(intent))throw new Error('MANUAL_BANK_JOURNAL_INVALID');
 if(readCashPaymentJournal(storage,intent.actor_id,intent.club_id)?.state==='pending')throw new Error('CASH_INTENT_UNRESOLVED');
 if(readManualBankJournal(storage,intent.actor_id,intent.club_id)?.state==='pending')throw new Error('MANUAL_BANK_INTENT_UNRESOLVED');
 const key=manualBankJournalKey(intent.actor_id,intent.club_id),raw=canonicalVoiceJson({state:'pending',intent});
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw new Error('MANUAL_BANK_JOURNAL_WRITE_FAILED');
}
export function settleManualBankIntent(storage:Store,intent:ManualBankIntent):void{
 const prior=readManualBankJournal(storage,intent.actor_id,intent.club_id);
 if(!prior||canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(intent))throw new Error('MANUAL_BANK_JOURNAL_CHANGED');
 const key=manualBankJournalKey(intent.actor_id,intent.club_id),raw=canonicalVoiceJson({state:'settled',intent});
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw new Error('MANUAL_BANK_JOURNAL_SETTLE_FAILED');
}
export type ManualBankRpc=(name:string,args:Record<string,unknown>,signal?:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>;
export type ManualBankOutcome={status:'unknown';verifiedMissing?:boolean}|{status:'recorded'|'rejected'|'cancelled';result:Record<string,unknown>};
export type ManualBankConfirmation={actorId:string;clubId:string;tournamentId:string;registrationId:string;
 manualReceiptId:string;bankReference:string;amount:number;received:number;remaining:number;
 placement:null|{entryId:string;playerName:string;receiptCode:string;tableNumber:number;seatNumber:number}};

/** Read-only acknowledgement of an intent-validated outcome, independent of the next worklist refresh. */
export function manualBankConfirmation(actorId:string,clubId:string,intent:ManualBankIntent,outcome:ManualBankOutcome):ManualBankConfirmation|null{
 if(intent.operation!=='record'||intent.actor_id!==actorId||intent.club_id!==clubId||outcome.status!=='recorded')return null;
 const result=outcome.result;
 if(result.ok!==true||!uuid(result.manual_receipt_id)||!uuid(result.movement_id)||result.amount!==intent.amount
  ||typeof result.received!=='number'||!nonnegative(result.received)
  ||typeof result.remaining!=='number'||!nonnegative(result.remaining))return null;
 const seat=result.seating;
 const placement=object(seat)&&seat.ok===true&&seat.registration_id===intent.registration_id&&uuid(seat.entry_id)
  &&text(seat.display_name)&&text(seat.receipt_code)
  &&typeof seat.table_number==='number'&&Number.isSafeInteger(seat.table_number)
  &&typeof seat.seat_number==='number'&&Number.isSafeInteger(seat.seat_number)&&seat.seat_number>0
  ?{entryId:seat.entry_id,playerName:seat.display_name,receiptCode:seat.receipt_code,tableNumber:seat.table_number,seatNumber:seat.seat_number}:null;
 return{actorId,clubId,tournamentId:intent.tournament_id,registrationId:intent.registration_id,
  manualReceiptId:result.manual_receipt_id,bankReference:intent.bank_reference,amount:intent.amount,
  received:result.received,remaining:result.remaining,placement};
}
export function validateManualBankOutcome(intent:ManualBankIntent,value:unknown):ManualBankOutcome{
 if(!object(value)||value.ok!==true||!validIntent(value.intent)||canonicalVoiceJson(intent)!==canonicalVoiceJson(value.intent))return{status:'unknown'};
 if(value.status==='unknown')return{status:'unknown',verifiedMissing:true};
 const result=value.result;if(!object(result))return{status:'unknown'};
 if(value.status==='recorded'&&result.ok===true){
  if(intent.operation==='record'&&uuid(result.manual_receipt_id)&&uuid(result.movement_id)&&result.amount===intent.amount
   &&['paid','partial'].includes(String(result.payment_state))&&nonnegative(result.received)&&nonnegative(result.remaining)
   &&result.reconciliation_state==='pending')return{status:'recorded',result};
  if(intent.operation==='reconcile'&&result.manual_receipt_id===intent.manual_receipt_id&&result.bank_transaction_id===intent.bank_transaction_id
   &&money(result.amount)&&result.reconciliation_state==='reconciled'&&!Object.prototype.hasOwnProperty.call(result,'movement_id'))return{status:'recorded',result};
 }
 if(value.status==='rejected'&&result.ok===false&&text(result.error))return{status:'rejected',result};
 if(value.status==='cancelled'&&result.ok===false&&result.error==='manual_bank_intent_cancelled')return{status:'cancelled',result};
 return{status:'unknown'};
}
export async function resolveManualBankIntent(rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>,intent:ManualBankIntent,
 action:'record'|'read'|'cancel'):Promise<ManualBankOutcome>{
 try{const response=await waitForManualPlayerResponse(Promise.resolve(rpc('resolve_cashier_manual_bank_intent_v1',{p_intent:intent,p_action:action})));
  return response.error?{status:'unknown'}:validateManualBankOutcome(intent,response.data);
 }catch{return{status:'unknown'};}
}
