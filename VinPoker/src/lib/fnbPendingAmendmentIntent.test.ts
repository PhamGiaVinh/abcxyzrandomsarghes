import {describe,expect,it} from 'vitest';
import {parseFnbPendingAmendmentQuote,parseFnbPendingAmendmentIntent,fnbPendingAmendmentWrite,resolveFnbPendingAmendmentReceipt,
 fnbPendingAmendmentJournalKey,readFnbPendingAmendmentJournal,persistFnbPendingAmendmentIntent} from './fnbPendingAmendmentIntent';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),order=id(3),backend='http://127.0.0.1:5620';
const intent=()=>({actorId:actor,clubId:club,backend,requestId:id(4),orderId:order,quoteHash:'a'.repeat(32),expectedRevision:0,
 lines:[{menu_item_id:id(5),qty:1},{menu_item_id:id(6),qty:1}]});
const parse=(raw:unknown)=>parseFnbPendingAmendmentIntent(JSON.stringify(raw),actor,club,backend);
const quote=()=>({order_id:order,club_id:club,actor_id:actor,session_id:id(10),quote_hash:'a'.repeat(32),status:'pending',paid_at:null,
 source:'counter',payment_method:'cash',is_comp:false,table_label:null,customer_name:'TEST',table_ref:null,player_ref:null,subtotal_vnd:100000,
 items:[{id:id(7),menu_item_id:id(5),name_snapshot:'TEST old item',qty:2,unit_price_snapshot:50000}]});
const receipt=()=>({status:'applied',actor_id:actor,club_id:club,order_id:order,request_id:id(4),
 intent:{order_id:order,quote_hash:'a'.repeat(32),expected_revision:0,lines:intent().lines},amendment_revision:1,event_id:id(9),code:null,
 before_subtotal_vnd:100000,after_subtotal_vnd:80000,before_lines:quote().items,
 after_lines:[{...quote().items[0],qty:1},{id:id(8),menu_item_id:id(6),name_snapshot:'TEST added item',qty:1,unit_price_snapshot:30000}]});
class Store{values=new Map<string,string>();getItem(k:string){return this.values.get(k)??null;}setItem(k:string,v:string){this.values.set(k,v);}}
describe('pending amendment trust boundary and durable original command',()=>{
 it('accepts editable server quotes only for the admitted source/payment pair with a safe revision',()=>{
  expect(parseFnbPendingAmendmentQuote({quote:quote(),amendment_revision:0},{actorId:actor,clubId:club,orderId:order})).toEqual({quote:quote(),amendment_revision:0});
  for(const change of [{status:'paid',paid_at:'2026-12-09T00:00:00Z'},{source:'table'},{payment_method:'bank_transfer'},{club_id:id(99)}])
   expect(()=>parseFnbPendingAmendmentQuote({quote:{...quote(),...change},amendment_revision:0},{actorId:actor,clubId:club,orderId:order})).toThrow();
  expect(()=>parseFnbPendingAmendmentQuote({quote:quote(),amendment_revision:0.5},{actorId:actor,clubId:club,orderId:order})).toThrow();
 });
 it('accepts a same-table bank quote while keeping unrelated source/payment pairs rejected',()=>{
  const q={...quote(),source:'table',payment_method:'bank_transfer'};
  expect(parseFnbPendingAmendmentQuote({quote:q,amendment_revision:1},{actorId:actor,clubId:club,orderId:order})).toEqual({quote:q,amendment_revision:1});
 });
 it.each(['FNB_AMEND_BANK_RECONCILIATION_REQUIRED','FNB_AMEND_BANK_INSTRUCTION_UNAVAILABLE'])('settles an immutable bank rejection %s without replaying writes',code=>{
  const r={...receipt(),status:'rejected',event_id:null,code,before_subtotal_vnd:null,after_subtotal_vnd:null,before_lines:null,after_lines:null,amendment_revision:0};
  expect(resolveFnbPendingAmendmentReceipt(parse(intent()),r)).toEqual({status:'rejected',receipt:r});
 });
 it('canonicalizes equivalent menu ordering and sends only server intent fields',()=>{
  const i=parse({...intent(),lines:[...intent().lines].reverse()});expect(i).toEqual(intent());
  expect(fnbPendingAmendmentWrite(i)).toEqual({name:'fnb_amend_pending_order_v1',args:{p_order_id:order,p_request_id:id(4),p_quote_hash:'a'.repeat(32),p_expected_revision:0,p_lines:intent().lines}});
  expect(fnbPendingAmendmentWrite(i,true).name).toBe('fnb_cancel_pending_amendment_v1');
 });
 it.each([
  {actorId:id(99)},{clubId:id(99)},{backend:'https://other.example.test'},{expectedRevision:-1},{expectedRevision:1.5},
  {expectedRevision:Number.MAX_SAFE_INTEGER+1},{quoteHash:'unverified'},{lines:[]},{lines:[{menu_item_id:id(5),qty:0}]},
  {lines:[{menu_item_id:id(5),qty:1.2}]},{lines:[{menu_item_id:id(5),qty:'2'}]},
  {lines:[{menu_item_id:id(5),qty:2147483648}]},{lines:[{menu_item_id:id(5),qty:1,price:1}]},
  {lines:[{menu_item_id:id(5),qty:1},{menu_item_id:id(5),qty:2}]},{accessToken:'must-not-persist'},
 ])('refuses corrupt, cross-scope or amount-bearing journals %j',change=>{expect(()=>parse({...intent(),...change})).toThrow();});
 it('accepts only the matching immutable effect and audit arithmetic',()=>{
  const i=parse(intent());expect(resolveFnbPendingAmendmentReceipt(i,receipt())).toEqual({status:'applied',receipt:receipt()});
  for(const change of [{actor_id:id(99)},{club_id:id(99)},{order_id:id(99)},{request_id:id(99)},{event_id:null},
   {amendment_revision:2},{before_subtotal_vnd:1},{after_subtotal_vnd:1},{intent:{...receipt().intent,quote_hash:'b'.repeat(32)}},
   {after_lines:[{...receipt().after_lines[0],qty:2},receipt().after_lines[1]]},
   {after_lines:[{...receipt().after_lines[0],id:id(99)},receipt().after_lines[1]]}])
   expect(resolveFnbPendingAmendmentReceipt(i,{...receipt(),...change})).toEqual({status:'unknown'});
 });
 it('distinguishes terminal cancellation/rejection from not-found and unavailable',()=>{
  const i=parse(intent()),base={...receipt(),event_id:null,before_subtotal_vnd:null,after_subtotal_vnd:null,before_lines:null,after_lines:null,amendment_revision:0};
  const cancelled={...base,status:'cancelled'};expect(resolveFnbPendingAmendmentReceipt(i,cancelled)).toEqual({status:'cancelled',receipt:cancelled});
  const rejected={...base,status:'rejected',code:'FNB_AMEND_STALE'};expect(resolveFnbPendingAmendmentReceipt(i,rejected)).toEqual({status:'rejected',receipt:rejected});
  expect(resolveFnbPendingAmendmentReceipt(i,null)).toEqual({status:'not_found'});
  for(const raw of [undefined,{}, {error:'Forbidden'},{...cancelled,event_id:id(9)},{...rejected,code:null}])
   expect(resolveFnbPendingAmendmentReceipt(i,raw)).toEqual({status:'unknown'});
 });
 it('retains one original command until verified settlement and never overwrites a different pending order',()=>{
  const store=new Store(),i=parse(intent());persistFnbPendingAmendmentIntent(store,i);
  expect(readFnbPendingAmendmentJournal(store,actor,club,backend)).toEqual({state:'pending',intent:i});
  expect(()=>persistFnbPendingAmendmentIntent(store,{...i,requestId:id(99),orderId:id(98)})).toThrow();
  expect(()=>persistFnbPendingAmendmentIntent(store,{...i,expectedRevision:1},true)).toThrow();
  persistFnbPendingAmendmentIntent(store,i,true);expect(readFnbPendingAmendmentJournal(store,actor,club,backend)?.state).toBe('settled');
  expect(()=>persistFnbPendingAmendmentIntent(store,i)).toThrow();
  persistFnbPendingAmendmentIntent(store,{...i,requestId:id(99)});
  expect(readFnbPendingAmendmentJournal(store,actor,club,backend)?.intent.requestId).toBe(id(99));
  expect(fnbPendingAmendmentJournalKey(actor,club,backend)).not.toContain('access_token');
 });
 it('fails closed when storage cannot retain the exact command',()=>{
  const storage={getItem:()=>null,setItem:()=>{}};expect(()=>persistFnbPendingAmendmentIntent(storage,parse(intent()))).toThrow();
 });
});
