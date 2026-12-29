import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {supabase} from '@/integrations/supabase/client';
import {type CardIssuanceReceipt} from '@/lib/memberCardIssuance';
import CardIssuanceActions from '@/components/cashier/CardIssuanceActions';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import ReceptionCardHistoryPanel from './ReceptionCardHistoryPanel';
import ReceptionCardPrintPanel from './ReceptionCardPrintPanel';
import {isReceptionMemberProfile,type ReceptionMemberProfile as Profile} from './receptionProfileContract';
type Props={clubId:string;memberId:string;onCurrent:(profile:Profile)=>void;onUnavailable:()=>void};
export default function ReceptionMemberCardPanel(props:Props){
 const {user,session,loading}=useAuth();if(loading||!user?.id||!session?.access_token)return null;
 return <Panel key={JSON.stringify([props.clubId,props.memberId,user.id,sessionReadEpoch(session)])} {...props} actor={user.id} token={session.access_token}/>;
}
function Panel({clubId,memberId,onCurrent,onUnavailable,actor,token}:Props&{actor:string;token:string}){
 const {t}=useTranslation(),tr=(k:string)=>t('receptionCard.'+k);
 const [open,setOpen]=useState(false),[profile,setProfile]=useState<Profile|null>(null),[card,setCard]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(false),[receipt,setReceipt]=useState<CardIssuanceReceipt|null>(null);
 const alive=useRef(true),reading=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const deny=(cause:unknown)=>{if(['42501','PT403','PGRST301'].includes((cause as {code?:string})?.code??'')){setProfile(null);setReceipt(null);onUnavailable();}};
 const readCurrent=async()=>{
  const abort=new AbortController(),timer=window.setTimeout(()=>abort.abort(),15000);
  try{const r=await supabase.rpc('get_reception_member_profile_v1' as never,{p_club_id:clubId,p_member_id:memberId} as never).setHeader('Authorization','Bearer '+token).abortSignal(abort.signal);if(r.error)throw r.error;const p=r.data as unknown;if(!isReceptionMemberProfile(p,clubId,memberId))throw Error('invalid member profile');return p;}finally{clearTimeout(timer);}
 };
 const publish=(p:Profile)=>{setProfile(p);setCard(p.member_card_id);onCurrent(p);};
 const load=async()=>{
  if(reading.current)return;reading.current=true;setBusy(true);setError(false);
  try{const p=await readCurrent();if(alive.current){setProfile(p);setCard(p.member_card_id);}}
  catch(cause){if(alive.current){setError(true);deny(cause);}}
  finally{reading.current=false;if(alive.current)setBusy(false);}
 };
 const accept=async(r:CardIssuanceReceipt)=>{
  if(!alive.current)return;setError(false);setReceipt(null);
  if(r.club_id!==clubId||r.member?.id!==memberId||r.member.club_id!==clubId||r.actor_id!==actor||r.state!=='print_requested'){setError(true);return;}
  try{const p=await readCurrent();if(alive.current){publish(p);setReceipt(r);}}
  catch(cause){if(alive.current){setError(true);deny(cause);}}
 };
 const valid=profile&&!!profile.full_name?.trim()&&!!card.trim()&&!!reason.trim();
 return <section className="space-y-3">
  <div className="no-print space-y-3"><Button type="button" variant="outline" disabled={busy} aria-expanded={open} onClick={()=>{setOpen(!open);if(!open&&!profile)void load();}}>{tr('title')}</Button>
   {open&&<><p className="text-xs text-muted-foreground">{tr('historyScope')}</p>{error&&<p role="alert" className="text-sm text-destructive">{tr('unavailable')}</p>}
    {profile&&<><p className="text-sm font-medium break-words">{profile.full_name}</p><label className="block text-sm">{t('receptionCreate.card')}<Input autoComplete="off" value={card} maxLength={128} disabled={busy} onChange={e=>setCard(e.target.value)}/></label><label className="block text-sm">{tr('reason')}<Textarea autoComplete="off" value={reason} maxLength={2000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
     <CardIssuanceActions clubId={clubId} member={{id:memberId,club_id:clubId,full_name:profile.full_name,member_card_id:profile.member_card_id,player_user_id:profile.player_user_id}} canCreate={!!valid} resumeSettled showHistory={false} draft={{fullName:profile.full_name??'',memberCardId:card,reason}} createLabel={tr('save')} onReceipt={r=>void accept(r)} onBusy={setBusy}/>
    </>}
   </>}
  </div>
  {open&&profile&&<ReceptionCardHistoryPanel clubId={clubId} memberId={memberId} onSelect={setReceipt} selectedId={receipt?.id} onError={deny}/>}
  {open&&receipt&&<div className="space-y-2"><p className="no-print break-all text-xs text-muted-foreground">{tr('selected')}: {receipt.reissue_code}</p><ReceptionCardPrintPanel key={receipt.id} receipt={receipt} readCurrent={readCurrent} onCurrent={publish} onError={deny} onBusy={setBusy}/></div>}
 </section>;
}
