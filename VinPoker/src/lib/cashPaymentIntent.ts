import { canonicalVoiceJson } from './trackerVoice/canonicalRequest';
import { waitForManualPlayerResponse } from './floorManualPlayerIntent';
import {buyinIntentReceipt} from '../components/tournament/buyinIntentContract';

type CashIdentity={actor_id:string;club_id:string;tournament_id:string;amount:number;request_id:string};
export type CashReturnDetails={return_action:'return_surplus'|'cancel_intent';reason:string;evidence:string};
export type BankReturnDetails={bank_return_request_id:string;bank_reference:string;evidence:string};
export type BankFundingDetails={bank_transaction_id:string;reason:string;evidence:string};
export type ManualBankDetails=
  {workflow:'manual_bank_record_v1';bank_account_id:string;bank_reference:string;note:string|null}
  |{workflow:'manual_bank_reconcile_v1';manual_receipt_id:string;bank_transaction_id:string;expected_token:string};
export type CashPaymentIntent = CashIdentity & (
  {registration_id:string;workflow?:never;buyin_intent_id?:never}
  |{workflow:'v04_funding_v2';buyin_intent_id:string;registration_id?:never}
  |({workflow:'v04_cash_return_v2';buyin_intent_id:string;registration_id?:never}&CashReturnDetails)
  |({workflow:'v04_bank_return_v2';buyin_intent_id:string;registration_id?:never}&BankReturnDetails)
  |({workflow:'v04_bank_funding_v2';buyin_intent_id:string;registration_id?:never}&BankFundingDetails)
  |(ManualBankDetails&{registration_id:string;buyin_intent_id?:never}));
type Journal = {state:'pending'|'settled';intent:CashPaymentIntent};
type Store = Pick<Storage,'getItem'|'setItem'>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function validIntent(v:unknown):v is CashPaymentIntent {
  if(!object(v)||![v.actor_id,v.club_id,v.tournament_id,v.request_id].every(uuid)
    ||typeof v.amount!=='number'||!Number.isSafeInteger(v.amount)||v.amount<=0)return false;
  if(v.workflow==='manual_bank_record_v1')return Object.keys(v).length===10&&uuid(v.registration_id)&&uuid(v.bank_account_id)
    &&typeof v.bank_reference==='string'&&/^[A-Z0-9][A-Z0-9._/-]{3,119}$/.test(v.bank_reference)
    &&(v.note===null||(typeof v.note==='string'&&v.note.length<=500));
  if(v.workflow==='manual_bank_reconcile_v1')return Object.keys(v).length===10&&uuid(v.registration_id)
    &&uuid(v.manual_receipt_id)&&uuid(v.bank_transaction_id)&&typeof v.expected_token==='string'&&/^[a-f0-9]{32}$/.test(v.expected_token);
  if(v.workflow==='v04_bank_return_v2')return Object.keys(v).length===10&&uuid(v.buyin_intent_id)
    &&uuid(v.bank_return_request_id)&&!('registration_id'in v)
    &&typeof v.bank_reference==='string'&&v.bank_reference===v.bank_reference.trim()
    &&v.bank_reference.length>=4&&v.bank_reference.length<=2000
    &&typeof v.evidence==='string'&&v.evidence===v.evidence.trim()&&v.evidence.length>=8&&v.evidence.length<=2000;
  if(v.workflow==='v04_cash_return_v2'||v.workflow==='v04_bank_funding_v2')return Object.keys(v).length===10&&uuid(v.buyin_intent_id)&&!('registration_id'in v)
    &&(v.workflow==='v04_bank_funding_v2'?uuid(v.bank_transaction_id):['return_surplus','cancel_intent'].includes(String(v.return_action)))
    &&[v.reason,v.evidence].every(value=>typeof value==='string'&&value===value.trim()&&value.length>=8&&value.length<=2000);
  return v.workflow==='v04_funding_v2'
    ? Object.keys(v).length===7&&uuid(v.buyin_intent_id)&&!('registration_id'in v)
    : Object.keys(v).length===6&&uuid(v.registration_id)&&!('workflow'in v)&&!('buyin_intent_id'in v);
}
export const cashPaymentJournalKey=(actor:string,club:string)=>`vp:cash-payment:v1:${actor}:${club}`;
export function readCashPaymentJournal(storage:Store,actor:string,club:string):Journal|null {
  const raw=storage.getItem(cashPaymentJournalKey(actor,club));if(raw===null)return null;
  const value:unknown=JSON.parse(raw);
  if(!object(value)||Object.keys(value).length!==2||!['pending','settled'].includes(String(value.state))
    ||!validIntent(value.intent)||value.intent.actor_id!==actor||value.intent.club_id!==club)
    throw new Error('CASH_JOURNAL_INVALID');
  return value as Journal;
}
/** Call while holding the origin-wide Web Lock for this actor/club. */
export function persistCashPaymentIntent(storage:Store,intent:CashPaymentIntent):void {
  if(!validIntent(intent))throw new Error('CASH_JOURNAL_INVALID');
  const prior=readCashPaymentJournal(storage,intent.actor_id,intent.club_id);
  if(prior?.state==='pending')throw new Error('CASH_INTENT_UNRESOLVED');
  const key=cashPaymentJournalKey(intent.actor_id,intent.club_id),raw=canonicalVoiceJson({state:'pending',intent});
  storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw new Error('CASH_JOURNAL_WRITE_FAILED');
}
/** A settled marker fences late replies; never overwrite another intent. */
export function settleCashPaymentIntent(storage:Store,intent:CashPaymentIntent):void {
  const prior=readCashPaymentJournal(storage,intent.actor_id,intent.club_id);
  if(!prior||canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(intent))throw new Error('CASH_JOURNAL_CHANGED');
  const key=cashPaymentJournalKey(intent.actor_id,intent.club_id),raw=canonicalVoiceJson({state:'settled',intent});
  storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw new Error('CASH_JOURNAL_SETTLE_FAILED');
}
export type CashPaymentOutcome = {status:'unknown'}|{status:'recorded'|'rejected'|'cancelled';result:Record<string,unknown>};
function manualBankPayload(intent:CashPaymentIntent):Record<string,unknown>|null {
  const identity={version:1,actor_id:intent.actor_id,club_id:intent.club_id,request_id:intent.request_id};
  if(intent.workflow==='manual_bank_record_v1')return {...identity,operation:'record',tournament_id:intent.tournament_id,
    registration_id:intent.registration_id,amount:intent.amount,bank_account_id:intent.bank_account_id,bank_reference:intent.bank_reference,note:intent.note};
  if(intent.workflow==='manual_bank_reconcile_v1')return {...identity,operation:'reconcile',manual_receipt_id:intent.manual_receipt_id,
    bank_transaction_id:intent.bank_transaction_id,expected_token:intent.expected_token};
  return null;
}
export function validateCashPaymentOutcome(intent:CashPaymentIntent,value:unknown):CashPaymentOutcome {
  const manual=manualBankPayload(intent);
  if(!validIntent(intent)||!object(value)||value.ok!==true||!object(value.intent)||(!manual&&!validIntent(value.intent))
    ||canonicalVoiceJson(value.intent)!==canonicalVoiceJson(manual??intent))return {status:'unknown'};
  if(value.status==='unknown')return {status:'unknown'};
  const result=value.result;if(!object(result))return {status:'unknown'};
  if(value.status==='recorded'&&result.ok===true){
    if(intent.workflow==='manual_bank_record_v1'&&(!uuid(result.manual_receipt_id)||!uuid(result.movement_id)
      ||result.amount!==intent.amount||result.reconciliation_state!=='pending'||!['paid','partial'].includes(String(result.payment_state))
      ||typeof result.received!=='number'||!Number.isSafeInteger(result.received)||result.received<intent.amount
      ||typeof result.remaining!=='number'||!Number.isSafeInteger(result.remaining)||result.remaining<0))return {status:'unknown'};
    if(intent.workflow==='manual_bank_reconcile_v1'&&(result.manual_receipt_id!==intent.manual_receipt_id
      ||result.bank_transaction_id!==intent.bank_transaction_id||result.amount!==intent.amount||result.reconciliation_state!=='reconciled'))return {status:'unknown'};
    if(intent.workflow==='v04_bank_return_v2'){
      if(result.status!=='paid'||result.bank_return_request_id!==intent.bank_return_request_id
        ||result.intent_id!==intent.buyin_intent_id||result.club_id!==intent.club_id||result.tournament_id!==intent.tournament_id
        ||result.amount!==intent.amount||result.amount_paid!==intent.amount||result.bank_reference!==intent.bank_reference
        ||!uuid(result.movement_id)||typeof result.paid_at!=='string'||!Number.isFinite(Date.parse(result.paid_at))
        ||!Array.isArray(result.source_receipts)||!result.source_receipts.length)return {status:'unknown'};
      let total=0;const movements=new Set<string>();
      for(const source of result.source_receipts){
        if(!object(source)||!uuid(source.movement_id)||!uuid(source.bank_transaction_id)||movements.has(source.movement_id)
          ||typeof source.amount!=='number'||!Number.isSafeInteger(source.amount)||source.amount<=0
          ||typeof source.verified_at!=='string'||!Number.isFinite(Date.parse(source.verified_at)))return {status:'unknown'};
        movements.add(source.movement_id);total+=source.amount;
      }
      if(total!==intent.amount)return {status:'unknown'};
    }
    if(intent.workflow==='v04_funding_v2'||intent.workflow==='v04_cash_return_v2'||intent.workflow==='v04_bank_funding_v2'){
      const receipt=buyinIntentReceipt.safeParse(result);
      if(!receipt.success||!uuid(intent.workflow==='v04_cash_return_v2'?result.return_movement_id:result.movement_id)||receipt.data.intent_id!==intent.buyin_intent_id
        ||receipt.data.club_id!==intent.club_id||receipt.data.tournament_id!==intent.tournament_id)return {status:'unknown'};
    }
    return {status:'recorded',result};
  }
  if(value.status==='rejected'&&result.ok===false&&typeof result.error==='string'&&result.error)return {status:'rejected',result};
  if(intent.workflow!=='v04_bank_return_v2'&&value.status==='cancelled'&&result.ok===false
    &&result.error===(manual?'manual_bank_intent_cancelled':intent.workflow==='v04_bank_funding_v2'?'bank_funding_command_cancelled':'cash_intent_cancelled'))return {status:'cancelled',result};
  return {status:'unknown'};
}
export async function resolveCashPaymentIntent(rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>,intent:CashPaymentIntent,action:'record'|'read'|'cancel'):Promise<CashPaymentOutcome> {
  try {
    if(!validIntent(intent))return {status:'unknown'};
    if(intent.workflow==='v04_bank_return_v2'&&action==='cancel')return {status:'unknown'};
    const manual=manualBankPayload(intent);
    const name=manual?'resolve_cashier_manual_bank_intent_v1':intent.workflow==='v04_bank_funding_v2'?'resolve_cashier_funding_bank_intent_v2':intent.workflow==='v04_bank_return_v2'?'resolve_cashier_bank_return_intent_v2':intent.workflow==='v04_cash_return_v2'?'resolve_cashier_return_cash_intent_v2':intent.workflow==='v04_funding_v2'?'resolve_cashier_funding_cash_intent_v2':'resolve_cashier_cash_buyin_intent_v1';
    const response=await waitForManualPlayerResponse(Promise.resolve(rpc(name,{p_intent:manual??intent,p_action:action})));
    return response.error?{status:'unknown'}:validateCashPaymentOutcome(intent,response.data);
  }catch{return {status:'unknown'};}
}

export type ManualBankConfirmation={actorId:string;clubId:string;tournamentId:string;registrationId:string;
 manualReceiptId:string;bankReference:string;amount:number;received:number;remaining:number;
 placement:null|{entryId:string;playerName:string;receiptCode:string;tableNumber:number;seatNumber:number}};

/** Read-only acknowledgement of an intent-validated outcome, independent of the next worklist refresh. */
export function manualBankConfirmation(actorId:string,clubId:string,intent:CashPaymentIntent,outcome:CashPaymentOutcome):ManualBankConfirmation|null{
 if(intent.workflow!=='manual_bank_record_v1'||intent.actor_id!==actorId||intent.club_id!==clubId||outcome.status!=='recorded')return null;
 const result=outcome.result;
 if(result.ok!==true||!uuid(result.manual_receipt_id)||!uuid(result.movement_id)||result.amount!==intent.amount
  ||typeof result.received!=='number'||(!Number.isSafeInteger(result.received)||result.received<intent.amount)
  ||typeof result.remaining!=='number'||(!Number.isSafeInteger(result.remaining)||result.remaining<0))return null;
 const seat=result.seating;
 const text=(s:unknown):s is string=>typeof s==='string'&&s.trim().length>0;
 const placement=result.payment_state==='paid'&&result.remaining===0&&object(seat)&&seat.ok===true&&seat.registration_id===intent.registration_id&&uuid(seat.entry_id)
  &&text(seat.display_name)&&text(seat.receipt_code)
  &&typeof seat.table_number==='number'&&Number.isSafeInteger(seat.table_number)&&seat.table_number>0
  &&typeof seat.seat_number==='number'&&Number.isSafeInteger(seat.seat_number)&&seat.seat_number>0
  ?{entryId:seat.entry_id,playerName:seat.display_name,receiptCode:seat.receipt_code,tableNumber:seat.table_number,seatNumber:seat.seat_number}:null;
 return{actorId,clubId,tournamentId:intent.tournament_id,registrationId:intent.registration_id,
  manualReceiptId:result.manual_receipt_id,bankReference:intent.bank_reference,amount:intent.amount,
  received:result.received,remaining:result.remaining,placement};
}
