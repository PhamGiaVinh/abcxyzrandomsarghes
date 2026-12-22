import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {fnbShiftBackend} from '@/lib/fnbShiftIntent';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {parseFnbPendingAmendmentIntent,persistFnbPendingAmendmentIntent,readFnbPendingAmendmentJournal,
 fnbPendingAmendmentJournalKey,fnbPendingAmendmentWrite,resolveFnbPendingAmendmentReceipt,
 type FnbPendingAmendmentIntent,type FnbPendingAmendmentReceipt} from '@/lib/fnbPendingAmendmentIntent';

type Draft=Pick<FnbPendingAmendmentIntent,'orderId'|'quoteHash'|'expectedRevision'|'lines'>;
type Rpc=(name:string,args:Record<string,unknown>)=>{setHeader:(name:string,value:string)=>PromiseLike<{data:unknown;error:{code?:string;message?:string}|null}>};
const unknown='Chưa đối chiếu được kết quả sửa món. Giữ mã yêu cầu gốc; chưa gửi bản sửa mới hoặc thu tiền dựa trên bản sửa này.';
const authority='Quyền sửa món hoặc phiên đăng nhập đã thay đổi. Tải lại để xác minh quyền hiện tại.';

/** Scope-keyed parent plus an internal lifetime fence; bearer never enters journal/storage. */
export function useFnbPendingAmendment(actorId:string,clubId:string,accessToken:string,
 onSettled:(intent:FnbPendingAmendmentIntent,receipt:FnbPendingAmendmentReceipt,resumed:boolean)=>void|Promise<void>,onUnavailable?:()=>void){
 const [pending,setPending]=useState<FnbPendingAmendmentIntent|null>(null),[blocked,setBlocked]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null),[readOnlyRecovery,setReadOnlyRecovery]=useState(false);
 const active=useRef<FnbPendingAmendmentIntent|null>(null),writing=useRef(false),lifetime=useRef<object|null>(null),callbacks=useRef({onSettled,onUnavailable});
 callbacks.current={onSettled,onUnavailable};
 let backend='';try{backend=fnbShiftBackend(import.meta.env.VITE_SUPABASE_URL);}catch{/* Unavailable backend blocks writes. */}
 const retain=(i:FnbPendingAmendmentIntent|null)=>{active.current=i;setPending(i);};
 const refresh=()=>{try{
  if(!backend||!accessToken||!navigator.locks?.request)throw Error('FNB_AMEND_STORAGE_UNAVAILABLE');
  const row=readFnbPendingAmendmentJournal(localStorage,actorId,clubId,backend);
  if(active.current)setReadOnlyRecovery(row?.state!=='pending'||row.intent.requestId!==active.current.requestId);
  else{retain(row?.state==='pending'?row.intent:null);setReadOnlyRecovery(false);}
  setBlocked(false);
 }catch{setBlocked(true);setMessage('Không đọc/lưu được yêu cầu sửa món an toàn. Chưa thể gửi thao tác mới.');}};
 useEffect(()=>{
  const scope={};lifetime.current=scope;writing.current=false;setBusy(false);active.current=null;setPending(null);setMessage(null);refresh();
  const changed=(e:StorageEvent)=>{if(backend&&(e.key===null||e.key===fnbPendingAmendmentJournalKey(actorId,clubId,backend)))refresh();};
  window.addEventListener('storage',changed);return()=>{lifetime.current=null;window.removeEventListener('storage',changed);};
  // Captured credentials retire all old callbacks, even when parent is not remounted.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[actorId,clubId,backend,accessToken]);
 const execute=async(mode:'submit'|'read'|'retry'|'cancel',draft?:Draft)=>{
  const scope=lifetime.current,live=()=>scope!==null&&lifetime.current===scope;
  if(!live()||writing.current||blocked||!backend||!accessToken)return;
  writing.current=true;setBusy(true);setMessage(null);
  const invoke=async(name:string,args:Record<string,unknown>)=>{
   const response=await waitForManualPlayerResponse((supabase.rpc as unknown as Rpc)(name,args).setHeader('Authorization',`Bearer ${accessToken}`));
   if(!live())return null;
   if(response.error){
    if(['42501','PT403','PGRST301','PGRST302'].includes(response.error.code??'')){
     setBlocked(true);setMessage(authority);callbacks.current.onUnavailable?.();throw Error('FNB_AMEND_AUTHORITY_UNAVAILABLE');
    }
    throw Error('FNB_AMEND_REQUEST_UNAVAILABLE');
   }
   return response;
  };
  try{return await navigator.locks.request(fnbPendingAmendmentJournalKey(actorId,clubId,backend),async()=>{
   if(!live())return;
   const slot=readFnbPendingAmendmentJournal(localStorage,actorId,clubId,backend);let intent:FnbPendingAmendmentIntent;
   if(mode==='submit'){
    if(active.current||slot?.state==='pending'||!draft)throw Error('FNB_AMEND_INTENT_UNRESOLVED');
    intent=parseFnbPendingAmendmentIntent(JSON.stringify({...draft,actorId,clubId,backend,requestId:crypto.randomUUID()}),actorId,clubId,backend);
   }else{const frozen=active.current??(slot?.state==='pending'?slot.intent:null);if(!frozen){refresh();return;}intent=frozen;}
   const ownsSlot=mode==='submit'||slot?.state==='pending'&&slot.intent.requestId===intent.requestId;
   if(!ownsSlot&&mode!=='read')throw Error('FNB_AMEND_JOURNAL_CHANGED');
   if(ownsSlot)persistFnbPendingAmendmentIntent(localStorage,intent);
   retain(intent);
   const read=async()=>{
    const response=await invoke('fnb_get_pending_amendment_receipt_v1',{p_club_id:clubId,p_request_id:intent.requestId});
    return response?resolveFnbPendingAmendmentReceipt(intent,response.data):{status:'unknown'} as const;
   };
   let resolved:ReturnType<typeof resolveFnbPendingAmendmentReceipt>={status:'unknown'};
   if(mode==='read'||mode==='retry'){
    resolved=await read();if(!live())return;
    if(resolved.status==='unknown'||resolved.status==='not_found'&&mode==='read')throw Error('FNB_AMEND_OUTCOME_UNKNOWN');
   }
   if(mode==='submit'||mode==='cancel'||mode==='retry'&&resolved.status==='not_found'){
    const call=fnbPendingAmendmentWrite(intent,mode==='cancel');
    try{await invoke(call.name,call.args);}catch(cause){if(cause instanceof Error&&cause.message==='FNB_AMEND_AUTHORITY_UNAVAILABLE')throw cause;}
    if(!live())return;
    resolved=await read();
   }
   if(!live())return;
   if(!('receipt' in resolved))throw Error('FNB_AMEND_OUTCOME_UNKNOWN');
   const current=readFnbPendingAmendmentJournal(localStorage,actorId,clubId,backend);
   if(current?.intent.requestId===intent.requestId)persistFnbPendingAmendmentIntent(localStorage,intent,true);
   retain(null);setMessage(null);
   try{await callbacks.current.onSettled(intent,resolved.receipt,mode!=='submit');}
   catch{if(live())setMessage('Đã đối chiếu biên nhận sửa món; chưa tải được trạng thái mới. Tải lại đơn trước khi thao tác tiếp.');}
   if(live())refresh();return resolved;
  });}catch(cause){if(live()){
   if(cause instanceof Error&&cause.message==='FNB_AMEND_AUTHORITY_UNAVAILABLE')setMessage(authority);
   else{setMessage(unknown);refresh();}
  }}finally{if(live()){writing.current=false;setBusy(false);}}
 };
 return{pending,blocked,busy,message,readOnlyRecovery,submit:(draft:Draft)=>execute('submit',draft),recover:()=>execute('read'),retry:()=>execute('retry'),cancel:()=>execute('cancel')};
}
