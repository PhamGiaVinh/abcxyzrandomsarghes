import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {readCorrectionQueue,type CorrectionSubject,type CorrectionSelection,type CorrectionQueueItem} from '@/lib/onlinePoker/tournamentCorrection';
import {useTournamentCorrection} from '@/lib/onlinePoker/useTournamentCorrection';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';

type Props={onAccessDenied?:()=>void;backend:string;actorId:string;clubId:string;activeTournamentId:string|null;subject:CorrectionSubject|null;onSelectTournament:(id:string)=>void;onSettled:()=>void};
const reversalMessage='Đã xác minh đảo vé chưa dùng. Chứng từ gốc được giữ nguyên.';
const amount=(v:string)=>BigInt(v).toLocaleString('vi-VN')+'đ';
function queueSubject(r:CorrectionQueueItem):CorrectionSubject{return{ticketId:r.ticketId,targetTournamentId:r.targetTournamentId,entryId:r.entryId,recipientPlayerId:r.recipientPlayerId,recipientName:r.recipientName,targetName:r.targetName,entryPriceVnd:r.entryPriceVnd,buyInVnd:r.buyInVnd,feeVnd:r.feeVnd};}
export function SatelliteCorrectionPanel({onAccessDenied,backend,actorId,clubId,activeTournamentId,subject,onSelectTournament,onSettled}:Props){
 const client=useSupabaseClient(),field=useId(),[offset,setOffset]=useState(0),[mode,setMode]=useState<'request'|'approve'|null>(null),[selectedId,setSelectedId]=useState<string|null>(null),[reason,setReason]=useState(''),[checked,setChecked]=useState(false);
 const lastSelection=useRef<string|null>(null),clearForm=useCallback(()=>{lastSelection.current=null;setMode(null);setSelectedId(null);setReason('');setChecked(false);},[]);
 const load=useCallback((signal:AbortSignal)=>readCorrectionQueue(client,actorId,clubId,offset,signal),[client,actorId,clubId,offset]);
 const read=useTournamentRead('ticket-correction:'+JSON.stringify([backend,actorId,clubId,offset]),load),q=read.status==='ready'?read.data:null;
 useEffect(()=>{if(read.status==='error'&&read.code==='42501')onAccessDenied?.();},[read.status,read.code,onAccessDenied]);
 const refreshQueue=read.refresh,settled=useCallback(()=>{refreshQueue();onSettled();},[refreshQueue,onSettled]);
 const control=useTournamentCorrection(client,backend,{actorId,clubId,activeTournamentId,canApprove:q?.canApprove??false,denied:read.status==='error'},settled,clearForm);
 const pending=control.journal.intent,locked=control.busy||control.journal.failed||!!pending||!q;
 // A queue refresh temporarily retires the proof. Keep only the request id for the refreshed owner view.
 const [reversalId,setReversalId]=useState<string|null>(null);
 useEffect(()=>{setReversalId(null);},[backend,actorId,clubId,activeTournamentId,offset]);
 useEffect(()=>{
  const proof=control.outcome?.proof;
  if(proof?.kind==='confirmed'&&proof.originalReceipt.status==='reversed')setReversalId(proof.originalReceipt.requestId);
  else if(proof||control.busy||pending||mode||read.status==='error'||q?.canApprove===false)setReversalId(null);
 },[control.outcome,control.busy,pending,mode,read.status,q?.canApprove]);
 const reversalConfirmed=reversalId&&q?.canApprove&&q.items.some(item=>
  item.targetTournamentId===activeTournamentId&&item.status==='reversed'&&item.reversalRequestId===reversalId);
 const availableSubject=q&&subject&&!q.items.some(r=>r.ticketId===subject.ticketId&&r.status==='reversed')?subject:null,selected=q?.items.find(r=>r.correctionRequestId===selectedId);
 const selection:CorrectionSelection|null=mode==='request'&&availableSubject?{subject:availableSubject,correctionRequestId:null,canApprove:false,blockedByParticipation:false}:
  mode==='approve'&&q?.canApprove&&selected?.status==='held'&&!selected.blockedByParticipation?{subject:queueSubject(selected),correctionRequestId:selected.correctionRequestId,canApprove:true,blockedByParticipation:false}:null;
 const fingerprint=selection?JSON.stringify(selection):null;
 const retire=control.retire;
 useEffect(()=>{const previous=lastSelection.current;lastSelection.current=fingerprint;if(previous!==null&&previous!==fingerprint)retire();},[fingerprint,retire]);
 const open=(next:'request'|'approve',id:string|null=null)=>{control.retire();setMode(next);setSelectedId(id);};
 const reasonValid=reason.trim().length>=8&&reason.trim().length<=500,targetMismatch=!!selection&&activeTournamentId!==selection.subject.targetTournamentId;
 return <section aria-label="Điều chỉnh vé Satellite" className="space-y-3 border-t border-white/15 pt-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Điều chỉnh vé Satellite</h3><Button type="button" variant="outline" disabled={control.busy} onClick={read.refresh}>Kiểm tra yêu cầu điều chỉnh</Button></div>
  <p className="text-sm text-muted-foreground">Yêu cầu được giữ để owner xem xét. Chỉ vé chưa sử dụng mới có thể được owner duyệt đảo; lịch sử gốc được giữ nguyên.</p>
  {read.status==='loading'&&<p role="status" className="text-sm">Đang kiểm tra yêu cầu và quyền xử lý…</p>}
  {read.status==='error'&&<p role="alert" className="text-sm text-amber-200">Chưa xác minh được hàng chờ hoặc quyền xử lý. Kiểm tra kết nối và quyền rồi thử lại.</p>}
  {control.journal.failed&&<p role="alert" className="text-sm text-amber-200">Chưa đọc được yêu cầu điều chỉnh đã lưu. Tạm dừng để giữ nguyên kết quả.</p>}
  {pending&&<div className="space-y-2 rounded-xl border border-amber-300/30 p-3 text-sm"><p role="status">Còn yêu cầu {pending.operation==='request'?'gửi điều chỉnh':'owner đảo vé'} cho {pending.expected.recipientName||pending.expected.recipientPlayerId.slice(0,8)} tại {pending.expected.targetName} cần xác minh.</p>
   {activeTournamentId!==pending.expected.targetTournamentId&&<Button type="button" variant="outline" disabled={control.busy} onClick={()=>onSelectTournament(pending.expected.targetTournamentId)}>Chọn giải đích của điều chỉnh đã lưu</Button>}
   <Button type="button" variant="outline" disabled={control.busy||control.journal.failed||!q||!activeTournamentId} onClick={()=>void control.resume()}>Kiểm tra yêu cầu điều chỉnh đã lưu</Button>
  </div>}
  {control.issue&&<p role="alert" className="text-sm text-amber-200">{control.issue}</p>}
  {!control.outcome&&reversalConfirmed&&<p role="status" className="rounded-xl border border-emerald-300/30 p-3 text-sm">{reversalMessage}</p>}
  {control.outcome&&<div role="status" className="space-y-1 rounded-xl border border-emerald-300/30 p-3 text-sm">
   <p>{control.outcome.proof.kind==='confirmed'?(control.outcome.proof.originalReceipt.status==='held'?'Đã giữ yêu cầu điều chỉnh. Chưa đảo vé.':reversalMessage):
    ['satellite_reversal_unsafe_after_play_or_move','satellite_reversal_after_floor_arrival'].includes(control.outcome.proof.reason)?'Server từ chối đảo vé vì entry đã chơi hoặc chuyển ghế. Yêu cầu điều chỉnh được giữ để đối soát.':'Server chưa áp dụng yêu cầu này. Kiểm tra lại vé và chứng từ trước khi xác nhận mới.'}</p>
   <p className="break-words">{control.outcome.intent.expected.targetName}</p><p className="break-all">Mã yêu cầu: {control.outcome.intent.requestId}</p>
  </div>}
  {availableSubject&&!pending&&<Button type="button" variant="outline" disabled={locked} onClick={()=>open('request')}>Yêu cầu điều chỉnh vé này</Button>}
  {selection&&!pending&&<form aria-label={mode==='request'?'Gửi yêu cầu điều chỉnh':'Owner duyệt đảo vé'} className="space-y-3 rounded-xl border border-white/15 p-3" onSubmit={e=>{e.preventDefault();if(!locked&&!targetMismatch&&reasonValid&&(mode!=='approve'||checked))void control.begin(mode!,selection,reason);}}>
   <p className="break-words text-sm font-medium">{selection.subject.recipientName||selection.subject.recipientPlayerId.slice(0,8)} · {selection.subject.targetName}</p><p className="text-sm">Giá trị đã chốt: {amount(selection.subject.entryPriceVnd)}</p><p className="break-all text-xs text-muted-foreground">Entry: {selection.subject.entryId}</p>
   {targetMismatch&&<Button type="button" variant="outline" disabled={control.busy} onClick={()=>onSelectTournament(selection.subject.targetTournamentId)}>Chọn giải đích của điều chỉnh</Button>}
   <label className="block text-sm" htmlFor={field+'-reason'}>{mode==='request'?'Lý do yêu cầu điều chỉnh':'Lý do owner duyệt đảo vé'}</label><Textarea id={field+'-reason'} value={reason} maxLength={500} disabled={locked} onChange={e=>setReason(e.target.value)} className="min-h-24"/>
   {mode==='approve'&&<label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={checked} disabled={locked} onChange={e=>setChecked(e.target.checked)}/><span>Tôi đã kiểm tra đúng vé, người nhận và entry chưa được sử dụng. Server kiểm tra lại trước khi ghi.</span></label>}
   <div className="flex flex-wrap gap-2"><Button type="submit" variant={mode==='approve'?'destructive':'default'} disabled={locked||targetMismatch||!reasonValid||(mode==='approve'&&!checked)}>{mode==='request'?'Gửi yêu cầu để owner xem xét':'Owner xác nhận đảo vé chưa sử dụng'}</Button><Button type="button" variant="outline" disabled={control.busy} onClick={control.retire}>Đóng phần xác nhận</Button></div>
  </form>}
  {q&&<><h4 className="text-sm font-semibold">{q.canApprove?'Yêu cầu điều chỉnh của CLB':'Yêu cầu điều chỉnh của tôi'}</h4>{q.items.length===0?<p className="text-sm text-muted-foreground">Chưa có yêu cầu ở trang này.</p>:<ul className="space-y-3">{q.items.map(r=><li key={r.correctionRequestId} className="min-w-0 space-y-2 rounded-xl border border-white/15 p-3 text-sm">
   <p className="break-words font-medium">{r.recipientName||r.recipientPlayerId.slice(0,8)} · {r.targetName}</p><p>{r.status==='held'?'Đang giữ để xem xét':'Đã đảo vé; giữ chứng từ gốc'} · {amount(r.entryPriceVnd)}</p><p className="break-words">{r.reason}</p><p className="break-words text-xs text-muted-foreground">{r.requesterName||r.requestedBy.slice(0,8)} · {r.sourceName} · Entry {r.entryNumber}</p>
   <p className="break-all text-xs text-muted-foreground">Mã yêu cầu: {r.correctionRequestId}</p>
   {r.receivedSeat?<p className="text-amber-200">Đã ghi nhận tham dự. Yêu cầu được giữ để đối soát; không thể đảo lượt đổi vé này.</p>:r.blockedByParticipation&&r.status==='held'?<p className="text-amber-200">Entry đã có dấu vết chơi, chuyển ghế hoặc thay đổi. Giữ yêu cầu để đối soát.</p>:null}
   {q.canApprove&&r.status==='held'&&!r.blockedByParticipation&&(activeTournamentId!==r.targetTournamentId?<Button type="button" variant="outline" disabled={control.busy} onClick={()=>onSelectTournament(r.targetTournamentId)}>Chọn giải đích để xử lý</Button>:<Button type="button" variant="outline" disabled={locked} onClick={()=>open('approve',r.correctionRequestId)}>Xem và duyệt đảo vé chưa dùng</Button>)}
  </li>)}</ul>}
  <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" disabled={control.busy||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-25))}>Trang trước</Button><span className="text-xs text-muted-foreground">{BigInt(q.total).toLocaleString('vi-VN')} yêu cầu</span><Button type="button" variant="outline" disabled={control.busy||BigInt(offset+q.items.length)>=BigInt(q.total)} onClick={()=>setOffset(n=>n+25)}>Trang sau</Button></div></>}
 </section>;
}
