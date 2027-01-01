import {useCallback,useRef} from 'react';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import type {TournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
import type {PublicHandView} from '@/lib/onlinePoker/types';
import {readTournamentLegal,tournamentLegalScope} from '@/lib/onlinePoker/tournamentGame';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import type {useTournamentGame} from '@/lib/onlinePoker/useTournamentGame';
import {ActionBar} from './ActionBar';

export function TournamentGameControls({frame,hand,scope,runnerOwned,refresh,game}:{frame:TournamentFrame|null;hand:PublicHandView|null;scope:string;runnerOwned:boolean;refresh:()=>void;game:ReturnType<typeof useTournamentGame>}){
 const current=useRef(frame);current.current=frame;
 const load=useCallback((signal:AbortSignal)=>current.current?readTournamentLegal(supabase,current.current,signal):Promise.resolve(null),[]);
 const shownScope=tournamentLegalScope(frame),legal=useTournamentRead(scope+':legal:'+shownScope,load,2000);
 if(!frame)return null;
 const pending=game.journal.intent,blocked=game.busy||game.journal.failed||!!pending,t=frame.context.tournament;
 const activeHand=frame.handCurrent&&frame.hand&&['dealing','betting'].includes(frame.hand.wire.status);
 return <section aria-label="Thao tác ván chơi" className="space-y-3">
  {game.journal.failed&&<p role="alert" className="rounded-xl border p-3 text-sm text-destructive">Chưa đọc được yêu cầu đã lưu. Tạm dừng thao tác để giữ nguyên kết quả.</p>}
  {pending&&<div className="rounded-xl border p-3">
   <p role="status" className="text-sm">{pending.kind==='start'?'Đang giữ yêu cầu mở ván chưa xác minh.':'Đang giữ hành động chưa xác minh.'}</p>
   <Button type="button" className="mt-2" variant="outline" disabled={game.busy||game.journal.failed} onClick={()=>void game.resume()}>{game.busy?'Đang xác minh…':'Tiếp tục yêu cầu cũ'}</Button>
  </div>}
  {t.operator&&['running','paused'].includes(t.phase)&&<div className="rounded-xl border p-3">
   <Button type="button" disabled={blocked||!runnerOwned||!!activeHand||frame.seats.length<2} onClick={()=>void game.start()}>Mở ván</Button>
   {frame.seats.length<2&&<p className="mt-2 text-sm text-muted-foreground">Chờ Floor sắp xếp đủ người chơi tại bàn.</p>}
   {!runnerOwned&&<p className="mt-2 text-sm text-muted-foreground">Lấy quyền điều khiển bàn trước khi mở ván mới.</p>}
  </div>}
  {game.issue&&<p role="alert" className="text-sm text-destructive">{game.issue}</p>}
  {game.notice&&<p role="status" className="text-sm">{game.notice}</p>}
  {shownScope!=='none'&&hand&&<div className="sticky bottom-0 z-20 space-y-2 pb-3" aria-label="Lựa chọn hành động">
   {legal.status==='error'&&<div className="rounded-xl border bg-background p-3"><p role="alert" className="text-sm">Chưa xác minh được lựa chọn theo trạng thái mới nhất.</p><Button type="button" variant="outline" className="mt-2" onClick={()=>{legal.refresh();refresh();}}>Tải lại lựa chọn</Button></div>}
   <ActionBar hand={hand} legal={legal.status==='ready'?legal.data??undefined:undefined} bb={frame.hand.wire.config.bb} busy={blocked||legal.status!=='ready'} onAction={value=>void game.action(value,shownScope)}/>
  </div>}
 </section>;
}
