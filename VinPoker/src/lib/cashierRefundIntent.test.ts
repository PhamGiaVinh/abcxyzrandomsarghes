import {describe,it,expect} from 'vitest';
import {parseRefundResolution,readRefundJournal,saveRefundJournal,type RefundIntent} from './cashierRefundIntent';
const id=(n:number)=>`38600000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const intent:RefundIntent={actorId:id(1),payload:{club_id:id(2),tournament_id:id(3),registration_id:id(4),refund_id:id(5),amount:100000,cash_amount:0,bank_amount:100000,shift_id:null,bank_reference:'REFUND386-TEST',evidence:'TEST actual paid proof'}};
const proof={refund_id:id(5),club_id:id(2),tournament_id:id(3),registration_id:id(4),reference_code:'VINREG-TEST',amount:100000,cash_amount:0,bank_amount:100000,paid_by:id(1),paid_at:'2026-12-02T01:00:00Z',floor_by:id(9),floor_at:'2026-12-02T00:59:00Z',bank_reference:'REFUND386-TEST',evidence:'TEST actual paid proof',movements:[{id:id(6),method:'bank',amount:100000,shift_id:null,actor_id:id(1)}]};
const response=()=>({ok:true,actor_id:id(1),intent:intent.payload,status:'paid',matches_intent:true,proof});
describe('cashier refund proof and durable business intent',()=>{
 it('accepts the original paid proof and an independently handled refund without claiming this intent won',()=>{
  expect(parseRefundResolution(intent,response())).toMatchObject({status:'paid',matchesIntent:true,proof});
  const other={...proof,paid_by:id(7),movements:[{...proof.movements[0],actor_id:id(7)}]};
  expect(parseRefundResolution(intent,{...response(),matches_intent:false,proof:other})).toMatchObject({status:'paid',matchesIntent:false});
 });
 it('does not settle an unbound, malformed or nonconserving response',()=>{
  for(const v of [{...response(),actor_id:id(8)},{...response(),intent:{...intent.payload,registration_id:id(8)}},
   {...response(),proof:{...proof,club_id:id(8)}},{...response(),proof:{...proof,amount:100001}},
   {...response(),proof:{...proof,movements:[{...proof.movements[0],amount:99999}]}},
   {...response(),proof:{...proof,movements:[...proof.movements,...proof.movements]}},
   {...response(),proof:{...proof,paid_by:id(8)}},{...response(),proof:{...proof,paid_at:'bad'}}])expect(parseRefundResolution(intent,v).status).toBe('unknown');
 });
 it('separates current-role denial, not-paid and rejected without treating them as a payment',()=>{
  expect(parseRefundResolution(intent,{ok:false,error:'actor_not_allowed'}).status).toBe('denied');
  expect(parseRefundResolution(intent,{...response(),status:'not_paid',refund_status:'floor_cleared'}).status).toBe('not_paid');
  expect(parseRefundResolution(intent,{...response(),status:'rejected',error:'refund_shift_changed'})).toEqual({status:'rejected',error:'refund_shift_changed'});
 });
 it('persists before dispatch, survives reload and refuses a different pending refund',()=>{
  const m=new Map<string,string>(),store={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}};
  saveRefundJournal(store,intent,'pending');expect(readRefundJournal(store,id(1),id(2))?.intent).toEqual(intent);
  expect(()=>saveRefundJournal(store,{...intent,payload:{...intent.payload,refund_id:id(8)}},'pending')).toThrow();
  saveRefundJournal(store,intent,'settled');expect(readRefundJournal(store,id(1),id(2))?.state).toBe('settled');
  expect(readRefundJournal(store,id(7),id(2))).toBeNull();
 });
 it('fails closed on nondurable storage, unsafe money and missing cash till binding',()=>{
  const store={getItem:()=>null,setItem:()=>{}};
  expect(()=>saveRefundJournal(store,intent,'pending')).toThrow();
  for(const payload of [{...intent.payload,amount:Number.MAX_SAFE_INTEGER+1},{...intent.payload,cash_amount:100000,bank_amount:0,bank_reference:null}])expect(()=>saveRefundJournal(store,{...intent,payload},'pending')).toThrow();
 });
});
