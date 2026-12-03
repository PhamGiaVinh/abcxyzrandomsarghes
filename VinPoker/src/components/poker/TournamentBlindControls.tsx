import {useCallback,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {supabase} from '@/integrations/supabase/client';
import type {TournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
import {blindPlacementScope,readBlindPlacement} from '@/lib/onlinePoker/tournamentBlind';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import {useTournamentBlind} from '@/lib/onlinePoker/useTournamentBlind';

export function TournamentBlindControls({frame,actorId,tableId,scope,denied,refresh}:{frame:TournamentFrame|null;actorId:string;tableId:string;scope:string;denied:boolean;refresh:()=>void}){
 const current=useRef(frame);current.current=frame;
 const operator=frame?.context.tournament.operator===true;
 const load=useCallback((signal:AbortSignal)=>current.current?.context.tournament.operator?readBlindPlacement(supabase,tableId,actorId,signal):Promise.resolve(null),[actorId,tableId]);
 const read=useTournamentRead(scope+':blind:'+operator,load,2000),view=operator&&read.status==='ready'?read.data:null;
 const{refresh:refreshBlind}=read;
 const refreshAll=useCallback(()=>{refreshBlind();refresh();},[refreshBlind,refresh]);
 const control=useTournamentBlind(supabase,view,import.meta.env.VITE_SUPABASE_URL,{actorId,tableId,denied:denied||read.status==='error'||(frame!==null&&!operator)},refreshAll);
 const shownScope=blindPlacementScope(view),[form,setForm]=useState({scope:'none',button:null as number|null,reason:''}),selection=form.scope===shownScope?form:{scope:shownScope,button:null,reason:''};
 // Keep the request lifecycle mounted through frame loading, while exposing no
 // blind context or persisted decision to a hidden/denied private-frame branch.
 if(!frame||!operator)return null;
 const pending=control.journal.intent,blocked=control.busy||control.journal.failed||!!pending;
 if(!pending&&!control.journal.failed&&!control.issue&&!control.notice&&read.status==='ready'&&view?.status!=='placement_required'&&!view?.confirmedPlacement)return null;
 return <section aria-label="Xác nhận vị trí blinds" aria-busy={control.busy} className="space-y-3 rounded-xl border p-3">
  <h2 className="font-semibold">Vị trí nút & blinds</h2>
  {read.status==='error'&&<div><p role="alert" className="text-sm">Chưa xác minh được vị trí blinds hoặc quyền truy cập.</p><Button type="button" variant="outline" className="mt-2" onClick={refreshAll}>Kiểm tra lại vị trí blinds</Button></div>}
  {read.status==='loading'&&<p role="status" className="text-sm text-muted-foreground">Đang xác minh vị trí blinds…</p>}
  {control.journal.failed&&<p role="alert" className="text-sm text-destructive">Chưa đọc được xác nhận đã lưu. Tạm dừng để giữ nguyên kết quả.</p>}
  {pending&&<div className="space-y-2"><p role="status" className="text-sm">Đang giữ xác nhận cho ván #{pending.payload.expectedHandNo}. Yêu cầu này được kiểm tra riêng với yêu cầu mở ván.</p><Button type="button" variant="outline" disabled={control.busy||control.journal.failed||read.status==='error'} onClick={()=>void control.resume()}>{control.busy?'Đang xác minh…':'Kiểm tra xác nhận blinds cũ'}</Button></div>}
  {view?.status==='placement_required'&&<div className="space-y-3">
   <p className="text-sm">Ván #{view.expectedHandNo} cần Floor xác nhận vị trí nút trước khi mở.</p>
   <div className="space-y-2"><Label htmlFor="blind-button-choice">Vị trí nút</Label><select id="blind-button-choice" required aria-describedby="blind-choice-help" className="flex min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" value={selection.button??''} disabled={blocked} onChange={e=>setForm({...selection,button:e.target.value?Number(e.target.value):null})}>
    <option value="">Chọn vị trí nút</option>
    {view.buttonChoices.map(c=><option key={c.buttonSeat} value={c.buttonSeat}>Nút ghế {c.buttonSeat}{c.deadButton?' (nút chết)':''} · {c.sbSeat===null?'Không thu SB':`SB ghế ${c.sbSeat}`} · BB ghế {c.bbSeat}</option>)}
   </select><p id="blind-choice-help" className="text-xs text-muted-foreground">Chọn vị trí nút và ghi lý do trước khi xác nhận.</p></div>
   <div className="space-y-2"><Label htmlFor="blind-confirmation-reason">Lý do xác nhận</Label><Textarea id="blind-confirmation-reason" required minLength={5} aria-describedby="blind-reason-help" value={selection.reason} maxLength={500} disabled={blocked} onChange={e=>setForm({...selection,reason:e.target.value})}/><p id="blind-reason-help" className="text-xs text-muted-foreground">Ghi ít nhất 5 ký tự để lưu cùng quyết định.</p></div>
   <Button type="button" disabled={blocked||selection.button===null||selection.reason.trim().length<5} onClick={()=>{if(selection.button!==null)void control.confirm(selection.button,selection.reason,shownScope);}}>{control.busy?'Đang xác minh…':'Xác nhận vị trí blinds'}</Button>
  </div>}
  {view?.confirmedPlacement&&<p role="status" className="text-sm">Đã chốt ván #{view.confirmedPlacement.handNo}: nút ghế {view.confirmedPlacement.buttonSeat}, {view.confirmedPlacement.sbSeat===null?'không thu SB':`SB ghế ${view.confirmedPlacement.sbSeat}`}, BB ghế {view.confirmedPlacement.bbSeat}.</p>}
  {control.issue&&<p role="alert" className="text-sm text-destructive">{control.issue}</p>}
  {control.notice&&<p role="status" className="text-sm">{control.notice}</p>}
 </section>;
}
