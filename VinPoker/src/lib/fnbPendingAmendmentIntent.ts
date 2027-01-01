import {canonicalVoiceJson} from './trackerVoice/canonicalRequest';
import {fnbShiftBackend} from './fnbShiftIntent';
import {parseFnbPaymentQuote,type FnbPaymentQuote} from './fnbPaymentQuote';

type Line={menu_item_id:string;qty:number};
type SnapshotLine=Line&{id:string;name_snapshot:string;unit_price_snapshot:number};
export type FnbPendingAmendmentIntent={actorId:string;clubId:string;backend:string;requestId:string;orderId:string;
 quoteHash:string;expectedRevision:number;lines:Line[]};
export type FnbPendingAmendmentReceipt={status:'applied'|'cancelled'|'rejected';actor_id:string;club_id:string;order_id:string;
 request_id:string;intent:{order_id:string;quote_hash:string;expected_revision:number;lines:Line[]};amendment_revision:number;
 event_id:string|null;code:string|null;before_subtotal_vnd:number|null;after_subtotal_vnd:number|null;
 before_lines:SnapshotLine[]|null;after_lines:SnapshotLine[]|null};
type Store=Pick<Storage,'getItem'|'setItem'>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const qty=(v:unknown):v is number=>integer(v)&&v>0&&v<=2147483647;
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const keys=(r:Record<string,unknown>,expected:string[])=>Object.keys(r).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(r,k));
function canonicalLines(raw:unknown):Line[]{
 if(!Array.isArray(raw)||!raw.length)throw Error('FNB_AMEND_JOURNAL_INVALID');
 const seen=new Set<string>();
 const result=raw.map(v=>{if(!object(v)||!keys(v,['menu_item_id','qty'])||!uuid(v.menu_item_id)||!qty(v.qty))throw Error('FNB_AMEND_JOURNAL_INVALID');
  const id=v.menu_item_id.toLowerCase();if(seen.has(id))throw Error('FNB_AMEND_JOURNAL_INVALID');seen.add(id);return{menu_item_id:id,qty:v.qty};});
 return result.sort((a,b)=>a.menu_item_id.localeCompare(b.menu_item_id));
}
export function parseFnbPendingAmendmentIntent(raw:string,actor:string,club:string,backend:string):FnbPendingAmendmentIntent{
 const i:unknown=JSON.parse(raw),origin=fnbShiftBackend(backend);
 if(!object(i)||!keys(i,['actorId','clubId','backend','requestId','orderId','quoteHash','expectedRevision','lines'])
  ||i.actorId!==actor||i.clubId!==club||i.backend!==origin||![i.actorId,i.clubId,i.orderId,i.requestId].every(uuid)
  ||!hash(i.quoteHash)||!integer(i.expectedRevision))throw Error('FNB_AMEND_JOURNAL_INVALID');
 return {...i,lines:canonicalLines(i.lines)} as FnbPendingAmendmentIntent;
}
export function parseFnbPendingAmendmentQuote(raw:unknown,scope:{actorId:string;clubId:string;orderId:string}):
 {quote:FnbPaymentQuote;amendment_revision:number}{
 if(!object(raw)||!keys(raw,['quote','amendment_revision'])||!integer(raw.amendment_revision))throw Error('FNB_AMEND_QUOTE_INVALID');
 const quote=parseFnbPaymentQuote(raw.quote,scope);
 if(quote.status!=='pending'||!((quote.source==='counter'&&quote.payment_method==='cash')||(quote.source==='table'&&quote.payment_method==='bank_transfer')))throw Error('FNB_AMEND_NOT_EDITABLE');
 return{quote,amendment_revision:raw.amendment_revision};
}
export type FnbPendingBankPreview={quote_hash:string;amendment_revision:number;before_subtotal_vnd:number;after_subtotal_vnd:number;
 after_lines:{menu_item_id:string;name_snapshot:string;qty:number;unit_price_snapshot:number}[]};
export function parseFnbPendingBankPreview(raw:unknown,current:ReturnType<typeof parseFnbPendingAmendmentQuote>,desired:Line[]):FnbPendingBankPreview{
 const invalid=()=>{throw Error('FNB_AMEND_QUOTE_INVALID');};const q=current.quote,bank=object(raw)?raw.bank:null;
 if(!object(raw)||!keys(raw,['order_id','club_id','actor_id','session_id','amendment_revision','source','payment_method','customer_name','table_label','table_ref','player_ref',
  'before_subtotal_vnd','after_subtotal_vnd','before_lines','after_lines','lines','reference_code','bank','quote_hash'])
  ||q.source!=='table'||q.payment_method!=='bank_transfer'||raw.source!==q.source||raw.payment_method!==q.payment_method
  ||raw.order_id!==q.order_id||raw.club_id!==q.club_id||raw.actor_id!==q.actor_id||raw.session_id!==q.session_id
  ||raw.amendment_revision!==current.amendment_revision||!hash(raw.quote_hash)
  ||raw.customer_name!==q.customer_name||raw.table_label!==q.table_label||raw.table_ref!==q.table_ref||raw.player_ref!==q.player_ref
  ||raw.before_subtotal_vnd!==q.subtotal_vnd||!integer(raw.after_subtotal_vnd)||!Array.isArray(raw.after_lines)||!raw.after_lines.length
  ||canonicalVoiceJson(raw.before_lines)!==canonicalVoiceJson(q.items)||typeof raw.reference_code!=='string'||!raw.reference_code.trim()
  ||!object(bank)||!keys(bank,['bank_name','bank_bin','account_number','account_holder','qr_code_url'])
  ||typeof bank.account_number!=='string'||!bank.account_number.trim()
  ||['bank_name','bank_bin','account_holder','qr_code_url'].some(k=>bank[k]!==null&&typeof bank[k]!=='string'))return invalid();
 if(canonicalVoiceJson(canonicalLines(raw.lines))!==canonicalVoiceJson(canonicalLines(desired)))return invalid();
 let total=0;const prior=new Map(q.items.map(l=>[l.menu_item_id,l]));
 for(const l of raw.after_lines){
  if(!object(l)||!keys(l,['menu_item_id','name_snapshot','qty','unit_price_snapshot'])||!uuid(l.menu_item_id)||typeof l.name_snapshot!=='string'||!qty(l.qty)||!integer(l.unit_price_snapshot))return invalid();
  const old=prior.get(l.menu_item_id);if(old&&(old.unit_price_snapshot!==l.unit_price_snapshot||old.name_snapshot!==l.name_snapshot))return invalid();
  total+=l.qty*l.unit_price_snapshot;if(!Number.isSafeInteger(total))return invalid();
 }
 if(total!==raw.after_subtotal_vnd||canonicalVoiceJson(canonicalLines(raw.after_lines.map(l=>({menu_item_id:l.menu_item_id,qty:l.qty}))))!==canonicalVoiceJson(canonicalLines(desired)))return invalid();
 return raw as unknown as FnbPendingBankPreview;
}
export function fnbPendingAmendmentWrite(i:FnbPendingAmendmentIntent,cancel=false){
 const normalized=parseFnbPendingAmendmentIntent(JSON.stringify(i),i.actorId,i.clubId,i.backend);
 return{name:cancel?'fnb_cancel_pending_amendment_v1' as const:'fnb_amend_pending_order_v1' as const,
  args:{p_order_id:normalized.orderId,p_request_id:normalized.requestId,p_quote_hash:normalized.quoteHash,
   p_expected_revision:normalized.expectedRevision,p_lines:normalized.lines}};
}
function snapshot(raw:unknown):{lines:SnapshotLine[];total:number}|null{
 if(!Array.isArray(raw)||!raw.length)return null;
 const ids=new Set<string>(),menus=new Set<string>();let total=0;
 for(const v of raw){
  if(!object(v)||!uuid(v.id)||!uuid(v.menu_item_id)||typeof v.name_snapshot!=='string'||!qty(v.qty)
   ||!integer(v.unit_price_snapshot)||ids.has(v.id)||menus.has(v.menu_item_id))return null;
  ids.add(v.id);menus.add(v.menu_item_id);total+=v.qty*v.unit_price_snapshot;
  if(!Number.isSafeInteger(total))return null;
 }
 return{lines:raw as SnapshotLine[],total};
}
export function resolveFnbPendingAmendmentReceipt(i:FnbPendingAmendmentIntent,raw:unknown):
 {status:'not_found'|'unknown'}|{status:'applied'|'cancelled'|'rejected';receipt:FnbPendingAmendmentReceipt}{
 if(raw===null)return{status:'not_found'};
 const unknown={status:'unknown'} as const;
 if(!object(raw)||!keys(raw,['status','actor_id','club_id','order_id','request_id','intent','amendment_revision','event_id','code',
  'before_subtotal_vnd','after_subtotal_vnd','before_lines','after_lines'])||raw.actor_id!==i.actorId||raw.club_id!==i.clubId
  ||raw.order_id!==i.orderId||raw.request_id!==i.requestId||!integer(raw.amendment_revision))return unknown;
 const expected={order_id:i.orderId,quote_hash:i.quoteHash,expected_revision:i.expectedRevision,lines:canonicalLines(i.lines)};
 if(canonicalVoiceJson(raw.intent)!==canonicalVoiceJson(expected))return unknown;
 if(raw.status==='applied'){
  const before=snapshot(raw.before_lines),after=snapshot(raw.after_lines);
  if(!uuid(raw.event_id)||raw.code!==null||raw.amendment_revision!==i.expectedRevision+1
   ||!integer(raw.before_subtotal_vnd)||!integer(raw.after_subtotal_vnd)||!before||!after
   ||before.total!==raw.before_subtotal_vnd||after.total!==raw.after_subtotal_vnd)return unknown;
  if(canonicalVoiceJson(canonicalLines(after.lines.map(l=>({menu_item_id:l.menu_item_id,qty:l.qty}))))!==canonicalVoiceJson(expected.lines))return unknown;
  const prior=new Map(before.lines.map(l=>[l.menu_item_id,l.id]));
  if(after.lines.some(l=>prior.has(l.menu_item_id)&&prior.get(l.menu_item_id)!==l.id))return unknown;
 }else if(raw.status==='cancelled'||raw.status==='rejected'){
  if(raw.event_id!==null||raw.after_subtotal_vnd!==null||raw.before_lines!==null||raw.after_lines!==null
   ||raw.before_subtotal_vnd!==null&&!integer(raw.before_subtotal_vnd))return unknown;
  if(raw.status==='cancelled'?raw.code!==null:typeof raw.code!=='string'||!['FNB_AMEND_NOT_EDITABLE','FNB_AMEND_STALE','FNB_AMEND_MENU_UNAVAILABLE','FNB_AMEND_NO_CHANGE','FNB_AMEND_BANK_RECONCILIATION_REQUIRED','FNB_AMEND_BANK_INSTRUCTION_UNAVAILABLE'].includes(raw.code))return unknown;
 }else return unknown;
 return{status:raw.status,receipt:raw as unknown as FnbPendingAmendmentReceipt};
}
export function fnbPendingAmendmentJournalKey(actor:string,club:string,backend:string){
 if(!uuid(actor)||!uuid(club))throw Error('FNB_AMEND_SCOPE_INVALID');
 return `vinpoker:fnb-pending-amend:v1:${JSON.stringify([fnbShiftBackend(backend),actor,club])}`;
}
export function readFnbPendingAmendmentJournal(storage:Store,actor:string,club:string,backend:string):
 {state:'pending'|'settled';intent:FnbPendingAmendmentIntent}|null{
 const raw=storage.getItem(fnbPendingAmendmentJournalKey(actor,club,backend));if(raw===null)return null;
 const r:unknown=JSON.parse(raw);if(!object(r)||!keys(r,['state','intent'])||!['pending','settled'].includes(String(r.state)))throw Error('FNB_AMEND_JOURNAL_INVALID');
 return{state:r.state as 'pending'|'settled',intent:parseFnbPendingAmendmentIntent(JSON.stringify(r.intent),actor,club,backend)};
}
export function persistFnbPendingAmendmentIntent(storage:Store,i:FnbPendingAmendmentIntent,settled=false){
 const normalized=parseFnbPendingAmendmentIntent(JSON.stringify(i),i.actorId,i.clubId,i.backend),prior=readFnbPendingAmendmentJournal(storage,i.actorId,i.clubId,i.backend);
 if(settled){if(!prior||canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(normalized))throw Error('FNB_AMEND_JOURNAL_CHANGED');}
 else if(prior&&(prior.state==='pending'&&canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(normalized)
  ||prior.state==='settled'&&prior.intent.requestId===i.requestId))throw Error('FNB_AMEND_INTENT_UNRESOLVED_OR_SETTLED');
 const key=fnbPendingAmendmentJournalKey(i.actorId,i.clubId,i.backend),raw=canonicalVoiceJson({state:settled?'settled':'pending',intent:normalized});
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('FNB_AMEND_JOURNAL_WRITE_FAILED');
}
