import {useEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {cardIssuanceBackend,cardIssuanceKey,readCardIssuance,persistCardIssuance,settleCardIssuance,resolveCardIssuance,type CardIssuanceIntent,type CardIssuanceReceipt,type CardIssuanceCancellation} from '@/lib/memberCardIssuance';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
type Props={clubId:string|null;member:{id:string;club_id:string;full_name:string|null;member_card_id:string;player_user_id:string|null}|null;draft:{fullName:string;memberCardId:string;reason:string};onReceipt:(receipt:CardIssuanceReceipt,print:boolean)=>void;onBusy:(busy:boolean)=>void;createLabel?:string;canCreate?:boolean;resumeSettled?:boolean;showHistory?:boolean};
type Request=PromiseLike<{data:unknown;error:unknown}>&{setHeader:(name:string,value:string)=>Request};
const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Request;
type HistoryRow=CardIssuanceReceipt|CardIssuanceCancellation;
export default function CardIssuanceActions({clubId,member,draft,onReceipt,onBusy,createLabel,canCreate=true,resumeSettled=false,showHistory=true}:Props){
 const {t}=useTranslation(),{user,session,loading}=useAuth(),epoch=sessionReadEpoch(session);
 let backend='',key='';try{backend=cardIssuanceBackend(import.meta.env.VITE_SUPABASE_URL);if(user?.id&&clubId)key=cardIssuanceKey(user.id,clubId,backend);}catch{/* Invalid context fails closed. */}
 const scope=useMemo(()=>({alive:true}),[key,epoch,loading]),active=useRef(scope);active.current=scope;
 const current=()=>scope.alive&&active.current===scope&&!loading&&!!key&&!!session?.access_token;
 const [pending,setPending]=useState<CardIssuanceIntent|null>(null),[busy,setBusy]=useState(false),[blocked,setBlocked]=useState(false),[unknown,setUnknown]=useState(false),[confirmed,setConfirmed]=useState<CardIssuanceReceipt|null>(null),[history,setHistory]=useState<HistoryRow[]|null>(null),[historyError,setHistoryError]=useState(false);
 const [settled,setSettled]=useState<CardIssuanceIntent|null>(null);
 const flight=useRef(false),historySequence=useRef(0);
 const send=(name:string,args:Record<string,unknown>)=>{if(!current())throw Error('CARD_SCOPE_CHANGED');return rpc(name,args).setHeader('Authorization',`Bearer ${session!.access_token}`);};
 const refresh=()=>{if(!current())return;try{const row=readCardIssuance(localStorage,user!.id,clubId!,backend);setPending(row?.state==='pending'?row.intent:null);setSettled(row?.state==='settled'?row.intent:null);setBlocked(!navigator.locks?.request);}catch{setBlocked(true);}};
 const loadHistory=async()=>{
  if(!current()||!showHistory)return;const sequence=++historySequence.current;setHistory(null);setHistoryError(false);
  try{const r=await waitForManualPlayerResponse(send('list_member_card_issuances_v1',{p_club_id:clubId}));if(!current()||sequence!==historySequence.current)return;
   if(r.error||!Array.isArray(r.data)||!r.data.every(v=>v&&typeof v==='object'&&typeof v.id==='string'&&v.club_id===clubId&&typeof v.created_at==='string'&&Number.isFinite(Date.parse(v.created_at))&&(v.state==='cancelled'&&typeof v.member_id==='string'||v.state==='print_requested'&&v.member&&typeof v.member.member_card_id==='string'&&typeof v.reissue_code==='string')))throw Error('CARD_HISTORY_UNAVAILABLE');
   setHistory(r.data as HistoryRow[]);
  }catch{if(current()&&sequence===historySequence.current)setHistoryError(true);}
 };
 useEffect(()=>{
  scope.alive=true;flight.current=false;setBusy(false);setPending(null);setSettled(null);setConfirmed(null);setBlocked(false);setUnknown(false);refresh();void loadHistory();
  const changed=(event:StorageEvent)=>{if(event.key===null||event.key===key)refresh();};window.addEventListener('storage',changed);
  return()=>{scope.alive=false;window.removeEventListener('storage',changed);};
  // Scope includes actor, backend, club and credential incarnation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[scope]);
 useEffect(()=>{onBusy(busy);return()=>onBusy(false);},[busy,onBusy]);
 const execute=async(mode:'new'|'read'|'retry'|'cancel'|'print'|'resume')=>{
  if(!current()||flight.current||(mode==='new'&&!canCreate))return;flight.current=true;setBusy(true);setUnknown(false);
  try{if(!navigator.locks?.request)throw Error('CARD_LOCK_UNAVAILABLE');
   await navigator.locks.request(key,async()=>{
    if(!current())return;const row=readCardIssuance(localStorage,user!.id,clubId!,backend);let intent:CardIssuanceIntent;
    if(mode==='new'){
     if(row?.state==='pending'){setPending(row.intent);throw Error('CARD_INTENT_UNRESOLVED');}
     if(!member||member.club_id!==clubId)throw Error('CARD_MEMBER_INVALID');
     intent={actorId:user!.id,clubId:clubId!,backend,requestId:crypto.randomUUID(),memberId:member.id,expectedName:member.full_name,expectedCard:member.member_card_id,fullName:draft.fullName.trim(),memberCardId:draft.memberCardId.trim(),reason:draft.reason.trim()||null};persistCardIssuance(localStorage,intent);
    }else if(mode==='resume'){
     if(!resumeSettled||!row||row.state!=='settled'||member?.id!==row.intent.memberId)throw Error('CARD_JOURNAL_CHANGED');intent=row.intent;
    }else if(mode==='print'){
     if(!row||row.state!=='settled'||row.intent.requestId!==confirmed?.request_id)throw Error('CARD_JOURNAL_CHANGED');intent=row.intent;
    }else{if(row?.state!=='pending')return;intent=row.intent;}
    if(mode!=='print'&&mode!=='resume')setPending(intent);const result=await resolveCardIssuance(send,intent,mode==='new'||mode==='retry'?'send':mode==='print'||mode==='resume'?'read':mode);if(!current())return;
    if(result.status==='confirmed'||result.status==='cancelled'){
     settleCardIssuance(localStorage,intent);setPending(null);setUnknown(false);
     if(result.status==='confirmed'){setSettled(intent);setConfirmed(result.receipt);onReceipt(result.receipt,mode==='new'||mode==='print');}else{setSettled(null);setConfirmed(null);}
     void loadHistory();
    }else setUnknown(true);
   });
  }catch(error){if(current()){setUnknown(true);refresh();if(error instanceof Error&&/^CARD_JOURNAL_(WRITE_FAILED|SETTLE_FAILED|INVALID)$/.test(error.message))setBlocked(true);}}
  finally{if(current()){flight.current=false;setBusy(false);}}
 };
 return <Card className="p-4 space-y-3 no-print">
  <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy||blocked||!!pending||!member||loading||!key||!canCreate} onClick={()=>void execute('new')}>{createLabel??t('memberCardIssuance.create')}</Button>{confirmed&&confirmed.member.id===member?.id&&!pending&&<Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('print')}>{t('memberCardIssuance.printConfirmed')}</Button>}</div>
  {resumeSettled&&settled&&!pending&&!confirmed&&settled.memberId===member?.id&&<Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('resume')}>{t('memberCardIssuance.openSaved')}</Button>}
  {blocked&&<p role="alert" className="text-sm text-destructive">{t('memberCardIssuance.storageUnavailable')}</p>}
  {(pending||unknown)&&<div role="status" className="space-y-2 text-sm"><p>{t('memberCardIssuance.unverified')}</p>{pending&&<><p className="break-words">{pending.fullName} · {pending.memberCardId}</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('read')}>{t('memberCardIssuance.read')}</Button><Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('retry')}>{t('memberCardIssuance.retry')}</Button><Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('cancel')}>{t('memberCardIssuance.cancel')}</Button></div></>}</div>}
  <p className="text-xs text-muted-foreground">{t('memberCardIssuance.paperNote')}</p>
  {showHistory&&<><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t('memberCardIssuance.history')}</h3><Button type="button" variant="ghost" disabled={busy} onClick={()=>void loadHistory()}>{t('memberCardIssuance.refresh')}</Button></div>
  {historyError?<p role="alert" className="text-sm text-destructive">{t('memberCardIssuance.historyUnavailable')}</p>:history===null?<p className="text-sm text-muted-foreground">{t('memberCardIssuance.loading')}</p>:history.length===0?<p className="text-sm text-muted-foreground">{t('memberCardIssuance.empty')}</p>:history.map(row=><div key={row.id} className="border-t border-border/40 pt-2 text-xs space-y-1"><p className="break-words">{row.state==='print_requested'?row.member.member_card_id:t('memberCardIssuance.cancelled')}</p><p className="text-muted-foreground break-all">{row.state==='print_requested'?row.reissue_code:row.request_id}</p><p>{new Date(row.created_at).toLocaleString()}</p></div>)}
  </>}
 </Card>;
}
