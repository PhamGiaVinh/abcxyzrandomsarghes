import {describe,it,expect} from 'vitest';
import {parseManualBankWorkspace,normalizeManualBankReference,validateManualBankOutcome,
 manualBankJournalKey,readManualBankJournal,persistManualBankIntent,settleManualBankIntent,
 type ManualBankIntent} from './manualBankIntent';
import {cashPaymentJournalKey} from './cashPaymentIntent';

const id=(n:number)=>`37100000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),registration=id(3),tour=id(4),account=id(5),manual=id(6),bank=id(7),movement=id(8);
const record:ManualBankIntent={version:1,operation:'record',actor_id:actor,club_id:club,tournament_id:tour,
 registration_id:registration,bank_account_id:account,bank_reference:'FT-100K-TEST',amount:100000,note:null,request_id:id(9)};
const reconcile:ManualBankIntent={version:1,operation:'reconcile',actor_id:actor,club_id:club,
 manual_receipt_id:manual,bank_transaction_id:bank,expected_token:'a'.repeat(32),request_id:id(10)};
const workspace=()=>({version:1,club_id:club,registration_id:null,as_of:'2026-11-30T16:01:00Z',pending_count:1,pending_amount:100000,can_record:true,can_reconcile:true,
 accounts:[{id:account,club_id:club,label:'TEST BANK',account_number:'TEST_ACCOUNT'}],
 receipts:[{id:manual,club_id:club,tournament_id:tour,registration_id:registration,bank_account_id:account,
  account_number:'TEST_ACCOUNT',bank_reference:'FT-100K-TEST',amount:100000,note:null,created_at:'2026-11-30T16:00:00Z',
  bank_transaction_id:null,reconciliation_state:'pending',reference_code:'VINREG-TEST',tournament_name:'TEST tour'}],
 bank:{id:bank,club_id:club,amount:100000,account_number:'TEST_ACCOUNT',status:'unmatched',txn_ref:null,provider_txn_id:'FT-100K-TEST',api_verified_at:'2026-11-30T16:01:00Z',reference_code:'VINREG-TEST'},
 matches:[{manual_receipt_id:manual,expected_token:'a'.repeat(32)}]});
const result={ok:true,manual_receipt_id:manual,movement_id:movement,amount:100000,
 payment_state:'paid',received:100000,remaining:0,reconciliation_state:'pending'};
const store=()=>{const values=new Map<string,string>();return{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};};
describe('manual bank public trust boundary',()=>{
 it('keeps a verified pending receipt distinct from a reconciled bank transfer',()=>{
  expect(parseManualBankWorkspace(workspace(),club,bank).receipts[0].reconciliation_state).toBe('pending');
 });
 it('normalizes a physical bank reference before persisting an intent',()=>{
  expect(normalizeManualBankReference('  ft 123-ab / 45 ')).toBe('FT123-AB/45');
 });
 it.each(['scope','account','receipt','bank','fraction','duplicate','match','physical_reference','date','flag'])('rejects a corrupt or foreign workspace: %s',kind=>{
  const value=workspace();
  if(kind==='scope')value.club_id=id(99);
  if(kind==='account')value.accounts[0].club_id=id(99);
  if(kind==='receipt')value.receipts[0].club_id=id(99);
  if(kind==='bank')value.bank.id=id(99);
  if(kind==='fraction')value.receipts[0].amount=0.1;
  if(kind==='duplicate')value.receipts.push({...value.receipts[0]});
  if(kind==='match')value.matches[0].manual_receipt_id=id(99);
  if(kind==='physical_reference')Reflect.set(value.bank,'provider_txn_id','DIFFERENT');
  if(kind==='date')value.receipts[0].created_at='invalid';
  if(kind==='flag')Reflect.deleteProperty(value,'can_record');
  expect(()=>parseManualBankWorkspace(value,club,bank)).toThrow();
 });
 it('accepts only a receipt bound to the original record intent and amount',()=>{
  expect(validateManualBankOutcome(record,{ok:true,intent:record,status:'recorded',result}).status).toBe('recorded');
  expect(validateManualBankOutcome(record,{ok:true,intent:record,status:'recorded',result:{...result,amount:200000}}).status).toBe('unknown');
  expect(validateManualBankOutcome(record,{ok:true,intent:{...record,club_id:id(99)},status:'recorded',result}).status).toBe('unknown');
 });
 it('does not accept an association response for a different bank or a new movement',()=>{
  const linked={ok:true,manual_receipt_id:manual,bank_transaction_id:bank,amount:100000,reconciliation_state:'reconciled'};
  expect(validateManualBankOutcome(reconcile,{ok:true,intent:reconcile,status:'recorded',result:linked}).status).toBe('recorded');
  expect(validateManualBankOutcome(reconcile,{ok:true,intent:reconcile,status:'recorded',result:{...linked,bank_transaction_id:id(99)}}).status).toBe('unknown');
  expect(validateManualBankOutcome(reconcile,{ok:true,intent:reconcile,status:'recorded',result:{...linked,movement_id:movement}}).status).toBe('unknown');
 });
 it('retains the identical request across reload and refuses another operation until settled',()=>{
  const s=store();persistManualBankIntent(s,record);
  expect(readManualBankJournal(s,actor,club)).toEqual({state:'pending',intent:record});
  expect(()=>persistManualBankIntent(s,reconcile)).toThrow();
  settleManualBankIntent(s,record);persistManualBankIntent(s,reconcile);
  expect(readManualBankJournal(s,actor,club)?.intent).toEqual(reconcile);
 });
 it('does not create a bank receipt while a cash request is still unknown',()=>{
  const s=store();s.setItem(cashPaymentJournalKey(actor,club),JSON.stringify({state:'pending',intent:{
   actor_id:actor,club_id:club,tournament_id:tour,registration_id:registration,amount:100000,request_id:id(11)}}));
  expect(()=>persistManualBankIntent(s,record)).toThrow('CASH_INTENT_UNRESOLVED');
  expect(s.getItem(manualBankJournalKey(actor,club))).toBeNull();
 });
 it('never settles a newer intent when an old reply arrives',()=>{
  const s=store();persistManualBankIntent(s,record);settleManualBankIntent(s,record);persistManualBankIntent(s,reconcile);
  expect(()=>settleManualBankIntent(s,record)).toThrow();
  expect(readManualBankJournal(s,actor,club)?.state).toBe('pending');
 });
 it('fails closed on a journal bound to another actor or a malformed physical reference',()=>{
  const s=store();s.setItem(manualBankJournalKey(actor,club),JSON.stringify({state:'pending',intent:{...record,actor_id:id(99)}}));
  expect(()=>readManualBankJournal(s,actor,club)).toThrow();
  expect(()=>persistManualBankIntent(store(),{...record,bank_reference:'uncanonical ref'} as ManualBankIntent)).toThrow();
 });
});
