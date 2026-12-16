import {useCallback,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useRunnerControl} from '@/lib/onlinePoker/useRunnerControl';
import {useTournamentGame} from '@/lib/onlinePoker/useTournamentGame';
import type {RunnerPage} from '@/lib/onlinePoker/runnerControl';
import {supabase} from '@/integrations/supabase/client';
import {readTournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import type {TournamentPlayContext} from '@/lib/onlinePoker/tournamentReads';
import {wirePublicToView} from '@/lib/onlinePoker/client';
import {buildTournamentRingView} from '@/lib/onlinePoker/tableView';
import {isTableLive} from '@/lib/onlinePoker/tableDisplay';
import {SeatRing} from './SeatRing';
import {HeroHud} from './HeroHud';
import {ShowdownResult} from './ShowdownResult';
import {TournamentGameControls} from './TournamentGameControls';
import {TournamentBlindControls} from './TournamentBlindControls';

const clockLabels:Record<string,string>={unavailable:'Chưa xác minh được đồng hồ',paused:'Đồng hồ tạm dừng',not_running:'Đồng hồ chưa chạy',break:'Đang nghỉ giữa giờ',expired:'Đã hết thời gian level',running:'Đồng hồ đang chạy'};
export function TournamentPokerTable({tableId,actorId,scope,initialContext,runnerPage}:{tableId:string;actorId:string;scope:string;initialContext:TournamentPlayContext;runnerPage:RunnerPage}){
 const load=useCallback((signal:AbortSignal)=>readTournamentFrame(supabase,tableId,actorId,signal),[tableId,actorId]);
 const read=useTournamentRead(scope,load,2000),[connected,setConnected]=useState(false);
 const {refresh}=read;
 useEffect(()=>{
  let active=true;
  const channel=supabase.channel('controlled-table:'+crypto.randomUUID())
   .on('postgres_changes',{event:'*',schema:'public',table:'online_poker_hands',filter:`table_id=eq.${tableId}`},refresh)
   .on('postgres_changes',{event:'*',schema:'public',table:'online_poker_seats',filter:`table_id=eq.${tableId}`},refresh)
   .subscribe(status=>{if(!active)return;setConnected(status==='SUBSCRIBED');if(status==='SUBSCRIBED')refresh();});
  return()=>{active=false;void supabase.removeChannel(channel);};
 },[tableId,refresh]);
 const frame=read.status==='ready'?read.data:null,context=frame?.context??null;
 const runner=useRunnerControl(supabase,context,runnerPage,actorId,tableId,refresh);
 const game=useTournamentGame(supabase,frame,import.meta.env.VITE_SUPABASE_URL,runnerPage.id,refresh,{actorId,tableId,denied:read.status==='error'});
 const [takeoverReason,setTakeoverReason]=useState('');
 const otherController=!!context?.tournament.lease?.current&&(context.tournament.lease.actorId!==actorId||context.tournament.lease.sessionId!==runnerPage.id);
 const seats=context?.table.status==='closed'?[]:frame?.seats??[];
 const live=!!context&&isTableLive(context.table.status,seats.filter(s=>s.user_id).length);
 const privateCards=live&&frame?.cards?.outcome==='ok'?{mySeat:frame.cards.seat,myHoleCards:[frame.cards.cards[0],frame.cards.cards[1]]}:undefined;
 const hand=live&&frame?.hand?wirePublicToView(frame.hand.wire,privateCards):null;
 const mySeat=live&&context?.tournament.entry?.status==='seated'&&seats.some(s=>s.user_id===actorId&&s.seat_no===context.tournament.entry.seat)?context.tournament.entry.seat:null;
 const ring=context?buildTournamentRingView({id:tableId,maxSeats:context.table.maxSeats},hand,seats.map(s=>({seatNo:s.seat_no,userId:s.user_id,stack:s.stack,status:s.status,displayName:s.displayName??undefined})),mySeat):null;
 const bb=frame?.hand&&live?frame.hand.wire.config.bb:context?.table.bb;
 return <main aria-label="Bàn giải trực tuyến" className="operations-typography mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col gap-3 bg-background p-3 text-foreground sm:p-5" data-server-hand={frame?.hand?.handId??''} data-server-version={frame?.hand?.stateVersion??''} data-live-seats={frame?.seats.length??''}>
  <header className="flex flex-wrap items-center justify-between gap-2"><div><h1 className="text-xl font-semibold">Bàn {context?.table.tableNumber??initialContext.table.tableNumber}</h1><p className="text-sm text-muted-foreground">Bàn thi đấu trong giải</p></div><Button asChild variant="outline"><Link to="/poker">Về sảnh</Link></Button></header>
  {read.status!=='ready'&&<section className="rounded-xl border p-4">{read.status==='error'?<p role="alert">Chưa xác minh được trạng thái bàn hoặc quyền truy cập. Dữ liệu bàn đã được ẩn.</p>:<p role="status">Đang xác minh trạng thái bàn…</p>}<Button type="button" variant="outline" className="mt-3" onClick={read.refresh}>Kiểm tra lại trạng thái bàn</Button></section>}
  {context&&ring&&<>
   <section className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="Trạng thái giải"><p>{clockLabels[context.clock.status]}</p><p className="text-muted-foreground">{connected?'Đã kết nối cập nhật trực tiếp':'Đang kiểm tra cập nhật trực tiếp'}</p>{context.tournament.operator&&<a className="min-h-11 content-center underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" href={`/ops/floor/tournaments/${context.tournament.tournamentId}/clock?club=${context.table.clubId}`}>Đồng hồ & blinds</a>}</section>
   {context.tournament.phase==='awaiting_td'&&<p role="status" className="rounded-xl border p-3 text-sm">Chờ TD chốt kết quả. Bàn không mở ván mới.</p>}
   {context.tournament.phase==='prepared'&&<p role="status" className="rounded-xl border p-3 text-sm">Giải chưa kích hoạt. Vui lòng chờ Floor hoàn tất thiết lập.</p>}
   {context.tournament.operator&&['running','paused'].includes(context.tournament.phase)&&<section aria-label="Điều khiển bàn" className="rounded-xl border p-3">
    <h2 className="font-semibold">Quyền điều khiển bàn</h2>
    <p role="status" className="mt-1 text-sm text-muted-foreground">{runner.owned?'Bạn đang điều khiển bàn tại đây.':otherController?'Bàn đang được điều khiển ở phiên khác.':'Cần xác nhận quyền điều khiển trước khi vận hành bàn.'}</p>
    {runner.owned&&context.tournament.lease?.expiresAt&&<p className="mt-1 text-xs text-muted-foreground">Quyền hiện tại được xác nhận đến {new Date(context.tournament.lease.expiresAt).toLocaleTimeString('vi-VN')}.</p>}
    {!runner.owned&&<div className="mt-3 space-y-2">
     {otherController&&<><Label htmlFor="runner-takeover-reason">Lý do tiếp quản</Label><Input id="runner-takeover-reason" maxLength={500} value={runner.pendingClaim?.takeoverReason??takeoverReason} disabled={runner.busy||!!runner.pendingClaim} onChange={e=>setTakeoverReason(e.target.value)}/></>}
     <Button type="button" disabled={runner.busy} onClick={()=>void runner.claim(takeoverReason)}>{runner.busy?'Đang xác minh…':runner.pendingClaim?'Kiểm tra yêu cầu lấy quyền':otherController?'Tiếp quản bàn':'Lấy quyền điều khiển'}</Button>
    </div>}
    {runner.issue&&<p role="alert" className="mt-2 text-sm text-destructive">{runner.issue}</p>}
    {runner.confirmation&&<p role="status" className="mt-2 text-sm text-muted-foreground">{runner.confirmation}</p>}
   </section>}
   {!context.tournament.operator&&context.tournament.entry?.status==='busted'&&<p role="status" className="text-sm text-muted-foreground">Lượt chơi của bạn đã kết thúc. Bạn đang xem bàn.</p>}
   <div className="relative min-h-[520px] flex-1 overflow-hidden sm:min-h-[560px]"><SeatRing hand={ring} bb={bb} heroAsHud fill/><HeroHud hand={ring} bb={bb}/></div>
   {!live&&!['prepared','awaiting_td'].includes(context.tournament.phase)&&<p role="status" className="text-center text-sm text-muted-foreground">{context.tournament.phase==='complete'?'Giải đã kết thúc.':context.table.status==='closed'?'Bàn đã đóng':'Bàn chưa có người chơi'}</p>}
   {hand?.status==='complete'&&hand.result&&<section aria-label="Kết quả ván gần nhất"><ShowdownResult result={hand.result} handNo={hand.handNo} seats={ring.handId===hand.handId?ring.seats:hand.seats} mySeat={hand.mySeat} bb={bb} nextHandLabel={context.tournament.phase==='complete'?'Giải đã kết thúc.':context.tournament.phase==='awaiting_td'?'Chờ TD chốt kết quả.':context.tournament.phase==='paused'||context.clock.status==='paused'?'Giải đang tạm dừng.':'Đang chờ ván tiếp theo.'}/></section>}
  </>}
  <TournamentBlindControls frame={frame} actorId={actorId} tableId={tableId} scope={scope} denied={read.status==='error'} refresh={refresh}/>
  <TournamentGameControls frame={frame} hand={hand} scope={scope} runnerOwned={runner.owned} refresh={refresh} game={game}/>
 </main>;
}
