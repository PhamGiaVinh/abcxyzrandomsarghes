import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {z} from 'zod';
import {SeatReceiptDialog} from '@/components/tournament/seat/SeatReceiptDialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useSupabaseClient,useSupabaseBackendScope} from '@/integrations/supabase/SupabaseClientContext';
import {ticketIntentKey,verifyTicket,readBearerChoices,type TicketView,type BearerChoices,type TicketReceipt} from '@/lib/onlinePoker/tournamentTicket';
import {useTournamentTicket} from '@/lib/onlinePoker/useTournamentTicket';
import {SatelliteCorrectionPanel} from './SatelliteCorrectionPanel';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';

type Props={scope:string;onPermissionDenied?:()=>void;actorId:string;clubId:string;activeTournamentId:string|null;onSelectTournament:(id:string)=>void;onSettled:()=>void};
const amount=(value:string)=>BigInt(value).toLocaleString('vi-VN')+'đ';
export function ControlledSatelliteTicketPanel(props:Props){
 const backend=useSupabaseBackendScope();
 try{if(!backend)throw Error('TICKET_BACKEND_MISSING');ticketIntentKey(props.actorId,backend,props.clubId);}
 catch{return <p role="alert" className="p-3 text-sm">Chưa xác minh được kết nối của quầy đổi vé. Hãy tải lại trang.</p>;}
 return <TicketAccess key={JSON.stringify([props.scope,backend,props.actorId,props.clubId])} {...props} backend={backend}/>;
}
function TicketAccess(props:Props&{backend:string}){
 const [denied,setDenied]=useState(false);
 const {onPermissionDenied}=props;
 const revoke=useCallback(()=>{setDenied(true);onPermissionDenied?.();},[onPermissionDenied]);
 if(denied)return <p role="alert" className="p-3 text-sm">Không còn quyền xử lý vé. Hãy tải lại trang sau khi được cấp lại quyền.</p>;
 return <TicketScope {...props} onAccessDenied={revoke}/>;
}
function TicketScope({onAccessDenied,onPermissionDenied,actorId,clubId,activeTournamentId,onSelectTournament,onSettled,backend}:Props&{backend:string;onAccessDenied:()=>void}){
 const client=useSupabaseClient(),field=useId(),[code,setCode]=useState(''),[view,setView]=useState<TicketView|null>(null),[choices,setChoices]=useState<BearerChoices|null>(null);
 const[selected,setSelected]=useState<string|null>(null),[query,setQuery]=useState(''),[readBusy,setReadBusy]=useState(false),[readIssue,setReadIssue]=useState('');
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const cancelRead=useCallback(()=>{generation.current++;flight.current?.abort();flight.current=null;if(timer.current)clearTimeout(timer.current);timer.current=null;},[]);
 const clearFields=useCallback(()=>{cancelRead();setCode('');setView(null);setChoices(null);setSelected(null);setQuery('');setReadIssue('');setReadBusy(false);},[cancelRead]);
 const control=useTournamentTicket(client,backend,{actorId,clubId,activeTournamentId,denied:false},{view,choices,selectedPlayerId:selected,code},onSettled,clearFields);
 const readCurrent=useCallback((signal:AbortSignal)=>view?.effectiveReceipt&&code?verifyTicket(client,code,actorId,clubId,signal):Promise.resolve(null),[client,view,code,actorId,clubId]);
 const currentRead=useTournamentRead('ticket-verified:'+JSON.stringify([backend,actorId,clubId,view?.ticketId,view?.codeHash]),readCurrent,view?.effectiveReceipt?2000:60000);
 const shownView=view?.effectiveReceipt?(currentRead.status==='error'?null:currentRead.status==='ready'&&currentRead.data?currentRead.data:view):view;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;cancelRead();};},[cancelRead]);
 const lookup=async(verify:boolean)=>{
  if(control.busy||readBusy)return;const scanned=code,currentView=view,search=query.trim();
  if(verify&&!z.string().uuid().safeParse(scanned.trim()).success){setReadIssue('Nhập đủ mã vé riêng để kiểm tra.');return;}
  if(!verify&&(!currentView||(search.length>0&&search.length<2))){setReadIssue('Nhập ít nhất hai ký tự tên để tìm người nhận.');return;}
  if(verify){control.retire();setCode(scanned);}
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setReadBusy(true);setReadIssue('');setChoices(null);setSelected(null);
  const deadline=setTimeout(()=>controller.abort(),12000);timer.current=deadline;const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted;
  try{
   const next=verify?await verifyTicket(client,scanned,actorId,clubId,controller.signal):currentView;if(!current()||!next)return;
   const options=next.status==='issued'?await readBearerChoices(client,next,verify?'':search,controller.signal):null;if(!current())return;
   setView(next);setChoices(options);if(verify)setQuery('');
  }catch(error){
   if(!alive.current||generation.current!==epoch)return;
   if(error instanceof Error&&'reason' in error&&error.reason==='not_allowed'){
    control.retire();
    setReadIssue('Chưa xác minh được vé hoặc người nhận. Đã xóa mã vé riêng. Kiểm tra quyền Cashier và CLB trước khi quét lại.');
    onPermissionDenied?.();
    return;
   }
   setView(null);setChoices(null);setSelected(null);setReadIssue('Chưa xác minh được vé hoặc người nhận trong CLB hiện tại. Kiểm tra mã vé, kết nối và quyền Cashier rồi thử lại.');
  }finally{clearTimeout(deadline);if(timer.current===deadline)timer.current=null;controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setReadBusy(false);}
 };
 const pending=control.journal.intent,locked=control.busy||readBusy||control.journal.failed||!!pending,chosen=choices?.choices.find(c=>c.playerId===selected),targetMismatch=!!view&&activeTournamentId!==view.targetTournamentId;
 const confirmed=control.outcome?.proof.kind==='confirmed'?control.outcome:null,currentReceipt=confirmed?.proof.kind==='confirmed'?confirmed.proof.effectiveReceipt:shownView?.effectiveReceipt,receiptTargetName=confirmed?.intent.expected.targetName??shownView?.targetTournamentName;
 const correctionSubject=currentReceipt?.status==='redeemed'&&receiptTargetName?{ticketId:currentReceipt.ticketId,targetTournamentId:currentReceipt.targetTournamentId,entryId:currentReceipt.entryId,recipientPlayerId:currentReceipt.redeemedForPlayerId,recipientName:confirmed?.intent.expected.recipientName??null,targetName:receiptTargetName,entryPriceVnd:currentReceipt.targetCreditVnd,buyInVnd:currentReceipt.buyInVnd,feeVnd:currentReceipt.feeVnd}:null;
 const editQuery=(value:string)=>{cancelRead();setReadBusy(false);setReadIssue('');setChoices(null);setSelected(null);setQuery(value);};
 return <section aria-label="Đổi vé Satellite" className="space-y-3 rounded-2xl border border-white/15 bg-[#0a1813] p-4">
  <h2 className="font-semibold">Đổi vé Satellite</h2>
  {control.journal.failed&&<p role="alert" className="text-sm text-amber-200">Chưa đọc được yêu cầu đổi vé đã lưu. Tạm dừng thao tác để giữ nguyên kết quả.</p>}
  {pending&&<div className="space-y-2 rounded-xl border border-amber-300/30 p-3"><p role="status" className="text-sm">Còn yêu cầu đổi vé vào {pending.expected.targetName} cho {pending.expected.recipientName||pending.payload.redeemedForPlayerId.slice(0,8)} cần xác minh.</p>
   {activeTournamentId!==pending.payload.targetTournamentId&&<Button type="button" variant="outline" disabled={control.busy} onClick={()=>onSelectTournament(pending.payload.targetTournamentId)}>Chọn giải đích của yêu cầu</Button>}
   <Button type="button" variant="outline" disabled={control.busy||control.journal.failed||!activeTournamentId} onClick={()=>void control.resume()}>{control.busy?'Đang xác minh…':'Kiểm tra và tiếp tục yêu cầu đã lưu'}</Button>
   <p className="text-xs text-muted-foreground">Nếu chưa có kết quả, quét lại đúng mã vé rồi tiếp tục yêu cầu này.</p>
  </div>}
  <form className="space-y-2" aria-label="Kiểm tra mã vé" onSubmit={e=>{e.preventDefault();void lookup(true);}}>
   <label htmlFor={field+'-code'} className="block text-sm">Mã vé riêng</label><Input id={field+'-code'} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} disabled={control.busy} onChange={e=>{const value=e.target.value;control.retire();setCode(value);}}/>
   <Button type="submit" variant="outline" disabled={control.busy||readBusy||!code.trim()}>Kiểm tra vé</Button>
  </form>
  {readBusy&&<p role="status" className="text-sm">Đang kiểm tra vé và người nhận…</p>}
  {readIssue&&<p role="alert" className="text-sm text-amber-200">{readIssue}</p>}{control.issue&&<p role="alert" className="text-sm text-amber-200">{control.issue}</p>}
  {view?.effectiveReceipt&&currentRead.status==='error'&&<p role="alert" className="text-sm text-amber-200">Chưa cập nhật được chứng từ hiện tại. Kiểm tra lại kết nối và quyền.</p>}
  {shownView&&<>
   <dl className="grid gap-2 rounded-xl border border-white/10 p-3 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Giải đích</dt><dd className="break-words font-medium">{shownView.targetTournamentName}</dd></div><div><dt className="text-muted-foreground">Chủ vé</dt><dd>{shownView.winnerName||shownView.winnerPlayerId.slice(0,8)}</dd></div><div><dt className="text-muted-foreground">Giá trị vé đã chốt</dt><dd>{amount(shownView.targetEntryPriceVnd)}</dd></div><div><dt className="text-muted-foreground">Buy-in · phí đã chốt</dt><dd>{amount(shownView.targetBuyInVnd)} · {amount(shownView.targetFeeVnd)}</dd></div></dl>
   {targetMismatch&&<div className="space-y-2"><p className="text-sm text-amber-200">Chọn đúng giải đích của vé trước khi đổi.</p><Button type="button" variant="outline" disabled={control.busy} onClick={()=>onSelectTournament(shownView.targetTournamentId)}>Chọn giải đích của vé</Button></div>}
   {shownView.status!=='issued'&&<p role="status" className="text-sm">{shownView.status==='redeemed'?'Vé đã được đổi.':shownView.status==='reversed'?'Lượt đổi vé đã được đảo.':'Vé đã được hủy.'}</p>}
   {shownView.status==='issued'&&!pending&&<>
    <form className="space-y-2" aria-label="Chọn người nhận vé" onSubmit={e=>{e.preventDefault();void lookup(false);}}><label htmlFor={field+'-name'} className="block text-sm">Tìm người nhận</label><div className="flex flex-wrap gap-2"><Input id={field+'-name'} value={query} disabled={locked} onChange={e=>editQuery(e.target.value)} className="min-w-0 flex-1"/><Button type="submit" variant="outline" disabled={locked}>Tìm người nhận</Button></div></form>
    {choices&&<fieldset className="space-y-2"><legend className="text-sm font-medium">Xác nhận người nhận và lượt chơi</legend>{choices.choices.length===0&&<p className="text-sm text-muted-foreground">Chưa tìm thấy người nhận phù hợp.</p>}{choices.choices.map(c=><label key={c.playerId} className="flex min-h-11 items-start gap-3 rounded-xl border border-white/15 p-3"><input type="radio" name={field+'-recipient'} className="mt-1" checked={selected===c.playerId} disabled={locked||c.entryMode==='unavailable'} onChange={()=>setSelected(c.playerId)}/><span className="min-w-0 break-words text-sm">{c.displayName||c.playerId.slice(0,8)}{c.playerId===shownView.winnerPlayerId?' · Chủ vé':''}<span className="mt-1 block text-xs text-muted-foreground">{c.entryMode==='fresh'?'Entry đầu tiên tại giải đích':c.entryMode==='reentry'?'Mua lại từ entry '+c.latestEntryNumber:'Đang có lượt chơi; chưa thể dùng vé để tạo entry mới'}</span></span></label>)}</fieldset>}
    <Button type="button" disabled={locked||targetMismatch||!chosen||chosen.entryMode==='unavailable'} onClick={()=>void control.begin()}>Xác nhận đổi vé và nhận ghế</Button>
   </>}
   {shownView.effectiveReceipt&&<TicketReceiptView clubId={clubId} receipt={shownView.effectiveReceipt} targetName={shownView.targetTournamentName}/>}
  </>}
  {control.outcome&&(control.outcome.proof.kind==='confirmed'?<TicketReceiptView clubId={clubId} receipt={control.outcome.proof.effectiveReceipt} targetName={control.outcome.intent.expected.targetName}/>:<p role="status" className="rounded-xl border border-amber-300/30 p-3 text-sm">Yêu cầu chưa được áp dụng. Kiểm tra trạng thái vé và giải đích rồi xác nhận lại theo dữ liệu mới.</p>)}
  <SatelliteCorrectionPanel onAccessDenied={onAccessDenied} backend={backend} actorId={actorId} clubId={clubId} activeTournamentId={activeTournamentId} subject={correctionSubject} onSelectTournament={onSelectTournament} onSettled={onSettled}/>
 </section>;
}
function TicketReceiptView({receipt,targetName,clubId}:{receipt:TicketReceipt;targetName:string;clubId:string}){
 return <section aria-label="Chứng từ đổi vé" className="space-y-2 rounded-xl border border-emerald-300/30 p-3 text-sm"><p role="status" className="font-semibold">{receipt.status==='redeemed'?'Đã xác minh đổi vé và entry tại giải đích.':'Lượt đổi vé đã được đảo; chứng từ gốc được giữ trong lịch sử.'}</p><p className="break-words">{targetName}</p><div className="space-y-1">
   <p className="break-all">Chứng từ gốc khi đổi vé · <strong>{receipt.receiptCode}</strong></p>
   <p className="text-xs">Mã này không xác nhận ghế hiện tại.</p>
  </div><p className="break-all">Entry: {receipt.entryId}</p><p>Buy-in {amount(receipt.buyInVnd)} · Phí {amount(receipt.feeVnd)}</p>
  {receipt.status==='redeemed'&&<DestinationReceipt key={receipt.registrationId} receipt={receipt} targetName={targetName} clubId={clubId}/>}
 </section>;
}

function DestinationReceipt({receipt,targetName,clubId}:{receipt:TicketReceipt;targetName:string;clubId:string}){
 const [open,setOpen]=useState(false);
 return <>
  <Button type="button" variant="outline" className="min-h-11" onClick={()=>setOpen(true)}>Xem phiếu tại giải đích</Button>
  {open&&<SeatReceiptDialog open onOpenChange={setOpen} receipt={{
   registrationId:receipt.registrationId,
   cashierScope:{clubId,tournamentId:receipt.targetTournamentId},
   tournamentName:targetName,playerName:'',tableNumber:null,seatNumber:null,
   // The original code may have been retired. The dialog resolves the current seat by registration.
   receiptCode:receipt.receiptCode,qrValue:'',
  }}/>}
 </>;
}
