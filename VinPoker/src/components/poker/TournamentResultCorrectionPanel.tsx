import {useCallback,useId,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import type {ResultView} from '@/lib/onlinePoker/tournamentResult';
import {readCorrectionQueue} from '@/lib/onlinePoker/tournamentCorrection';
import {captureResultCorrection,captureResultCorrectionHold,readResultCorrections,type ResultCorrectionIntent,type ResultCorrectionView} from '@/lib/onlinePoker/tournamentResultCorrection';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import {useTournamentResultCorrection} from '@/lib/onlinePoker/useTournamentResultCorrection';

type Props={scope:string;backend:string;result:ResultView};
export function TournamentResultCorrectionPanel({scope,backend,result}:Props){
 const client=useSupabaseClient(),{actorId,clubId,tournamentId}=result;
 const load=useCallback((signal:AbortSignal)=>readResultCorrections(client,tournamentId,actorId,clubId,signal),[actorId,client,clubId,tournamentId]);
 const read=useTournamentRead('result-corrections:'+scope,load),view=read.status==='ready'?read.data:null;
 const latest=useRef(view);latest.current=view;
 const controls=useTournamentResultCorrection(client,actorId,backend,clubId,tournamentId,read.status==='error',read.refresh);
 const disabled=controls.busy||controls.journal.failed||!!controls.journal.intent||!view;
 const begin=(shown:ResultCorrectionView,make:()=>ResultCorrectionIntent)=>void controls.begin(()=>{if(!latest.current||JSON.stringify(latest.current)!==JSON.stringify(shown))throw Error('RESULT_CORRECTION_VIEW_CHANGED');return make();});
 return <section aria-label="Đề nghị sửa kết quả" className="space-y-3 rounded-xl border border-border p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">Đề nghị sửa kết quả</h3><Button type="button" variant="outline" disabled={controls.busy} onClick={read.refresh}>Kiểm tra đề nghị</Button></div>
  <p className="text-sm text-muted-foreground">Ghi đề nghị để TD, chủ CLB và Thu ngân đối chiếu. Kết quả đã khóa và chứng từ gốc được giữ nguyên; bước này chưa đảo tiền hoặc cấp lại vé.</p>
  {read.status==='loading'&&<p role="status" className="text-sm">Đang kiểm tra đề nghị và quyền thao tác…</p>}
  {read.status==='error'&&<p role="alert" className="text-sm">Chưa đọc được đề nghị hoặc quyền truy cập. Hãy kiểm tra lại.</p>}
  {controls.journal.failed&&<p role="alert" className="text-sm">Chưa đọc được yêu cầu đã lưu. Cần khôi phục yêu cầu trước khi thao tác tiếp.</p>}
  {controls.journal.intent&&<div className="space-y-2 rounded-lg border p-3"><p className="text-sm">Còn yêu cầu cần xác minh. Kiểm tra lại sẽ dùng đúng mã yêu cầu đã lưu.</p><Button type="button" variant="outline" disabled={controls.busy||controls.journal.failed||read.status!=='ready'} onClick={()=>void controls.resume()}>Kiểm tra yêu cầu sửa kết quả đã lưu</Button></div>}
  {controls.issue&&<p role="alert" className="text-sm">{controls.issue}</p>}{controls.notice&&<p role="status" className="text-sm">{controls.notice}</p>}
  {view?.canPropose&&result.result&&<Propose key={result.result.resultId+':'+result.result.revision} result={result} view={view} disabled={disabled} onSubmit={(ranks,reason)=>begin(view,()=>captureResultCorrection(view,result,backend,crypto.randomUUID(),ranks,reason))}/>}
  {view&&view.corrections.length===0&&<p className="text-sm text-muted-foreground">Chưa có đề nghị sửa kết quả.</p>}
  {view?.corrections.map(c=><article key={c.correctionId} className="space-y-2 rounded-lg border p-3 text-sm">
   <h4 className="font-medium">Đề nghị {c.correctionId.slice(0,8)} · bản kết quả {c.baseRevision}</h4>
   <p>{c.status==='held_after_received_seat'?'Đang giữ để đối chiếu: khách đã nhận ghế.':c.status==='ticket_review'?'Chờ đối chiếu các vé bị ảnh hưởng.':'Chờ TD đối chiếu thứ hạng.'}</p><p className="break-words">{c.reason}</p>
   {c.proposedRanks&&<ol className="space-y-1">{c.proposedRanks.map(r=><li key={r.entryId}>Hạng đề nghị {r.position}: {result.entries.find(e=>e.entryId===r.entryId)?.displayName||r.entryId.slice(0,8)}</li>)}</ol>}
   {c.affectedTickets.length===0&&<p>Không có vé trong danh sách cần đối chiếu.</p>}
   {c.affectedTickets.map(ticket=>{const link=c.financialRequests.find(f=>f.ticketId===ticket.ticketId);return <div key={ticket.ticketId} className="space-y-2 rounded-lg border p-3">
    <p>Vé hạng {ticket.position} · {ticket.ticketId.slice(0,8)}{ticket.receivedSeatConfirmed?' · Khách đã nhận ghế':''}</p>
    {link?<p role="status">Đã nối hồ sơ Thu ngân {link.financialRequestId.slice(0,8)} · {link.status==='reversed'?'Đã đảo vé; giữ chứng từ gốc':'Đang giữ để đối chiếu'}</p>:view.canLink?<LinkHold key={c.correctionId+ticket.ticketId} actorId={actorId} clubId={clubId} tournamentId={tournamentId} ticketId={ticket.ticketId} disabled={disabled} onSubmit={(existing,reason)=>begin(view,()=>captureResultCorrectionHold(view,backend,crypto.randomUUID(),c.correctionId,ticket.ticketId,existing,reason))}/>:<p>Chờ Thu ngân nối hồ sơ xử lý vé.</p>}
   </div>;})}
  </article>)}
 </section>;
}
function Propose({result,view,disabled,onSubmit}:{result:ResultView;view:ResultCorrectionView;disabled:boolean;onSubmit:(ranks:Array<{entryId:string;position:number}>,reason:string)=>void}){
 const field=useId(),[chosen,setChosen]=useState<Record<string,string>>({}),[reason,setReason]=useState('');
 const ranks=(result.result?.rankedEntries??[]).map(e=>({entryId:e.entryId,position:Number(chosen[e.entryId]??e.position)}));let valid=false;
 try{captureResultCorrection(view,result,'validation',view.actorId,ranks,reason);valid=true;}catch{/* Explicit changed full ranks and reason are required. */}
 return <form aria-label="TD đề nghị sửa thứ hạng" className="space-y-3" onSubmit={e=>{e.preventDefault();if(valid&&!disabled)onSubmit(ranks,reason);}}>
  <div className="grid gap-3 sm:grid-cols-2">{ranks.map((r,i)=><div key={r.entryId} className="space-y-1"><label htmlFor={field+'-'+i}>Hạng đề nghị · {result.entries.find(e=>e.entryId===r.entryId)?.displayName||r.entryId.slice(0,8)}</label><select id={field+'-'+i} className="min-h-11 w-full rounded-lg border bg-background px-3 text-foreground" value={String(r.position)} disabled={disabled} onChange={e=>setChosen(s=>({...s,[r.entryId]:e.target.value}))}>{ranks.map((_,j)=><option key={j} value={j+1}>Hạng {j+1}</option>)}</select></div>)}</div>
  <label htmlFor={field+'-reason'} className="block text-sm">Căn cứ đề nghị sửa kết quả</label><Textarea id={field+'-reason'} maxLength={500} value={reason} disabled={disabled} onChange={e=>setReason(e.target.value)}/>
  <Button type="submit" disabled={disabled||!valid}>Ghi đề nghị để đối chiếu</Button>
 </form>;
}
function LinkHold({actorId,clubId,tournamentId,ticketId,disabled,onSubmit}:{actorId:string;clubId:string;tournamentId:string;ticketId:string;disabled:boolean;onSubmit:(existing:string|null,reason:string)=>void}){
 const client=useSupabaseClient(),field=useId(),[offset,setOffset]=useState(0),[chosen,setChosen]=useState(''),[reason,setReason]=useState('');
 const load=useCallback((signal:AbortSignal)=>readCorrectionQueue(client,actorId,clubId,offset,signal),[actorId,client,clubId,offset]);
 const read=useTournamentRead('correction-link-queue:'+actorId+':'+clubId+':'+offset,load),queue=read.status==='ready'?read.data:null;
 const matches=queue?.items.filter(i=>i.ticketId===ticketId&&i.sourceTournamentId===tournamentId)??[];
 const valid=!!queue&&(chosen==='new'||matches.some(i=>i.correctionRequestId===chosen))&&reason.trim().length>=8&&reason.trim().length<=500;
 return <form aria-label={'Nối hồ sơ vé '+ticketId.slice(0,8)} className="space-y-2" onSubmit={e=>{e.preventDefault();if(valid&&!disabled)onSubmit(chosen==='new'?null:chosen,reason);}}>
  <label htmlFor={field+'-request'} className="block">Hồ sơ Thu ngân cho vé này</label>
  <select id={field+'-request'} className="min-h-11 w-full rounded-lg border bg-background px-3 text-foreground" disabled={disabled||!queue} value={chosen} onChange={e=>setChosen(e.target.value)}><option value="">Chọn hồ sơ cần nối</option>{matches.map(i=><option key={i.correctionRequestId} value={i.correctionRequestId}>{i.correctionRequestId.slice(0,8)} · {i.status==='reversed'?'Đã đảo vé':'Đang giữ'} · {i.reason}</option>)}<option value="new">Tạo yêu cầu giữ vé mới để đối chiếu</option></select>
  {read.status==='error'&&<p role="alert">Chưa đọc được danh sách hồ sơ.</p>}
  <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" disabled={disabled||offset===0} onClick={()=>{setChosen('');setOffset(n=>Math.max(0,n-25));}}>Hồ sơ trước</Button><span>Trang {offset/25+1}</span><Button type="button" variant="outline" disabled={disabled||!queue||BigInt(offset+queue.items.length)>=BigInt(queue.total)} onClick={()=>{setChosen('');setOffset(n=>n+25);}}>Hồ sơ sau</Button><Button type="button" variant="outline" disabled={disabled} onClick={read.refresh}>Đọc lại hồ sơ</Button></div>
  <label htmlFor={field+'-reason'} className="block">Lý do nối hồ sơ</label><Textarea id={field+'-reason'} maxLength={500} disabled={disabled} value={reason} onChange={e=>setReason(e.target.value)}/>
  <Button type="submit" disabled={disabled||!valid}>Nối hồ sơ để đối chiếu vé</Button>
 </form>;
}
