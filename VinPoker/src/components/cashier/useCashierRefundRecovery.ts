import {useCallback,useEffect,useRef,useState,type MutableRefObject} from 'react';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {parseRefundResolution,readRefundJournal,saveRefundJournal,refundJournalKey,sameRefundPayload,
 type RefundIntent,type RefundPayload,type RefundProof,type RefundResolution,type RefundRpc} from '@/lib/cashierRefundIntent';

type Props={actorId:string|null;clubId:string|null;tournamentId:string|null;epoch:number;enabled:boolean;authorized:boolean;
 canDispatch:boolean;rpc:RefundRpc;mutationLock:MutableRefObject<boolean>;onPaid?:()=>void};
export function useCashierRefundRecovery(p:Props){
 const {actorId,clubId,mutationLock,rpc,enabled,authorized}=p;
 const scope=JSON.stringify([p.actorId,p.clubId,p.tournamentId,p.epoch,p.enabled,p.authorized]);
 const current=useRef(p);current.current=p;const active=useRef(scope);active.current=scope;
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),reader=useRef<AbortController|null>(null),reload=useRef<(()=>void)|null>(null);
 const getJournal=useCallback(()=>{try{return{row:p.enabled&&p.authorized&&p.actorId&&p.clubId?readRefundJournal(localStorage,p.actorId,p.clubId):null,error:false};}catch{return{row:null,error:true};}},[p.enabled,p.authorized,p.actorId,p.clubId]);
 const [journalState,setJournal]=useState(()=>({scope,...getJournal()}));
 const [state,setState]=useState<{scope:string;intent?:RefundIntent;proof:RefundProof|null;matches:boolean;verified:boolean;error:string|null}>({scope,proof:null,matches:false,verified:false,error:null});
 const [busyState,setBusy]=useState({scope,busy:false}),[noticeState,setNotice]=useState({scope,text:''});
 const journal=journalState.scope===scope?journalState:{scope,row:null,error:false};
 const data=state.scope===scope&&(!state.intent||(journal.row?.intent.actorId===state.intent.actorId&&sameRefundPayload(state.intent.payload,journal.row.intent.payload)))?state:null;
 const busy=busyState.scope===scope&&busyState.busy;
 const live=useCallback(()=>alive.current&&active.current===scope&&current.current.enabled&&current.current.authorized,[scope]);
 const refreshJournal=useCallback(()=>{if(live())setJournal({scope,...getJournal()});},[scope,live,getJournal]);
 const clearPrivate=useCallback((message:string|null=null)=>setState({scope,proof:null,matches:false,verified:false,error:message}),[scope]);
 const apply=useCallback(async(intent:RefundIntent,result:RefundResolution,isCurrent:()=>boolean)=>{
  const valid=()=>live()&&isCurrent();if(!valid())return;
  if(result.status==='denied'){clearPrivate('Chưa xác minh được quyền xem chứng từ hoàn tiền.');setNotice({scope,text:''});return;}
  if(result.status==='unknown'){clearPrivate('Chưa xác minh được chứng từ hoàn tiền. Giữ nguyên yêu cầu để kiểm tra lại.');return;}
  if(result.status==='paid'){
   let changed=false;
   try{
    if(!navigator.locks)throw Error('no_lock');
    await navigator.locks.request(refundJournalKey(intent.actorId,intent.payload.club_id),()=>{
     if(!valid())return;const old=readRefundJournal(localStorage,intent.actorId,intent.payload.club_id);
     if(old?.state==='pending'){saveRefundJournal(localStorage,intent,'settled');changed=true;}
    });
   }catch{if(valid())setNotice({scope,text:'Đã xác minh khoản chi nhưng chưa lưu được trạng thái trên máy. Giữ yêu cầu và kiểm tra lại.'});}
   if(!valid())return;refreshJournal();setState({scope,intent,proof:result.proof,matches:result.matchesIntent,verified:true,error:null});
   if(changed)current.current.onPaid?.();return;
  }
  setState({scope,intent,proof:null,matches:false,verified:true,error:null});
  if(result.status==='rejected')setNotice({scope,text:result.error==='refund_shift_changed'
   ?'Ca tiền mặt của yêu cầu đã thay đổi. Chưa ghi chi; kiểm tra ca và đối soát trước khi tiếp tục.'
   :'Máy chủ chưa cho phép chi hoàn. Kiểm tra xác nhận Floor và điều kiện hoàn; giữ nguyên yêu cầu.'});
 },[scope,live,clearPrivate,refreshJournal]);
 useEffect(()=>{
  alive.current=true;setJournal({scope,...getJournal()});
  if(!enabled||!authorized)return()=>{alive.current=false;};
  const stop=()=>{generation.current++;reader.current?.abort();reader.current=null;};
  const load=async()=>{
   if(!live()||document.hidden||flight.current||reader.current)return;
   const saved=getJournal();setJournal({scope,...saved});
   if(saved.error){clearPrivate('Không đọc được yêu cầu hoàn đã lưu.');return;}
   const intent=saved.row?.intent;
   if(!intent||intent.payload.tournament_id!==current.current.tournamentId){clearPrivate();return;}
   const controller=new AbortController(),epoch=++generation.current;reader.current=controller;
   try{const response=await observeTrackerContextRead(rpc(intent,'read',controller.signal));
    if(!live()||epoch!==generation.current)return;
    await apply(intent,response.error?{status:'unknown'}:parseRefundResolution(intent,response.data),()=>epoch===generation.current&&!document.hidden);
   }catch{if(live()&&epoch===generation.current)clearPrivate('Chưa xác minh được chứng từ hoàn tiền. Kiểm tra lại khi có kết nối.');}
   finally{controller.abort();if(reader.current===controller)reader.current=null;}
  };
  const refresh=()=>{stop();if(live()){clearPrivate();void load();}};reload.current=refresh;void load();
  const timer=window.setInterval(()=>void load(),2000),visibility=()=>{if(document.hidden){stop();clearPrivate();setNotice({scope,text:''});}else refresh();};
  const storage=(e:StorageEvent)=>{if(e.key===null||e.key===refundJournalKey(actorId??'',clubId??''))refresh();};
  window.addEventListener('storage',storage);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;stop();if(flight.current){flight.current.abort();flight.current=null;mutationLock.current=false;}
   reload.current=null;clearInterval(timer);window.removeEventListener('storage',storage);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visibility);};
 },[scope,rpc,getJournal,live,clearPrivate,apply,actorId,clubId,mutationLock,enabled,authorized]);
 const run=async(payload?:RefundPayload)=>{
  if(!live()||document.hidden||!current.current.canDispatch||flight.current||current.current.mutationLock.current)return;
  if(!navigator.locks){setNotice({scope,text:'Trình duyệt chưa hỗ trợ giữ yêu cầu giữa các tab. Chưa gửi yêu cầu chi hoàn.'});return;}
  const controller=new AbortController();flight.current=controller;current.current.mutationLock.current=true;setBusy({scope,busy:true});setNotice({scope,text:''});
  generation.current++;reader.current?.abort();reader.current=null;clearPrivate();let dispatched=false,deadline:ReturnType<typeof setTimeout>|undefined;
  try{
   const intent=await navigator.locks.request(refundJournalKey(p.actorId!,p.clubId!),()=>{
    if(!live()||!current.current.canDispatch)throw Error('scope_changed');
    const old=readRefundJournal(localStorage,p.actorId!,p.clubId!);
    if(old?.state==='pending'){
     if(payload)throw Error('pending_intent');if(old.intent.payload.tournament_id!==p.tournamentId)throw Error('tour_changed');return old.intent;
    }
    if(!payload||payload.club_id!==p.clubId||payload.tournament_id!==p.tournamentId)throw Error('scope_changed');
    const next={actorId:p.actorId!,payload};saveRefundJournal(localStorage,next,'pending');return next;
   });
   if(!live())return;refreshJournal();dispatched=true;
   const response=await Promise.race([Promise.resolve(p.rpc(intent,'pay',controller.signal)),new Promise<never>((_,reject)=>{
    deadline=setTimeout(()=>{controller.abort();reject(Error('unknown'));},15000);
   })]);
   if(!live())return;await apply(intent,response.error?{status:'unknown'}:parseRefundResolution(intent,response.data),()=>flight.current===controller&&!document.hidden);
  }catch{if(live())setNotice({scope,text:dispatched?'Chưa xác minh được kết quả chi hoàn. Giữ nguyên yêu cầu; hệ thống chỉ đọc lại chứng từ.':'Chưa gửi yêu cầu chi hoàn. Kiểm tra yêu cầu đã lưu và đúng tour trước khi thử lại.'});}
  finally{clearTimeout(deadline);if(flight.current===controller){controller.abort();flight.current=null;current.current.mutationLock.current=false;
    if(live()){refreshJournal();setBusy({scope,busy:false});reload.current?.();}}}
 };
 const pending=journal.row?.state==='pending',sameTour=journal.row?.intent.payload.tournament_id===p.tournamentId;
 return{enabled:p.enabled,authorized:p.authorized,busy,pending,outOfScope:!!journal.row&&!sameTour,journalError:journal.error,
  pendingIntent:pending&&sameTour&&data?.verified&&p.authorized?journal.row!.intent.payload:null,
  proof:journal.row&&sameTour?data?.proof??null:null,matchesIntent:data?.matches??false,error:data?.error??null,
  notice:noticeState.scope===scope?noticeState.text:'',canRetry:pending&&sameTour&&!!data?.verified&&!data.proof&&!busy&&p.canDispatch,
  pay:(payload:RefundPayload)=>run(payload),retry:()=>run(),refresh:()=>reload.current?.()};
}
