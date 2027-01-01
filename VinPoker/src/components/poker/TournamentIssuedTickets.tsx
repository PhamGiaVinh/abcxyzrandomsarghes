import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {readIssuedTickets,type IssuedTickets} from '@/lib/onlinePoker/tournamentTicket';

export function TournamentIssuedTickets({actorId,clubId,tournamentId,resultId,resultRevision}:{actorId:string;clubId:string;tournamentId:string;resultId:string;resultRevision:string}){
 const client=useSupabaseClient(),[data,setData]=useState<IssuedTickets|null>(null),[busy,setBusy]=useState(false),[issue,setIssue]=useState('');
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null);
 const cancel=useCallback(()=>{generation.current++;flight.current?.abort();flight.current=null;},[]);
 const hide=useCallback(()=>{cancel();setData(null);setIssue('');setBusy(false);},[cancel]);
 useEffect(()=>{alive.current=true;const retire=()=>hide();document.addEventListener('visibilitychange',retire);window.addEventListener('offline',retire);return()=>{alive.current=false;cancel();document.removeEventListener('visibilitychange',retire);window.removeEventListener('offline',retire);};},[cancel,hide]);
 const reveal=async(copyTicketId?:string)=>{
  if(flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setData(null);setIssue('');const timer=setTimeout(()=>controller.abort(),12000);
  try{const v=await readIssuedTickets(client,tournamentId,actorId,clubId,controller.signal);if(!alive.current||generation.current!==epoch||controller.signal.aborted)return;if(v.resultId!==resultId||v.resultRevision!==resultRevision)throw Error('ISSUED_RESULT_CHANGED');
   if(copyTicketId){const ticket=v.tickets.find(t=>t.ticketId===copyTicketId);if(!ticket?.code||ticket.status!=='issued'||!navigator.clipboard)throw Error('ISSUED_TICKET_COPY_UNAVAILABLE');await navigator.clipboard.writeText(ticket.code);if(!alive.current||generation.current!==epoch||controller.signal.aborted)return;setIssue('Đã sao chép mã vé riêng.');}setData(v);}
  catch{if(alive.current&&generation.current===epoch)setIssue(copyTicketId?'Chưa sao chép được mã vé hoặc quyền bàn giao đã thay đổi. Hãy kiểm tra lại.':'Chưa xác minh được mã vé hoặc quyền bàn giao. Hãy kiểm tra lại.');}
  finally{clearTimeout(timer);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 };
 return <section aria-label="Bàn giao vé đã cấp" className="space-y-3 border-t border-border pt-3"><h3 className="font-semibold">Bàn giao vé đã cấp</h3><p className="text-sm text-muted-foreground">Mã vé riêng được dùng tại quầy của đúng CLB và giải đích.</p>
  <Button type="button" variant="outline" disabled={busy} onClick={()=>data?hide():void reveal()}>{busy?'Đang xác minh…':data?'Ẩn mã vé':'Xem mã bàn giao'}</Button>
  {issue&&<p role="alert" className="text-sm">{issue}</p>}
  {data&&<ul className="space-y-3">{data.tickets.map(t=><li key={t.ticketId} className="min-w-0 space-y-2 rounded-xl border p-3 text-sm"><p className="break-words">Hạng {t.position} · {t.winnerName||t.winnerPlayerId.slice(0,8)}</p><p className="break-words text-muted-foreground">{t.targetTournamentName}</p>{t.status==='issued'&&t.code?<><label className="block">Mã vé số {t.serial}<input className="mt-1 min-h-11 w-full rounded-lg border bg-background px-3 text-foreground" type="password" value={t.code} readOnly autoComplete="off"/></label><Button type="button" variant="outline" onClick={()=>void reveal(t.ticketId)}>Sao chép mã vé số {t.serial}</Button></>:<p>{t.status==='redeemed'?'Vé đã được đổi.':'Vé không còn hiệu lực để đổi.'}</p>}</li>)}</ul>}
 </section>;
}
