import {fnbOrderMutationOutcome} from './fnbMutationOutcome';

export type FnbPaymentQuote={order_id:string;club_id:string;actor_id:string;session_id:string;quote_hash:string;
 status:'pending'|'paid'|'shipped';paid_at:string|null;source:string;payment_method:string;is_comp:false;
 table_label:string|null;customer_name:string|null;table_ref:string|null;player_ref:string|null;guest_seat?:number|null;subtotal_vnd:number;
 items:{id:string;menu_item_id:string;name_snapshot:string;qty:number;unit_price_snapshot:number}[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const text=(v:unknown)=>typeof v==='string';
const nullableText=(v:unknown)=>v===null||text(v);
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;

// Validate the server response at the trust boundary. Arithmetic only checks
// packet integrity; it never supplies a replacement price or a payment amount.
export function parseFnbPaymentQuote(raw:unknown,scope:{orderId:string;clubId:string;actorId:string}):FnbPaymentQuote{
 const invalid=()=>{throw new Error('FNB_QUOTE_DATA_INVALID');};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();
 const r=raw as FnbPaymentQuote;
 if(r.order_id!==scope.orderId||r.club_id!==scope.clubId||r.actor_id!==scope.actorId
  ||![r.order_id,r.club_id,r.actor_id,r.session_id].every(uuid)
  ||typeof r.quote_hash!=='string'||!/^[0-9a-f]{32}$/.test(r.quote_hash)
  ||!['pending','paid','shipped'].includes(r.status)
  ||(r.status==='pending'?r.paid_at!==null:typeof r.paid_at!=='string'||!Number.isFinite(Date.parse(r.paid_at)))
  ||!text(r.source)||!r.source||!text(r.payment_method)||!r.payment_method||r.is_comp!==false
  ||!nullableText(r.table_label)||!nullableText(r.customer_name)
  ||(r.table_ref!==null&&!uuid(r.table_ref))||(r.player_ref!==null&&!uuid(r.player_ref))
  ||(r.guest_seat!==undefined&&r.guest_seat!==null&&(!Number.isSafeInteger(r.guest_seat)||r.guest_seat<1||r.guest_seat>20))
  ||!money(r.subtotal_vnd)||!Array.isArray(r.items)||!r.items.length)return invalid();
 let sum=0;const ids=new Set<string>();
 for(const line of r.items){
  if(!line||!uuid(line.id)||ids.has(line.id)||!uuid(line.menu_item_id)||!text(line.name_snapshot)
   ||!Number.isSafeInteger(line.qty)||line.qty<=0||!money(line.unit_price_snapshot))return invalid();
  ids.add(line.id);sum+=line.qty*line.unit_price_snapshot;
  if(!Number.isSafeInteger(sum))return invalid();
 }
 if(sum!==r.subtotal_vnd)return invalid();
 return r;
}

export function fnbQuotePaymentOutcome(raw:unknown,quote:FnbPaymentQuote){
 const outcome=fnbOrderMutationOutcome(raw,quote.order_id);
 if(outcome.kind!=='confirmed')return outcome;
 const receipt=raw as Record<string,unknown>;
 if(receipt.quote_hash!==quote.quote_hash||receipt.subtotal_vnd!==quote.subtotal_vnd||typeof receipt.idempotent!=='boolean')
  return {kind:'unknown'} as const;
 return outcome;
}
