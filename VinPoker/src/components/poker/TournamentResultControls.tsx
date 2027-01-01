import {useCallback,useId,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {useSupabaseClient,useSupabaseBackendScope} from '@/integrations/supabase/SupabaseClientContext';
import {readResultView,resultIntentKey,validateResultRanks,type ResultView,type ResultSelection} from '@/lib/onlinePoker/tournamentResult';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import {useTournamentResult} from '@/lib/onlinePoker/useTournamentResult';
import {TournamentIssuedTickets} from './TournamentIssuedTickets';
import {TournamentResultCorrectionPanel} from './TournamentResultCorrectionPanel';

type Props={scope:string;actorId:string;clubId:string;tournamentId:string};
const operationLabel={lock:'khóa thứ hạng',close:'đóng tài chính',issue:'cấp vé'};
const number=(v:string)=>BigInt(v).toLocaleString('vi-VN');
export function TournamentResultControls(props:Props){
 const backend=useSupabaseBackendScope();
 try{if(!backend)throw Error('RESULT_BACKEND_MISSING');resultIntentKey(props.actorId,backend,props.clubId,props.tournamentId);}
 catch{return <p role="alert" className="p-3 text-sm">Chưa xác minh được kết nối của kết quả giải. Hãy tải lại trang.</p>;}
 return <ResultScope key={JSON.stringify([props.scope,backend,props.actorId,props.clubId,props.tournamentId])} {...props} backend={backend}/>;
}
function ResultScope({scope,actorId,clubId,tournamentId,backend}:Props&{backend:string}){
 const client=useSupabaseClient(),load=useCallback((signal:AbortSignal)=>readResultView(client,tournamentId,actorId,clubId,signal),[client,tournamentId,actorId,clubId]);
 const read=useTournamentRead('result:'+scope,load),v=read.status==='ready'?read.data:null;
 const control=useTournamentResult(client,v,backend,{actorId,clubId,tournamentId,denied:read.status==='error'},read.refresh);
 const blocked=control.busy||control.journal.failed||!!control.journal.intent||!v,shown=JSON.stringify(v);
 const name=(entryId:string)=>{const e=v?.entries.find(e=>e.entryId===entryId);return (e?.displayName||'Người chơi')+' · '+entryId.slice(0,8);};
 return <section aria-label="Kết quả giải và vé" className="mt-4 space-y-3 rounded-2xl border border-border p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Kết quả giải và vé</h2><Button type="button" variant="outline" disabled={control.busy} onClick={read.refresh}>Kiểm tra kết quả giải</Button></div>
  {read.status==='loading'&&<p role="status" className="text-sm">Đang xác minh kết quả và quyền thao tác…</p>}
  {read.status==='error'&&<p role="alert" className="text-sm">Chưa xác minh được kết quả trực tuyến hoặc quyền thao tác. Kiểm tra kết nối và quyền truy cập rồi thử lại.</p>}
  {control.journal.failed&&<p role="alert" className="text-sm">Chưa đọc được yêu cầu kết quả đã lưu. Tạm dừng thao tác để giữ nguyên yêu cầu.</p>}
  {control.journal.intent&&<div className="space-y-2 rounded-xl border p-3"><p role="status" className="text-sm">Còn yêu cầu {operationLabel[control.journal.intent.operation]} cần xác minh.</p><Button type="button" variant="outline" disabled={control.busy||control.journal.failed||read.status==='error'} onClick={()=>void control.resume()}>{control.busy?'Đang kiểm tra…':'Kiểm tra yêu cầu kết quả đã lưu'}</Button></div>}
  {control.issue&&<p role="alert" className="text-sm">{control.issue}</p>}
  {control.notice&&<p role="status" className="text-sm">{control.notice}</p>}
  {v&&!v.result&&v.phase!=='awaiting_td'&&<p className="text-sm text-muted-foreground">Giải đang thi đấu. Kết quả sẽ được xác nhận sau khi các bàn hoàn tất vòng chơi.</p>}
  {v?.case&&!v.result&&<p className="text-sm">{v.case.survivorCount} người còn lại · {v.case.candidates.length} ứng viên xét hand-for-hand · {v.case.ticketTotal} vé theo phương án đã khóa. TD đối chiếu biên bản và xác nhận đầy đủ thứ hạng.</p>}
  {v?.canLock&&<TdRanks key={JSON.stringify([v.case?.caseId,v.runtimeEpoch,v.entries.map(e=>e.entryId)])} view={v} disabled={blocked} onConfirm={selection=>void control.begin('lock',selection,shown)}/>}
  {v?.result&&<>
   <p role="status" className="text-sm">Thứ hạng đã khóa · {v.financiallyClosed?'Đã đóng tài chính':'Chờ Cashier đóng tài chính'} · {v.issued?'Đã cấp vé':'Chưa cấp vé'}.</p>
   <ol className="space-y-2">{v.result.rankedEntries.map(e=><li key={e.entryId} className="flex flex-wrap justify-between gap-2 rounded-xl border p-3 text-sm"><span>Hạng {e.position} · {name(e.entryId)}</span><span>{number(e.finalStack)} chip</span></li>)}</ol>
   <ul className="space-y-1 text-sm">{v.result.awards.map(a=><li key={a.position}>Hạng {a.position}: {a.ticketCount} vé{a.cashVnd!=='0'?' · '+number(a.cashVnd)+'đ tiền thưởng':''}</li>)}</ul>
   <p className="break-words text-sm text-muted-foreground">Xác nhận TD: {v.result.reason}</p>
  </>}
  {v?.canClose&&<CloseResult key={v.result?.resultId} disabled={blocked} onConfirm={reason=>void control.begin('close',{reason},shown)}/>}
  {v?.canIssue&&<div className="space-y-2"><p className="text-sm">Cấp vé theo đúng thứ hạng và phương án đã khóa.</p><Button type="button" disabled={blocked} onClick={()=>void control.begin('issue',{},shown)}>Cấp vé theo kết quả đã khóa</Button></div>}
  {v?.issued&&v.result&&v.case&&<TournamentIssuedTickets key={JSON.stringify([scope,v.result.resultId,v.result.revision])} actorId={actorId} clubId={clubId} tournamentId={tournamentId} resultId={v.result.resultId} resultRevision={v.result.revision}/>}
  {v?.result&&<TournamentResultCorrectionPanel key={JSON.stringify([scope,backend,actorId,clubId,tournamentId,v.result.resultId])} scope={scope} backend={backend} result={v}/>}
 </section>;
}
function TdRanks({view,disabled,onConfirm}:{view:ResultView;disabled:boolean;onConfirm:(s:ResultSelection)=>void}){
 const field=useId(),[chosen,setChosen]=useState<Record<string,string>>({}),[reason,setReason]=useState('');
 const ranks=view.entries.map(e=>({entryId:e.entryId,position:Number(chosen[e.entryId])}));let valid=false;
 try{validateResultRanks(view,ranks);valid=reason.trim().length>=5&&reason.trim().length<=500;}catch{ /* Keep the explicit selection incomplete. */ }
 return <form className="space-y-3" aria-label="TD xác nhận thứ hạng" onSubmit={e=>{e.preventDefault();if(valid&&!disabled)onConfirm({ranks,reason});}}>
  <div className="grid gap-3 sm:grid-cols-2">{view.entries.map((entry,i)=>{
   const survivor=view.case?.survivors.find(e=>e.entryId===entry.entryId),candidate=view.case?.candidates.find(e=>e.entryId===entry.entryId);
   return <div key={entry.entryId} className="min-w-0 space-y-2 rounded-xl border p-3"><p className="break-words font-medium">{entry.displayName||'Người chơi'} · {entry.entryId.slice(0,8)}</p><p className="text-xs text-muted-foreground">{survivor?'Còn lại · '+number(survivor.stack)+' chip':candidate?'Xét hand-for-hand · đầu ván '+number(candidate.startingStack)+' chip':'Đã dừng trước vòng này'}</p><label htmlFor={field+'-'+i} className="block text-sm">Thứ hạng của {entry.displayName||entry.entryId.slice(0,8)}</label><select id={field+'-'+i} className="min-h-11 w-full rounded-lg border bg-background px-3 text-foreground" value={chosen[entry.entryId]??''} disabled={disabled} onChange={e=>setChosen(s=>({...s,[entry.entryId]:e.target.value}))}><option value="">Chọn thứ hạng</option>{view.entries.map((_,j)=><option key={j} value={j+1}>Hạng {j+1}</option>)}</select></div>;
  })}</div>
  <label htmlFor={field+'-reason'} className="block text-sm">Căn cứ xác nhận của TD</label><Textarea id={field+'-reason'} maxLength={500} value={reason} disabled={disabled} onChange={e=>setReason(e.target.value)}/>
  <p className="text-sm text-muted-foreground">Chọn mỗi hạng đúng một lần. Người còn lại giữ các hạng đầu; suất vé còn thiếu chỉ dành cho ứng viên của vòng hand-for-hand.</p>
  <Button type="submit" disabled={disabled||!valid}>Xác nhận và khóa thứ hạng</Button>
 </form>;
}
function CloseResult({disabled,onConfirm}:{disabled:boolean;onConfirm:(reason:string)=>void}){
 const field=useId(),[reason,setReason]=useState('');
 return <form className="space-y-2" onSubmit={e=>{e.preventDefault();if(!disabled&&reason.trim().length>=5)onConfirm(reason);}}><label htmlFor={field} className="block text-sm">Lý do đóng tài chính</label><Input id={field} maxLength={500} value={reason} disabled={disabled} onChange={e=>setReason(e.target.value)}/><Button type="submit" disabled={disabled||reason.trim().length<5}>Đóng tài chính theo kết quả</Button></form>;
}
