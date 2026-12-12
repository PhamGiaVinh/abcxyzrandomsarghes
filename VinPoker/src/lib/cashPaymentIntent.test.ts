import {afterEach,expect,it,vi} from 'vitest';
import {cashPaymentJournalKey,readCashPaymentJournal,persistCashPaymentIntent,settleCashPaymentIntent,validateCashPaymentOutcome,resolveCashPaymentIntent,type CashPaymentIntent} from './cashPaymentIntent';
const intent:CashPaymentIntent={actor_id:'e1120000-0000-4000-8000-000000000001',club_id:'e1120000-0000-4000-8000-000000000002',tournament_id:'e1120000-0000-4000-8000-000000000003',registration_id:'e1120000-0000-4000-8000-000000000004',amount:10000,request_id:'e1120000-0000-4000-8000-000000000005'};
afterEach(()=>{localStorage.clear();vi.useRealTimers();});
const manual={...intent,workflow:'manual_bank_record_v1',bank_account_id:'e1120000-0000-4000-8000-000000000011',bank_reference:'TEST-MANUAL-BANK',note:null} as unknown as CashPaymentIntent;
const manualPayload={version:1,operation:'record',actor_id:intent.actor_id,club_id:intent.club_id,tournament_id:intent.tournament_id,registration_id:intent.registration_id,amount:intent.amount,request_id:intent.request_id,bank_account_id:'e1120000-0000-4000-8000-000000000011',bank_reference:'TEST-MANUAL-BANK',note:null};
const manualMatch={...intent,workflow:'manual_bank_reconcile_v1',manual_receipt_id:'e1120000-0000-4000-8000-000000000013',bank_transaction_id:'e1120000-0000-4000-8000-000000000014',expected_token:'a'.repeat(32)} as unknown as CashPaymentIntent;
const matchPayload={version:1,operation:'reconcile',actor_id:intent.actor_id,club_id:intent.club_id,request_id:intent.request_id,manual_receipt_id:'e1120000-0000-4000-8000-000000000013',bank_transaction_id:'e1120000-0000-4000-8000-000000000014',expected_token:'a'.repeat(32)};
it.each([manual,manualMatch])('fences manual-bank operations with the same pending cash journal',value=>{
 persistCashPaymentIntent(localStorage,value);expect(readCashPaymentJournal(localStorage,intent.actor_id,intent.club_id)?.intent).toEqual(value);
 expect(()=>persistCashPaymentIntent(localStorage,intent)).toThrow('UNRESOLVED');
});
it.each([[manual,manualPayload],[manualMatch,matchPayload]])('dispatches the exact manual-bank native payload without journal-only metadata',async(value,payload)=>{
 const rpc=vi.fn().mockResolvedValue({data:{ok:true,status:'unknown',intent:payload},error:null});
 expect(await resolveCashPaymentIntent(rpc,value as CashPaymentIntent,'read')).toEqual({status:'unknown'});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_cashier_manual_bank_intent_v1',{p_intent:payload,p_action:'read'});
});
it('validates manual declaration identity, amount and original movement before settling',()=>{
 const result={ok:true,manual_receipt_id:'e1120000-0000-4000-8000-000000000013',movement_id:'e1120000-0000-4000-8000-000000000015',amount:10000,payment_state:'paid',received:10000,remaining:0,reconciliation_state:'pending'};
 expect(validateCashPaymentOutcome(manual,{ok:true,status:'recorded',intent:manualPayload,result}).status).toBe('recorded');
 for(const change of[{amount:9999},{movement_id:null},{reconciliation_state:'reconciled'},{received:1},{remaining:-1}])expect(validateCashPaymentOutcome(manual,{ok:true,status:'recorded',intent:manualPayload,result:{...result,...change}})).toEqual({status:'unknown'});
});
it('validates the exact server candidate and reconciled receipt without inventing another movement',()=>{
 const result={ok:true,manual_receipt_id:matchPayload.manual_receipt_id,bank_transaction_id:matchPayload.bank_transaction_id,amount:10000,reconciliation_state:'reconciled'};
 expect(validateCashPaymentOutcome(manualMatch,{ok:true,status:'recorded',intent:matchPayload,result}).status).toBe('recorded');
 expect(validateCashPaymentOutcome(manualMatch,{ok:true,status:'recorded',intent:matchPayload,result:{...result,bank_transaction_id:crypto.randomUUID()}})).toEqual({status:'unknown'});
 expect(validateCashPaymentOutcome(manualMatch,{ok:true,status:'cancelled',intent:matchPayload,result:{ok:false,error:'manual_bank_intent_cancelled'}}).status).toBe('cancelled');
});
it('retains exact pending intent and prevents overwrite or stale settlement',()=>{
 persistCashPaymentIntent(localStorage,intent);
 expect(readCashPaymentJournal(localStorage,intent.actor_id,intent.club_id)?.intent).toEqual(intent);
 expect(()=>persistCashPaymentIntent(localStorage,{...intent,request_id:crypto.randomUUID()})).toThrow('UNRESOLVED');
 expect(()=>settleCashPaymentIntent(localStorage,{...intent,amount:11000})).toThrow('CHANGED');
 settleCashPaymentIntent(localStorage,intent);
 const next={...intent,request_id:crypto.randomUUID()};persistCashPaymentIntent(localStorage,next);
 expect(()=>settleCashPaymentIntent(localStorage,intent)).toThrow('CHANGED');
});
it('blocks corrupt journal and silent storage failures',()=>{
 const key=cashPaymentJournalKey(intent.actor_id,intent.club_id);localStorage.setItem(key,'{');
 expect(()=>persistCashPaymentIntent(localStorage,intent)).toThrow();localStorage.clear();
 expect(()=>persistCashPaymentIntent({getItem:()=>null,setItem:()=>{}},intent)).toThrow('WRITE_FAILED');
});
it.each(['actor_id','club_id','tournament_id','registration_id','amount','request_id'] as const)('rejects a mismatched receipt %s',field=>{
 expect(validateCashPaymentOutcome(intent,{ok:true,status:'recorded',intent:{...intent,[field]:field==='amount'?11000:crypto.randomUUID()},result:{ok:true}})).toEqual({status:'unknown'});
});
it('distinguishes terminal rejection/cancellation from recorded cash',()=>{
 expect(validateCashPaymentOutcome(intent,{ok:true,status:'rejected',intent,result:{ok:false,error:'amount_exceeds_remaining'}}).status).toBe('rejected');
 expect(validateCashPaymentOutcome(intent,{ok:true,status:'cancelled',intent,result:{ok:false,error:'cash_intent_cancelled'}}).status).toBe('cancelled');
 expect(validateCashPaymentOutcome(intent,{ok:true,status:'recorded',intent,result:{ok:false,error:'denied'}}).status).toBe('unknown');
});
it('bounds a hung request without retrying or changing the key',async()=>{
 vi.useFakeTimers();const rpc=vi.fn().mockReturnValue(new Promise(()=>{}));const pending=resolveCashPaymentIntent(rpc,intent,'record');
 await vi.advanceTimersByTimeAsync(20001);expect(await pending).toEqual({status:'unknown'});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_cashier_cash_buyin_intent_v1',{p_intent:intent,p_action:'record'});
});
const funding={actor_id:intent.actor_id,club_id:intent.club_id,tournament_id:intent.tournament_id,
 workflow:'v04_funding_v2',buyin_intent_id:'e1120000-0000-4000-8000-000000000006',amount:10000,request_id:intent.request_id} as unknown as CashPaymentIntent;
it('uses one durable journal for legacy registrations and funding quotes in both directions',()=>{
 persistCashPaymentIntent(localStorage,funding);
 expect(readCashPaymentJournal(localStorage,intent.actor_id,intent.club_id)?.intent).toEqual(funding);
 expect(()=>persistCashPaymentIntent(localStorage,intent)).toThrow('UNRESOLVED');settleCashPaymentIntent(localStorage,funding);
 persistCashPaymentIntent(localStorage,intent);expect(()=>persistCashPaymentIntent(localStorage,funding)).toThrow('UNRESOLVED');
});
it('dispatches a funding command without pretending the quote is a registration',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:{ok:true,status:'cancelled',intent:funding,result:{ok:false,error:'cash_intent_cancelled'}},error:null});
 expect(await resolveCashPaymentIntent(rpc,funding,'cancel')).toMatchObject({status:'cancelled'});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_cashier_funding_cash_intent_v2',{p_intent:funding,p_action:'cancel'});
 expect(funding).not.toHaveProperty('registration_id');
});
it('does not settle a funding command from a generic recorded boolean without its receipt and money fact',()=>{
 expect(validateCashPaymentOutcome(funding,{ok:true,status:'recorded',intent:funding,result:{ok:true}})).toEqual({status:'unknown'});
});

const cashReturn={...funding,workflow:'v04_cash_return_v2',return_action:'return_surplus',reason:'TEST surplus return',evidence:'TEST cash handed to customer'} as unknown as CashPaymentIntent;
it('retains a cash-return intent in the shared journal and blocks another receipt or return',()=>{
 persistCashPaymentIntent(localStorage,cashReturn);
 expect(readCashPaymentJournal(localStorage,intent.actor_id,intent.club_id)?.intent).toEqual(cashReturn);
 expect(()=>persistCashPaymentIntent(localStorage,funding)).toThrow('UNRESOLVED');
 expect(()=>persistCashPaymentIntent(localStorage,intent)).toThrow('UNRESOLVED');
});
it('routes return read/cancel recovery with its exact original reason and evidence',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:{ok:true,status:'cancelled',intent:cashReturn,result:{ok:false,error:'cash_intent_cancelled'}},error:null});
 expect(await resolveCashPaymentIntent(rpc,cashReturn,'cancel')).toMatchObject({status:'cancelled'});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_cashier_return_cash_intent_v2',{p_intent:cashReturn,p_action:'cancel'});
});

const bankAck={actor_id:intent.actor_id,club_id:intent.club_id,tournament_id:intent.tournament_id,amount:10000,request_id:intent.request_id,
 workflow:'v04_bank_return_v2',buyin_intent_id:'e1120000-0000-4000-8000-000000000006',bank_return_request_id:'e1120000-0000-4000-8000-000000000008',
 bank_reference:'TEST-BANK-ACK',evidence:'TEST outside-bank receipt'} as unknown as CashPaymentIntent;
const bankFunding={...funding,workflow:'v04_bank_funding_v2',bank_transaction_id:'e1120000-0000-4000-8000-000000000012',
 reason:'TEST selected verified bank receipt',evidence:'TEST incoming provider record checked'} as unknown as CashPaymentIntent;
it('persists manual incoming bank matching in the same journal and fences all other money commands',()=>{
 persistCashPaymentIntent(localStorage,bankFunding);
 expect(readCashPaymentJournal(localStorage,intent.actor_id,intent.club_id)?.intent).toEqual(bankFunding);
 for(const other of [intent,funding,cashReturn,bankAck])expect(()=>persistCashPaymentIntent(localStorage,other)).toThrow('UNRESOLVED');
 expect(()=>persistCashPaymentIntent(localStorage,{...bankFunding,reason:''} as CashPaymentIntent)).toThrow('INVALID');
});
it('routes manual incoming bank recovery and accepts only its own cancellation contract',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:{ok:true,status:'cancelled',intent:bankFunding,result:{ok:false,error:'bank_funding_command_cancelled'}},error:null});
 expect(await resolveCashPaymentIntent(rpc,bankFunding,'cancel')).toMatchObject({status:'cancelled'});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_cashier_funding_bank_intent_v2',{p_intent:bankFunding,p_action:'cancel'});
 expect(validateCashPaymentOutcome(bankFunding,{ok:true,status:'cancelled',intent:bankFunding,result:{ok:false,error:'cash_intent_cancelled'}})).toEqual({status:'unknown'});
 expect(validateCashPaymentOutcome(bankFunding,{ok:true,status:'recorded',intent:bankFunding,result:{ok:true}})).toEqual({status:'unknown'});
 expect(validateCashPaymentOutcome(bankFunding,{ok:true,status:'rejected',intent:{...bankFunding,bank_transaction_id:crypto.randomUUID()},result:{ok:false,error:'bank_snapshot_changed'}})).toEqual({status:'unknown'});
});
it('keeps a pending bank acknowledgement in the SAME money journal and blocks cash commands',()=>{
 persistCashPaymentIntent(localStorage,bankAck);expect(readCashPaymentJournal(localStorage,intent.actor_id,intent.club_id)?.intent).toEqual(bankAck);
 expect(()=>persistCashPaymentIntent(localStorage,cashReturn)).toThrow('UNRESOLVED');
 expect(()=>persistCashPaymentIntent(localStorage,intent)).toThrow('UNRESOLVED');
});
it('dispatches the exact bank acknowledgement through read recovery',async()=>{
 const rpc=vi.fn().mockResolvedValue({data:{ok:true,status:'unknown',intent:bankAck},error:null});
 expect(await resolveCashPaymentIntent(rpc,bankAck,'read')).toEqual({status:'unknown'});
 expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_cashier_bank_return_intent_v2',{p_intent:bankAck,p_action:'read'});
});
it('verifies the original paid bank request, reference, amount and movement before settling',()=>{
 const result={ok:true,status:'paid',bank_return_request_id:'e1120000-0000-4000-8000-000000000008',
  request_id:'e1120000-0000-4000-8000-000000000009',intent_id:'e1120000-0000-4000-8000-000000000006',club_id:intent.club_id,tournament_id:intent.tournament_id,
  amount:10000,amount_paid:10000,bank_reference:'TEST-BANK-ACK',paid_at:'2026-12-07T00:00:00Z',movement_id:'e1120000-0000-4000-8000-000000000010',
  source_receipts:[{movement_id:'e1120000-0000-4000-8000-000000000011',bank_transaction_id:'e1120000-0000-4000-8000-000000000012',amount:10000,verified_at:'2026-12-07T00:00:00Z'}]};
 expect(validateCashPaymentOutcome(bankAck,{ok:true,status:'recorded',intent:bankAck,result})).toMatchObject({status:'recorded'});
 for(const change of [{amount_paid:0},{bank_reference:'OTHER-REF'},{movement_id:null},{source_receipts:[]}])
  expect(validateCashPaymentOutcome(bankAck,{ok:true,status:'recorded',intent:bankAck,result:{...result,...change}})).toEqual({status:'unknown'});
 expect(validateCashPaymentOutcome(bankAck,{ok:true,status:'cancelled',intent:bankAck,result:{ok:false,error:'cash_intent_cancelled'}})).toEqual({status:'unknown'});
});
