import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {supabase} from '@/integrations/supabase/client';
import {type CardIssuanceReceipt,type CardIssuanceCancellation} from '@/lib/memberCardIssuance';
import {Button} from '@/components/ui/button';
import ReceptionCardPrintPanel from './ReceptionCardPrintPanel';
import {isReceptionUuid as uuid,type ReceptionMemberProfile as Profile} from './receptionProfileContract';
type Row=CardIssuanceReceipt|CardIssuanceCancellation;
type Cursor={id:string;created_at:string};
type Page={club_id:string;member_id:string;events:Row[];has_more:boolean;next_cursor:Cursor|null};
type Props={clubId:string;memberId:string;readCurrent:()=>Promise<Profile>;onCurrent:(p:Profile)=>void;onError:(cause:unknown)=>void};
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function row(v:unknown,club:string,member:string):v is Row{
 const r=v as Row;if(!r||!uuid(r.id)||!uuid(r.request_id)||!uuid(r.actor_id)||r.club_id!==club||!date(r.created_at))return false;
 if(r.state==='cancelled')return r.member_id===member;
 if(r.state!=='print_requested')return false;
 return r.reissue_code==='R-'+r.id&&(r.reason===null||typeof r.reason==='string'&&r.reason.length<=2000)
  &&!!r.member&&r.member.id===member&&r.member.club_id===club&&typeof r.member.full_name==='string'&&r.member.full_name.trim().length>0&&r.member.full_name.length<=200
  &&typeof r.member.member_card_id==='string'&&r.member.member_card_id.trim().length>0&&r.member.member_card_id.length<=128&&(r.member.player_user_id===null||uuid(r.member.player_user_id));
}
function page(v:unknown,club:string,member:string):v is Page{
 const p=v as Page;if(!p||p.club_id!==club||p.member_id!==member||!Array.isArray(p.events)||p.events.length>30||!p.events.every(e=>row(e,club,member))||new Set(p.events.map(e=>e.id)).size!==p.events.length||typeof p.has_more!=='boolean')return false;
 if(!p.has_more)return p.next_cursor===null;
 const last=p.events.at(-1),c=p.next_cursor;return p.events.length===30&&!!last&&!!c&&c.id===last.id&&date(c.created_at)&&Date.parse(c.created_at)===Date.parse(last.created_at);
}
export default function ReceptionCardHistoryPanel(props:Props){
 const {user,session,loading}=useAuth();if(loading||!user?.id||!session?.access_token)return null;
 return <Panel key={JSON.stringify([props.clubId,props.memberId,user.id,sessionReadEpoch(session)])} {...props} token={session.access_token}/>;
}
function Panel({clubId,memberId,readCurrent,onCurrent,onError,token}:Props&{token:string}){
 const {t,i18n}=useTranslation(),tr=(k:string)=>t('receptionCardHistory.'+k);
 const [open,setOpen]=useState(false),[rows,setRows]=useState<Row[]|null>(null),[cursor,setCursor]=useState<Cursor|null>(null),[selected,setSelected]=useState<CardIssuanceReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const alive=useRef(true),working=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const load=async(append=false)=>{
  if(working.current||append&&!cursor)return;working.current=true;setBusy(true);setError(false);if(!append){setRows(null);setCursor(null);setSelected(null);}
  const abort=new AbortController(),timer=window.setTimeout(()=>abort.abort(),15000);
  try{
   const result=await supabase.rpc('list_reception_member_card_history_v1' as never,{p_club_id:clubId,p_member_id:memberId,...(append?{p_before_created_at:cursor!.created_at,p_before_id:cursor!.id}:{})} as never).setHeader('Authorization','Bearer '+token).abortSignal(abort.signal);
   if(!alive.current)return;if(result.error)throw result.error;const p=result.data as unknown;if(!page(p,clubId,memberId))throw Error('invalid card history page');
   if(append&&p.events.some(e=>rows?.some(old=>old.id===e.id)))throw Error('repeated history page');
   setRows(old=>append?[...(old??[]),...p.events]:p.events);setCursor(p.next_cursor);
  }catch(cause){if(alive.current){setError(true);onError(cause);}}
  finally{clearTimeout(timer);working.current=false;if(alive.current)setBusy(false);}
 };
 return <section className="space-y-3">
  <div className="no-print space-y-3"><Button type="button" variant="outline" disabled={busy} aria-expanded={open} onClick={()=>{setOpen(!open);if(!open)void load();else setSelected(null);}}>{tr('title')}</Button>
   {open&&<><div className="flex flex-wrap gap-2"><Button type="button" variant="ghost" disabled={busy} onClick={()=>void load()}>{t('memberCardIssuance.refresh')}</Button>{cursor&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void load(true)}>{tr('more')}</Button>}</div>
    {busy&&<p role="status" className="text-sm text-muted-foreground">{t('memberCardIssuance.loading')}</p>}{error&&<p role="alert" className="text-sm text-destructive">{t('memberCardIssuance.historyUnavailable')}</p>}{!error&&rows?.length===0&&<p className="text-sm text-muted-foreground">{tr('empty')}</p>}
    {rows?.map(r=><article key={r.id} className="space-y-1 border-t border-border pt-3 text-sm"><p className="text-muted-foreground">{new Date(r.created_at).toLocaleString(i18n.language)}</p>
     {r.state==='cancelled'?<><p>{t('memberCardIssuance.cancelled')}</p><p className="break-all text-xs">{r.request_id}</p></>:<><p className="break-words font-medium">{r.member.member_card_id} · {r.member.full_name}</p><p className="break-all text-xs">{r.reissue_code}</p>{r.reason&&<p className="break-words">{r.reason}</p>}<Button type="button" variant="outline" disabled={busy} onClick={()=>setSelected(r)}>{tr('select')}</Button></>}
    </article>)}
   </>}
  </div>
  {open&&selected&&<ReceptionCardPrintPanel key={selected.id} receipt={selected} readCurrent={readCurrent} onCurrent={onCurrent} onError={onError}/>}
 </section>;
}
