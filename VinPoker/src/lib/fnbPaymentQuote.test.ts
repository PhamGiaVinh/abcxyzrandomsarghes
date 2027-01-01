import {describe,expect,it} from 'vitest';
import {parseFnbPaymentQuote,fnbQuotePaymentOutcome} from './fnbPaymentQuote';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const scope={orderId:id(1),clubId:id(2),actorId:id(3)};
const packet=()=>({order_id:id(1),club_id:id(2),actor_id:id(3),session_id:id(4),quote_hash:'a'.repeat(32),
 status:'pending',paid_at:null,source:'counter',payment_method:'cash',is_comp:false,table_label:null,
 customer_name:'TEST',table_ref:null,player_ref:null,subtotal_vnd:100000,
 items:[{id:id(5),menu_item_id:id(6),name_snapshot:'TEST Món',qty:2,unit_price_snapshot:50000}]});
describe('server payment quote boundary',()=>{
 it('accepts the exact current actor/club/order packet and frozen paid packet',()=>{
  expect(parseFnbPaymentQuote(packet(),scope)).toEqual(packet());
  const paid={...packet(),status:'paid',paid_at:'2026-12-09T01:00:00Z'};
  expect(parseFnbPaymentQuote(paid,scope)).toEqual(paid);
  const shipped={...paid,status:'shipped'};
  expect(parseFnbPaymentQuote(shipped,scope)).toEqual(shipped);
 });
 it.each([
  ['foreign order',{order_id:id(9)}],['foreign club',{club_id:id(9)}],['foreign actor',{actor_id:id(9)}],
  ['missing session',{session_id:null}],['malformed hash',{quote_hash:'unsafe'}],
  ['wrong state',{status:'cancelled'}],['paid without receipt time',{status:'paid'}],
  ['shipped without receipt time',{status:'shipped'}],
  ['pending with paid time',{paid_at:'2026-12-09T01:00:00Z'}],['empty lines',{items:[]}],
  ['total mismatch',{subtotal_vnd:99999}],['unsafe total',{subtotal_vnd:9007199254740992}],
  ['COMP cash collection',{is_comp:true}],['missing payment method',{payment_method:null}],
 ])('refuses %s before enabling collection',(_name,change)=>{
  expect(()=>parseFnbPaymentQuote({...packet(),...change},scope)).toThrow('FNB_QUOTE_DATA_INVALID');
 });
 it.each([
  {qty:0},{qty:1.5},{unit_price_snapshot:-1},{unit_price_snapshot:'50000'},
  {unit_price_snapshot:9007199254740991},{id:'not-an-id'},{name_snapshot:null},
 ])('rejects invalid or unsafe line arithmetic %j',change=>{
  expect(()=>parseFnbPaymentQuote({...packet(),items:[{...packet().items[0],...change}]},scope)).toThrow();
 });
 it('refuses duplicate lines even if the total matches',()=>{
  expect(()=>parseFnbPaymentQuote({...packet(),subtotal_vnd:200000,items:[packet().items[0],packet().items[0]]},scope)).toThrow();
 });
 it('requires a matching authoritative payment receipt rather than HTTP success',()=>{
  const quote=parseFnbPaymentQuote(packet(),scope);
  const receipt={status:'ok',order_id:scope.orderId,quote_hash:quote.quote_hash,subtotal_vnd:100000,idempotent:false};
  expect(fnbQuotePaymentOutcome(receipt,quote)).toEqual({kind:'confirmed',idempotent:false});
  expect(fnbQuotePaymentOutcome({...receipt,idempotent:true},quote)).toEqual({kind:'confirmed',idempotent:true});
  for(const change of [{quote_hash:'b'.repeat(32)},{subtotal_vnd:120000},{order_id:id(9)},{idempotent:undefined}])
   expect(fnbQuotePaymentOutcome({...receipt,...change},quote)).toEqual({kind:'unknown'});
  expect(fnbQuotePaymentOutcome({error:'Forbidden'},quote)).toEqual({kind:'rejected',code:'Forbidden'});
 });
});
