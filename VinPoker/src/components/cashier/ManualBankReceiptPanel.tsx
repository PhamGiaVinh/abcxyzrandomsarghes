import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {formatVND,formatDateTime} from '@/lib/format';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {cashPaymentJournalKey,readCashPaymentJournal} from '@/lib/cashPaymentIntent';
import {manualBankJournalKey,readManualBankJournal,persistManualBankIntent,settleManualBankIntent,
 normalizeManualBankReference,parseManualBankWorkspace,resolveManualBankIntent,manualBankConfirmation,
 type ManualBankIntent,type ManualBankWorkspace,type ManualBankRpc,type ManualBankConfirmation} from '@/lib/manualBankIntent';

type Context={actorId:string;clubId:string;epoch:number;rpc:ManualBankRpc};
type Registration={id:string;tournament_id:string;remaining:number;reference_code:string|null};
const contextKey=(p:Context,bank:string|null)=>JSON.stringify([p.actorId,p.clubId,p.epoch,bank]);
function useWorkspace(p:Context,bank:string|null,enabled:boolean,registration:string|null=null){
 const {clubId,rpc}=p;const key=JSON.stringify([contextKey(p,bank),registration]),retry=useRef<(()=>void)|null>(null);
 const verified=useRef<{key:string;value:ManualBankWorkspace}|null>(null);
 const [state,setState]=useState<{key:string;value:ManualBankWorkspace|null;error:string|null;checking:boolean}>({key:'',value:null,error:null,checking:false});
 useEffect(()=>{
  if(!enabled){verified.current=null;setState({key,value:null,error:null,checking:false});return;}
  let alive=true,generation=0,controller:AbortController|null=null;
  const load=async(force=false)=>{
   if(!alive||document.hidden||(!force&&controller))return;
   if(force){controller?.abort();verified.current=null;}const current=new AbortController(),revision=++generation;controller=current;
   setState(old=>({key,value:!force&&old.key===key?old.value:null,error:null,checking:true}));
   try{
    const response=await observeTrackerContextRead(rpc('get_cashier_manual_bank_workspace_v1',{p_club_id:clubId,p_bank_transaction_id:bank,p_registration_id:registration},current.signal));
    if(!alive||revision!==generation)return;
    if(response.error)throw Error('unverified');const value=parseManualBankWorkspace(response.data,clubId,bank,registration);
    verified.current={key,value};setState({key,value,error:null,checking:false});
   }catch{if(alive&&revision===generation){verified.current=null;setState({key,value:null,error:'Chưa xác minh được phiếu chuyển khoản. Hãy thử tải lại.',checking:false});}}
   finally{current.abort();if(controller===current)controller=null;}
  };
  retry.current=()=>void load(true);void load();
  const focus=()=>void load(true),visibility=()=>{
   if(document.hidden){generation++;controller?.abort();controller=null;verified.current=null;setState({key,value:null,error:null,checking:false});}
   else void load(true);
  };
  const timer=window.setInterval(()=>void load(),5000);
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);
  return()=>{alive=false;generation++;controller?.abort();verified.current=null;retry.current=null;window.clearInterval(timer);
   window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);};
 },[clubId,rpc,bank,registration,enabled,key]);
 return{...(state.key===key?state:{value:null,error:null,checking:enabled}),refresh:useCallback(()=>retry.current?.(),[]),
  authorized:()=>verified.current?.key===key&&verified.current.value.can_reconcile};
}
function useIntent(p:Context,allowed:()=>boolean,onResolved?:(status:'recorded'|'rejected'|'cancelled',message:string,confirmation:ManualBankConfirmation|null)=>void){
 const load=useCallback(()=>{
  let pending:ManualBankIntent|null=null,error=false,cashBlocked=false;
  try{const row=readManualBankJournal(localStorage,p.actorId,p.clubId);pending=row?.state==='pending'?row.intent:null;}catch{error=true;}
  try{cashBlocked=readCashPaymentJournal(localStorage,p.actorId,p.clubId)?.state==='pending';}catch{cashBlocked=true;}
  return{pending,error,cashBlocked};
 },[p.actorId,p.clubId]);
 const [journal,setJournal]=useState(load),[busy,setBusy]=useState(false),[missing,setMissing]=useState(false),[notice,setNotice]=useState<string|null>(null);
 const alive=useRef(false),flight=useRef<AbortController|null>(null),canProceed=useRef(allowed);canProceed.current=allowed;
 useEffect(()=>{
  alive.current=true;setJournal(load());const changed=(event:StorageEvent)=>{
   if(event.key===null||[manualBankJournalKey(p.actorId,p.clubId),cashPaymentJournalKey(p.actorId,p.clubId)].includes(event.key))setJournal(load());
  };window.addEventListener('storage',changed);
  return()=>{alive.current=false;flight.current?.abort();window.removeEventListener('storage',changed);};
 },[load,p.actorId,p.clubId]);
 const run=async(action:'record'|'read'|'cancel',create?:()=>ManualBankIntent)=>{
  if(flight.current||!canProceed.current()||journal.error)return;
  if(!navigator.locks){setNotice('Trình duyệt chưa hỗ trợ giữ yêu cầu giữa các tab. Chưa thể ghi nhận.');return;}
  const controller=new AbortController();flight.current=controller;setBusy(true);setNotice(null);setMissing(false);
  try{
   const intent=await navigator.locks.request(cashPaymentJournalKey(p.actorId,p.clubId),()=>{
    if(!alive.current||!canProceed.current())throw Error('context_changed');
    if(create){const next=create();persistManualBankIntent(localStorage,next);return next;}
    const saved=readManualBankJournal(localStorage,p.actorId,p.clubId);if(saved?.state!=='pending')throw Error('journal_changed');return saved.intent;
   });
   if(!alive.current)return;setJournal(load());
   const result=await resolveManualBankIntent((name,args)=>p.rpc(name,args,controller.signal),intent,action);
   if(!alive.current||!canProceed.current())return;
   if(result.status==='unknown'){
    setMissing(action==='read'&&result.verifiedMissing===true);setNotice('Chưa xác minh được kết quả. Không ghi lại khoản thu; kiểm tra yêu cầu đang chờ.');return;
   }
   await navigator.locks.request(cashPaymentJournalKey(p.actorId,p.clubId),()=>{
    if(!alive.current||!canProceed.current())throw Error('context_changed');settleManualBankIntent(localStorage,intent);
   });
   if(!alive.current)return;setJournal(load());
   const reasons:Record<string,string>={manual_bank_disabled:'Đang tạm dừng ghi phiếu mới.',amount_exceeds_remaining:'Số tiền vượt phần còn phải thu. Hãy tải lại đăng ký.',
    bank_event_already_available:'SePay đã có giao dịch mang mã này. Mở đối soát SePay để kiểm tra, không ghi thu lần nữa.',
    bank_reference_already_recorded:'Mã giao dịch đã được dùng cho phiếu khác. Hãy đối chiếu chứng từ.',bank_account_not_available:'Tài khoản nhận đã thay đổi hoặc không còn hợp lệ.',
    bank_match_changed_or_unavailable:'Số tiền, tài khoản hoặc mã đăng ký chưa khớp. Chưa ghép phiếu.',registration_not_pending:'Đăng ký không còn chờ thu. Hãy tải lại để kiểm tra.'};
   const message=result.status==='cancelled'?'Đã đóng yêu cầu chưa ghi. Không xóa hoặc hoàn khoản tiền đã nhận.'
    :result.status==='rejected'?(reasons[String(result.result.error)]??'Máy chủ từ chối yêu cầu. Chưa ghi thêm khoản thu.')
    :intent.operation==='reconcile'?'Đã ghép giao dịch vào phiếu đã thu. Không cộng thu lần hai.'
    :result.result.already_recorded===true?'Chứng từ này đã được ghi trước đó. Không tạo phiếu thu thứ hai.'
    :`Đã ghi phiếu ${formatVND(intent.amount)} · chờ đối soát SePay.`;
   setNotice(message);onResolved?.(result.status,message,manualBankConfirmation(p.actorId,p.clubId,intent,result));
  }catch{if(alive.current){setJournal(load());setNotice('Chưa thể xác minh yêu cầu. Giữ nguyên phiếu và kiểm tra lại; không nhập thêm khoản thu.');}}
  finally{controller.abort();if(flight.current===controller)flight.current=null;if(alive.current)setBusy(false);}
 };
 return{...journal,busy,missing,notice,run};
}
type Channel=ReturnType<typeof useIntent>;
function Recovery({channel,allowed}:{channel:Channel;allowed:boolean}){
 if(channel.error)return <p role="alert">Không đọc được yêu cầu đã lưu. Chưa thể ghi khoản mới.</p>;
 return <>
  {channel.cashBlocked&&!channel.pending&&<p role="alert">Khoản thu tiền mặt trước chưa được xác minh. Kiểm tra yêu cầu đó trước khi ghi phiếu khác.</p>}
  {channel.pending&&<div role="alert" className="space-y-2 rounded-lg border border-warning/40 p-3">
   <p>Đang giữ yêu cầu trước. Không nhập lại khoản chuyển khoản.</p>
   {allowed&&channel.pending.operation==='record'&&<p>{formatVND(channel.pending.amount)} · mã ngân hàng {channel.pending.bank_reference}</p>}
   <div className="flex flex-wrap gap-2">
    <Button disabled={channel.busy||!allowed} variant="outline" onClick={()=>void channel.run('read')}>Kiểm tra phiếu đang chờ</Button>
    {channel.missing&&<Button disabled={channel.busy||!allowed} onClick={()=>void channel.run('record')}>Gửi lại cùng yêu cầu</Button>}
    <Button disabled={channel.busy||!allowed} variant="outline" onClick={()=>void channel.run('cancel')}>Đóng yêu cầu chưa ghi</Button>
   </div>
  </div>}
  {channel.notice&&<p role="status" className="text-sm">{channel.notice}</p>}
 </>;
}
type RecordProps=Context&{registration:Registration|null;onRecorded:(message:string,confirmation?:ManualBankConfirmation|null)=>void;onPendingChange?:(pending:boolean)=>void};
export function ManualBankRecordPanel(p:RecordProps){
 return <RecordSession key={contextKey(p,p.registration?.id??null)} {...p}/>;
}
function RecordSession(p:RecordProps){
 const [open,setOpen]=useState(()=>{try{return readManualBankJournal(localStorage,p.actorId,p.clubId)?.state==='pending';}catch{return true;}});
 const scope=useWorkspace(p,null,open,p.registration?.id??null),current=useRef(scope);current.current=scope;
 const allowed=()=>!!current.current.authorized();
 const channel=useIntent(p,allowed,(status,message,confirmation)=>{
  if(status==='recorded'){setOpen(false);p.onRecorded(message,confirmation);}
  else scope.refresh();
 });
 const onPendingChange=p.onPendingChange;
 useEffect(()=>{onPendingChange?.(!!channel.pending||channel.error);},[channel.pending,channel.error,onPendingChange]);
 const [account,setAccount]=useState(''),[amount,setAmount]=useState(''),[reference,setReference]=useState(''),[note,setNote]=useState(''),[formError,setFormError]=useState<string|null>(null);
 if(!p.registration&&!channel.pending&&!channel.error&&!channel.notice)return null;
 const pendingRecord=channel.pending?.operation==='record'?channel.pending:null;
 const selected=scope.value?.accounts.find(a=>a.id===(pendingRecord?.bank_account_id??account))??(!pendingRecord&&scope.value?.accounts.length===1?scope.value.accounts[0]:undefined);
 const locked=channel.busy||!!channel.pending||channel.error||channel.cashBlocked||!scope.value?.can_record;
 const submit=()=>{
  setFormError(null);const value=Number(amount),bankReference=normalizeManualBankReference(reference);
  if(!p.registration||!selected||!/^\d+$/.test(amount)||!Number.isSafeInteger(value)||value<=0||value>p.registration.remaining
   ||!/^[A-Z0-9][A-Z0-9._/-]{3,119}$/.test(bankReference)||note.length>500){setFormError('Kiểm tra tài khoản, số tiền còn phải thu và mã giao dịch ngân hàng.');return;}
  const registration=p.registration;
  void channel.run('record',()=>({version:1,operation:'record',actor_id:p.actorId,club_id:p.clubId,request_id:crypto.randomUUID(),
   tournament_id:registration.tournament_id,registration_id:registration.id,bank_account_id:selected.id,bank_reference:bankReference,amount:value,note:note.trim()||null}));
 };
 return <section aria-label="Chuyển khoản chờ đối soát" className="space-y-3 rounded-xl border border-border bg-card p-4 text-foreground">
  <button type="button" aria-expanded={open} className="min-h-11 text-left font-semibold" onClick={()=>setOpen(v=>!v)}>Đã nhận chuyển khoản, SePay chưa về</button>
  {open&&<>
   <p className="text-sm text-muted-foreground">Chỉ ghi khi đã thực nhận tiền. Phiếu này chưa được SePay xác minh.</p>
   {scope.error?<div role="alert"><p>{scope.error}</p><Button variant="outline" onClick={scope.refresh}>Tải lại phiếu chuyển khoản</Button></div>
    :!scope.value?<p role="status">Đang kiểm tra tài khoản và quyền ghi phiếu…</p>:<>
     {!scope.value.can_record&&<p role="status">Đang tạm dừng ghi phiếu mới. Các phiếu đã nhận vẫn được giữ để đối soát.</p>}
     {p.registration&&scope.value.receipts.map(r=><div key={r.id} className="space-y-1 rounded-lg border border-border p-3 text-sm">
      <p className="font-semibold">Phiếu {r.reference_code??'chuyển khoản'} · {formatVND(r.amount)}</p>
      <p className="break-words">Mã ngân hàng {r.bank_reference} · tài khoản {r.account_number}</p>
      <p>{r.reconciliation_state==='reconciled'?'Đã đối soát SePay':'Đã nhận · chờ đối soát SePay'} · {formatDateTime(r.created_at)}</p>
     </div>)}
     {channel.pending&&p.registration&&pendingRecord?.registration_id!==p.registration.id&&<p role="status">Yêu cầu trước thuộc chứng từ khác. Kiểm tra yêu cầu đó trước khi ghi cho đăng ký đang chọn.</p>}
     {p.registration&&p.registration.remaining>0&&(!channel.pending||pendingRecord?.registration_id===p.registration.id)&&<div className="space-y-3">
      <p className="text-sm">Đăng ký {p.registration.reference_code??'đã chọn'} · còn phải thu {formatVND(p.registration.remaining)}</p>
      <label className="block text-sm">Tài khoản nhận<select aria-label="Tài khoản nhận chuyển khoản" disabled={locked} value={selected?.id??''} onChange={e=>setAccount(e.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-input bg-background p-2">
       <option value="">Chọn tài khoản</option>{scope.value.accounts.map(a=><option key={a.id} value={a.id}>{a.label} · {a.account_number}</option>)}</select></label>
      <label className="block text-sm">Số tiền chuyển khoản đã nhận (VND)<input inputMode="numeric" disabled={locked} value={pendingRecord?String(pendingRecord.amount):amount} onChange={e=>setAmount(e.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-input bg-background p-2"/></label>
      <label className="block text-sm">Mã giao dịch ngân hàng<input disabled={locked} value={pendingRecord?.bank_reference??reference} onChange={e=>setReference(e.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-input bg-background p-2"/></label>
      <label className="block text-sm">Ghi chú (không bắt buộc)<input disabled={locked} maxLength={500} value={pendingRecord?pendingRecord.note??'':note} onChange={e=>setNote(e.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-input bg-background p-2"/></label>
      {formError&&<p role="alert">{formError}</p>}
      <Button disabled={locked||!selected} onClick={submit}>Ghi chuyển khoản đã nhận</Button>
     </div>}
     <p className="text-xs text-muted-foreground">Đã kiểm tra {formatDateTime(scope.value.as_of)}</p>
    </>}
   <Recovery channel={channel} allowed={allowed()}/>
  </>}
 </section>;
}
export function ManualBankReconciliationPanel(p:Context&{bankId:string;onReconciled:(message:string)=>void;onNewTransfer?:()=>void}){
 return <ReconcileSession key={contextKey(p,p.bankId)} {...p}/>;
}
function ReconcileSession(p:Context&{bankId:string;onReconciled:(message:string)=>void;onNewTransfer?:()=>void}){
 const scope=useWorkspace(p,p.bankId,true),current=useRef(scope);current.current=scope;
 const allowed=()=>!!current.current.authorized();
 const channel=useIntent(p,allowed,(status,message)=>{scope.refresh();if(status==='recorded')p.onReconciled(message);});
 const blocked=channel.busy||!!channel.pending||channel.error||channel.cashBlocked||!allowed();
 return <section aria-label="Ghép phiếu đã thu" className="space-y-3 text-foreground">
  {scope.error?<div role="alert"><p>{scope.error}</p><Button onClick={scope.refresh}>Tải lại đối chiếu</Button></div>
   :!scope.value?<p role="status">Đang đối chiếu phiếu đã nhận…</p>:!scope.value.bank?<p role="alert">Không thấy giao dịch đã được SePay xác minh trong CLB này.</p>:<>
    <p>SePay đã xác minh {formatVND(scope.value.bank.amount)}. Ghép vào phiếu đã thu sẽ không cộng thu lần hai.</p>
    {scope.value.receipts.length===0?<>
     <p>Không có phiếu chuyển khoản đã thu cùng mã đăng ký.</p>
     {p.onNewTransfer&&<Button disabled={blocked} onClick={p.onNewTransfer}>Chưa ghi thu · xác nhận khoản chuyển mới</Button>}
    </>:scope.value.receipts.map(r=>{
     const match=scope.value?.matches.find(m=>m.manual_receipt_id===r.id);
     return <div key={r.id} className="space-y-2 rounded-lg border border-border p-3">
      <p className="font-semibold">{r.reference_code??'Phiếu chuyển khoản'} · {formatVND(r.amount)}</p>
      <p className="break-words text-sm">Mã ngân hàng {r.bank_reference}</p>
      {r.reconciliation_state==='reconciled'?<p role="status">Đã đối soát phiếu này.</p>:match?<Button disabled={blocked} onClick={()=>void channel.run('record',()=>({version:1,operation:'reconcile',actor_id:p.actorId,
       club_id:p.clubId,manual_receipt_id:r.id,bank_transaction_id:p.bankId,expected_token:match.expected_token,request_id:crypto.randomUUID()}))}>Ghép vào phiếu đã thu</Button>
       :<p role="alert">Số tiền hoặc tài khoản chưa khớp. Giữ phiếu chờ đối soát, không thu thêm.</p>}
     </div>;
    })}
    <p className="text-xs text-muted-foreground">Đã kiểm tra {formatDateTime(scope.value.as_of)}</p>
   </>}
  <Recovery channel={channel} allowed={allowed()}/>
 </section>;
}
export function ManualBankPendingSummary(p:Context){
 const scope=useWorkspace(p,null,true);
 return <section aria-label="Phiếu chuyển khoản chưa đối soát" className="mt-4 space-y-2 rounded-lg border border-border p-3 text-foreground">
  <h3 className="font-semibold">Chuyển khoản đã nhận · chờ đối soát toàn CLB</h3>
  {scope.error?<div role="alert"><p>{scope.error}</p><Button variant="outline" onClick={scope.refresh}>Tải lại phiếu</Button></div>
   :!scope.value?<p role="status">Đang tải phiếu chuyển khoản…</p>:<>
    <p>{scope.value.pending_count} phiếu · {formatVND(scope.value.pending_amount)}</p>
    <p className="text-xs text-muted-foreground">Gồm các kỳ trước còn chờ đối soát. Đây là khoản đã ghi thu, không cộng thêm vào tổng doanh thu. Đã kiểm tra {formatDateTime(scope.value.as_of)}.</p>
   </>}
 </section>;
}
