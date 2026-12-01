export type RefundPayload={club_id:string;tournament_id:string;registration_id:string;refund_id:string;amount:number;
 cash_amount:number;bank_amount:number;shift_id:string|null;bank_reference:string|null;evidence:string};
export type RefundIntent={actorId:string;payload:RefundPayload};
export type RefundProof={refund_id:string;club_id:string;tournament_id:string;registration_id:string;reference_code:string;
 amount:number;cash_amount:number;bank_amount:number;paid_by:string;paid_at:string;floor_by:string|null;floor_at:string|null;
 bank_reference:string|null;evidence:string;movements:{id:string;method:'cash'|'bank';amount:number;shift_id:string|null;actor_id:string}[]};
export type RefundResolution={status:'unknown'|'denied'|'not_paid'}|{status:'rejected';error:string}|{status:'paid';matchesIntent:boolean;proof:RefundProof};
export type RefundRpc=(intent:RefundIntent,action:'pay'|'read',signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>;
type Store=Pick<Storage,'getItem'|'setItem'>;
type Journal={state:'pending'|'settled';intent:RefundIntent};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const ids=['club_id','tournament_id','registration_id','refund_id'] as const;
function payload(v:unknown):v is RefundPayload{
 return obj(v)&&Object.keys(v).length===10&&ids.every(k=>uuid(v[k]))&&money(v.amount)&&v.amount>0
  &&money(v.cash_amount)&&money(v.bank_amount)&&Number.isSafeInteger(v.cash_amount+v.bank_amount)&&v.cash_amount+v.bank_amount===v.amount
  &&(v.cash_amount>0?uuid(v.shift_id):v.shift_id===null)
  &&(v.bank_amount>0?typeof v.bank_reference==='string'&&v.bank_reference.trim().length>=4&&v.bank_reference.trim().length<=120:v.bank_reference===null)
  &&typeof v.evidence==='string'&&v.evidence.trim().length>=8&&v.evidence.trim().length<=500;
}
export const sameRefundPayload=(a:RefundPayload,b:unknown)=>payload(b)&&Object.entries(a).every(([k,v])=>b[k as keyof RefundPayload]===v);
function proof(v:unknown,p:RefundPayload):v is RefundProof{
 if(!obj(v)||ids.some(k=>v[k]!==p[k])||v.amount!==p.amount||!money(v.cash_amount)||!money(v.bank_amount)
  ||v.cash_amount+v.bank_amount!==v.amount||!uuid(v.paid_by)||!date(v.paid_at)||typeof v.reference_code!=='string'
  ||(v.floor_by===null?v.floor_at!==null:!uuid(v.floor_by)||!date(v.floor_at))
  ||(v.bank_amount>0?typeof v.bank_reference!=='string':v.bank_reference!==null)||typeof v.evidence!=='string'
  ||!Array.isArray(v.movements)||v.movements.length<1||v.movements.length>2)return false;
 const seen=new Set<string>(),methods=new Set<string>();let cash=0,bank=0;
 for(const m of v.movements){
  if(!obj(m)||!uuid(m.id)||seen.has(m.id)||!['cash','bank'].includes(String(m.method))||methods.has(String(m.method))
   ||!money(m.amount)||m.amount<=0||m.actor_id!==v.paid_by||(m.method==='cash'?!uuid(m.shift_id):m.shift_id!==null))return false;
  seen.add(m.id);methods.add(String(m.method));if(m.method==='cash')cash+=m.amount;else bank+=m.amount;
 }
 return cash===v.cash_amount&&bank===v.bank_amount;
}
export function parseRefundResolution(intent:RefundIntent,v:unknown):RefundResolution{
 if(obj(v)&&v.ok===false&&v.error==='actor_not_allowed')return{status:'denied'};
 if(!obj(v)||v.ok!==true||v.actor_id!==intent.actorId||!sameRefundPayload(intent.payload,v.intent))return{status:'unknown'};
 if(v.status==='not_paid'&&['requested','floor_cleared'].includes(String(v.refund_status)))return{status:'not_paid'};
 if(v.status==='rejected'&&typeof v.error==='string'&&v.error)return{status:'rejected',error:v.error};
 if(v.status!=='paid'||typeof v.matches_intent!=='boolean'||!proof(v.proof,intent.payload))return{status:'unknown'};
 const r=v.proof,p=intent.payload,matched=r.paid_by===intent.actorId&&r.cash_amount===p.cash_amount&&r.bank_amount===p.bank_amount
  &&(r.bank_reference??'')===(p.bank_reference?.trim()??'')&&r.evidence===p.evidence.trim()
  &&r.movements.every(m=>m.method!=='cash'||m.shift_id===p.shift_id);
 if(v.matches_intent!==matched)return{status:'unknown'};
 return{status:'paid',matchesIntent:matched,proof:r};
}
export const refundJournalKey=(actor:string,club:string)=>`vp:cashier-refund:v2:${actor}:${club}`;
export function readRefundJournal(storage:Pick<Store,'getItem'>,actor:string,club:string):Journal|null{
 const raw=storage.getItem(refundJournalKey(actor,club));if(raw===null)return null;const v:unknown=JSON.parse(raw);
 if(!obj(v)||Object.keys(v).length!==2||!['pending','settled'].includes(String(v.state))||!obj(v.intent)||Object.keys(v.intent).length!==2
  ||v.intent.actorId!==actor||!payload(v.intent.payload)||v.intent.payload.club_id!==club)throw Error('REFUND_JOURNAL_INVALID');
 return v as Journal;
}
export function saveRefundJournal(storage:Store,intent:RefundIntent,state:'pending'|'settled'){
 if(!uuid(intent.actorId)||!payload(intent.payload))throw Error('REFUND_JOURNAL_INVALID');
 const old=readRefundJournal(storage,intent.actorId,intent.payload.club_id);
 if(old?.state==='pending'&&!sameRefundPayload(old.intent.payload,intent.payload))throw Error('REFUND_JOURNAL_CHANGED');
 if(state==='settled'&&(!old||!sameRefundPayload(old.intent.payload,intent.payload)))throw Error('REFUND_JOURNAL_CHANGED');
 const key=refundJournalKey(intent.actorId,intent.payload.club_id),raw=JSON.stringify({state,intent});storage.setItem(key,raw);
 if(storage.getItem(key)!==raw)throw Error('REFUND_JOURNAL_WRITE_FAILED');
}
