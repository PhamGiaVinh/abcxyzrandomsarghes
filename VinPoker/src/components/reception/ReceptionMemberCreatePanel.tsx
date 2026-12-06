import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {cardIssuanceBackend,type CardIssuanceReceipt} from '@/lib/memberCardIssuance';
import {loadBackCfg,loadDesignCfg,type BackCfg,type DesignCfg} from '@/lib/memberCardPresentation';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import MemberCardPreview,{type CardData} from '@/components/cashier/MemberCardPreview';
import MemberCardBackPreview from '@/components/cashier/MemberCardBackPreview';
import CustomCardImage from '@/components/cashier/CustomMemberCardImage';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {isReceptionMemberProfile as profile,isReceptionUuid as uuid,type ReceptionMemberProfile as Profile} from './receptionProfileContract';

type Props={clubId:string;onCreated:(profile:Profile)=>void;onUnavailable:()=>void};
type Intent={actor:string;club:string;backend:string;args:{p_club_id:string;p_request_id:string;p_member_card_id:string;p_full_name:string;p_phone:string|null;p_cccd:string|null;p_reason:string}};
type Reference={actor:string;club:string;backend:string;requestId:string};
type Receipt={id:string;actor_id:string;request_id:string;club_id:string;member_id:string;state:'created_print_requested';profile:Profile;card_issuance:CardIssuanceReceipt;created_at:string};
type PrintData={front:CardData;back:BackCfg;design:DesignCfg};
export default function ReceptionMemberCreatePanel(props:Props){
 const {user,session,loading}=useAuth(),{t}=useTranslation();let backend='';
 try{backend=cardIssuanceBackend(import.meta.env.VITE_SUPABASE_URL);}catch{/* Invalid backend cannot receive a journal. */}
 if(loading||!user?.id||!session?.access_token)return null;
 if(!backend)return <p role="status" className="text-sm text-muted-foreground">{t('receptionCreate.unavailable')}</p>;
 return <Panel key={JSON.stringify([props.clubId,user.id,sessionReadEpoch(session),backend])} {...props} actor={user.id} token={session.access_token} backend={backend}/>;
}
function Panel({clubId,onCreated,onUnavailable,actor,token,backend}:Props&{actor:string;token:string;backend:string}){
 const {t}=useTranslation(),tr=(k:string)=>t('receptionCreate.'+k);
 const [open,setOpen]=useState(false),[card,setCard]=useState(''),[name,setName]=useState(''),[phone,setPhone]=useState(''),[cccd,setCccd]=useState(''),[reason,setReason]=useState('');
 const [pending,setPending]=useState<Intent|null>(null),[confirmed,setConfirmed]=useState<Receipt|null>(null),[busy,setBusy]=useState(false),[storageBad,setStorageBad]=useState(false),[error,setError]=useState<string|null>(null),[printData,setPrintData]=useState<PrintData|null>(null);
 const [reference,setReference]=useState<Reference|null>(null);
 const mounted=useRef(true),working=useRef(false),printRoot=useRef<HTMLDivElement>(null);
 const previewRoot=useRef<HTMLDivElement>(null),[previewScale,setPreviewScale]=useState(1);
 useEffect(()=>{
  const node=previewRoot.current;if(!node)return;
  const measure=()=>{const width=node.getBoundingClientRect().width;if(width>0)setPreviewScale(Math.min(1,width/(85.6*96/25.4)));};measure();
  if(typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();
 },[printData,open]);
 const key=JSON.stringify(['vinpoker-reception-create-v1',backend,actor,clubId]);
 const referenceKey=JSON.stringify(['vinpoker-reception-created-reference-v1',backend,actor,clubId]);
 const readReference=():Reference|null=>{
  const raw=localStorage.getItem(referenceKey);if(raw===null)return null;
  const r=JSON.parse(raw) as Reference;
  if(!r||Object.keys(r).length!==4||r.actor!==actor||r.club!==clubId||r.backend!==backend||!uuid(r.requestId))throw Error('invalid creation reference');
  return r;
 };
 const remember=(r:Receipt)=>{
  const ref={actor,club:clubId,backend,requestId:r.request_id},raw=JSON.stringify(ref);
  localStorage.setItem(referenceKey,raw);if(localStorage.getItem(referenceKey)!==raw)throw Error('reference storage verification');setReference(ref);
 };
 const parse=(raw:string):Intent=>{
  const i=JSON.parse(raw) as Intent,a=i?.args;
  if(i?.actor!==actor||i.club!==clubId||i.backend!==backend||a?.p_club_id!==clubId||!uuid(a.p_request_id)
   ||typeof a.p_member_card_id!=='string'||!a.p_member_card_id.trim()||a.p_member_card_id.length>128
   ||typeof a.p_full_name!=='string'||!a.p_full_name.trim()||a.p_full_name.length>200||typeof a.p_reason!=='string'||!a.p_reason.trim()||a.p_reason.length>2000
   ||!['p_phone','p_cccd'].every(k=>a[k as keyof typeof a]===null||typeof a[k as keyof typeof a]==='string'&&(a[k as keyof typeof a] as string).length<=32))throw Error('invalid creation journal');
  return i;
 };
 const readStored=()=>{const raw=localStorage.getItem(key);return raw?parse(raw):null;};
 const sync=()=>{try{setPending(readStored());setReference(readReference());}catch{setStorageBad(true);setError('storage');}};
 const clear=(intent:Intent)=>{const raw=localStorage.getItem(key);if(raw&&JSON.stringify(parse(raw))===JSON.stringify(intent))localStorage.removeItem(key);setPending(readStored());};
 useEffect(()=>{
  mounted.current=true;sync();const change=(e:StorageEvent)=>{if(e.storageArea===localStorage&&(e.key===key||e.key===referenceKey||e.key===null))sync();};window.addEventListener('storage',change);window.addEventListener('focus',sync);
  return()=>{mounted.current=false;window.removeEventListener('storage',change);window.removeEventListener('focus',sync);};
 },[key,referenceKey]);
 const call=async(fn:string,args:Record<string,unknown>)=>{
  const abort=new AbortController(),timer=window.setTimeout(()=>abort.abort(),15000);
  try{const r=await supabase.rpc(fn as never,args as never).setHeader('Authorization','Bearer '+token).abortSignal(abort.signal);if(r.error)throw r.error;return r.data as unknown;}finally{window.clearTimeout(timer);}
 };
 const deny=(cause:unknown)=>{if(['42501','PT403','PGRST301'].includes((cause as {code?:string})?.code??'')){setConfirmed(null);setPrintData(null);onUnavailable();}};
 const current=async(r:Receipt)=>{const p=await call('get_reception_member_profile_v1',{p_club_id:clubId,p_member_id:r.member_id});if(!profile(p,clubId,r.member_id))throw Error('invalid current profile');return p;};
 const publish=(p:Profile)=>{setCard(p.member_card_id);setName(p.full_name??'');setPhone(p.phone??'');setCccd(p.cccd??'');onCreated(p);};
 const validate=(v:unknown,intent:Intent):Receipt=>{
  const r=v as Receipt,a=intent.args,c=r?.card_issuance,m=c?.member;
  if(!r||!uuid(r.id)||!uuid(r.member_id)||r.club_id!==clubId||r.actor_id!==actor||r.request_id!==a.p_request_id||r.state!=='created_print_requested'
   ||!profile(r.profile,clubId,r.member_id)||r.profile.full_name!==a.p_full_name.trim()||r.profile.member_card_id!==a.p_member_card_id.trim()||r.profile.player_user_id!==null
   ||r.profile.phone!==(a.p_phone?.trim()||null)||r.profile.cccd!==(a.p_cccd?.replace(/\s/g,'')||null)||!Number.isFinite(Date.parse(r.created_at))
   ||!c||!uuid(c.id)||c.club_id!==clubId||c.actor_id!==actor||c.request_id!==a.p_request_id||c.state!=='print_requested'||typeof c.reissue_code!=='string'||!c.reissue_code||!Number.isFinite(Date.parse(c.created_at))
   ||c.reason!==a.p_reason.trim()||!m||m.club_id!==clubId||m.id!==r.member_id||m.member_card_id!==r.profile.member_card_id||m.full_name!==r.profile.full_name||m.player_user_id!==null)throw Error('creation receipt mismatch');
  return r;
 };
 const accept=async(r:Receipt)=>{
  setConfirmed(r);setPrintData(null);setReason(r.card_issuance.reason??'');
  try{const p=await current(r);if(mounted.current)publish(p);}catch(cause){if(mounted.current){setError('readError');deny(cause);}}
 };
 const restore=async()=>{
  if(working.current||pending||storageBad)return;working.current=true;setBusy(true);setError(null);
  try{
   if(!navigator.locks?.request){setStorageBad(true);setError('storage');return;}
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!mounted.current)return;if(!lock){sync();setError('locked');return;}
    const pendingIntent=readStored();if(pendingIntent){setPending(pendingIntent);return;}
    const ref=readReference();if(!ref)return;
    const result=await call('get_reception_member_creation_v1',{p_club_id:clubId,p_request_id:ref.requestId});if(!mounted.current)return;
    if(result===null){setError('readError');return;}
    const r=result as Receipt;
    if(!r||r.request_id!==ref.requestId||r.actor_id!==actor||r.club_id!==clubId||!uuid(r.member_id)||!profile(r.profile,clubId,r.member_id))throw Error('reference receipt mismatch');
    const intent:Intent={actor,club:clubId,backend,args:{p_club_id:clubId,p_request_id:ref.requestId,p_member_card_id:r.profile.member_card_id,p_full_name:r.profile.full_name??'',p_phone:r.profile.phone,p_cccd:r.profile.cccd,p_reason:r.card_issuance?.reason??''}};
    await accept(validate(result,intent));
   });
  }catch(cause){if(mounted.current){setError('readError');deny(cause);}}
  finally{working.current=false;if(mounted.current)setBusy(false);}
 };
 const execute=async(intent:Intent,readOnly=false)=>{
  if(working.current||storageBad)return;working.current=true;setBusy(true);setError(null);
  try{
   if(!navigator.locks?.request){setStorageBad(true);setError('storage');return;}
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!mounted.current)return;if(!lock){sync();setError('locked');return;}
    const old=readStored();if(old&&JSON.stringify(old)!==JSON.stringify(intent)){setPending(old);setError('unknown');return;}
    const raw=JSON.stringify(intent);localStorage.setItem(key,raw);if(localStorage.getItem(key)!==raw)throw Error('storage verification');setPending(intent);
    try{
     const result=await call(readOnly?'get_reception_member_creation_v1':'create_reception_member_v1',readOnly?{p_club_id:clubId,p_request_id:intent.args.p_request_id}:intent.args);
     if(!mounted.current)return;if(result===null){setError('unknown');return;}
     const r=validate(result,intent);remember(r);clear(intent);await accept(r);
    }catch(cause){if(mounted.current){const code=(cause as {code?:string})?.code;if(!readOnly&&['PT409','23505','22023'].includes(code??'')){clear(intent);setError(code==='22023'?'invalid':'duplicate');}else{setError('unknown');deny(cause);}}}
   });
  }catch{if(mounted.current){setStorageBad(true);setError('storage');}}
  finally{working.current=false;if(mounted.current)setBusy(false);}
 };
 const save=()=>{if(working.current||pending||confirmed||storageBad||!card.trim()||!name.trim()||!reason.trim())return;void execute({actor,club:clubId,backend,args:{p_club_id:clubId,p_request_id:crypto.randomUUID(),p_member_card_id:card.trim(),p_full_name:name.trim(),p_phone:phone.trim()||null,p_cccd:cccd.replace(/\s/g,'')||null,p_reason:reason.trim()}});};
 const print=async()=>{
  if(!confirmed||pending||working.current)return;working.current=true;setBusy(true);setError(null);
  const matches=(p:Profile)=>p.member_card_id===confirmed.card_issuance.member.member_card_id&&p.full_name===confirmed.card_issuance.member.full_name&&p.player_user_id===confirmed.card_issuance.member.player_user_id;
  try{
   const p=await current(confirmed);if(!mounted.current)return;publish(p);if(!matches(p)){setError('changed');setPrintData(null);return;}
   const {data,error}=await observeTrackerContextRead(supabase.from('clubs').select('id,name,cover_url,address').eq('id',clubId).maybeSingle());
   if(!mounted.current)return;if(error||!data||data.id!==clubId||typeof data.name!=='string'||!data.name||!['cover_url','address'].every(k=>data[k as keyof typeof data]===null||typeof data[k as keyof typeof data]==='string'))throw Error('club presentation unavailable');
   const back=loadBackCfg(clubId,data.address),design=loadDesignCfg(clubId);
   if(!back||typeof back.rules!=='string'||typeof back.hotline!=='string'||typeof back.address!=='string'||!design||!['frontUrl','backUrl'].every(k=>design[k as keyof DesignCfg]==null||typeof design[k as keyof DesignCfg]==='string'))throw Error('invalid card presentation');
   setPrintData({front:{clubName:data.name,clubLogoUrl:data.cover_url,fullName:p.full_name!,memberCardId:p.member_card_id,reissueCode:confirmed.card_issuance.reissue_code,issuedAt:new Date(confirmed.card_issuance.created_at)},back,design});
   await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));if(!mounted.current)return;
   await observeTrackerContextRead(Promise.all(Array.from(printRoot.current?.querySelectorAll('img')??[]).map(img=>img.decode())));
   const latest=await current(confirmed);if(!mounted.current)return;publish(latest);if(!matches(latest)){setError('changed');setPrintData(null);return;}window.print();
  }catch(cause){if(mounted.current){setError('printError');setPrintData(null);deny(cause);}}
  finally{working.current=false;if(mounted.current)setBusy(false);}
 };
 const disabled=busy||!!pending||!!confirmed||storageBad;
 const front=printData&&(printData.design.frontUrl?<CustomCardImage url={printData.design.frontUrl} label={tr('front')}/>:<MemberCardPreview data={printData.front}/>);
 const back=printData&&(printData.design.backUrl?<CustomCardImage url={printData.design.backUrl} label={tr('back')}/>:<MemberCardBackPreview data={{clubName:printData.front.clubName,clubLogoUrl:printData.front.clubLogoUrl,rules:printData.back.rules.split('\n'),hotline:printData.back.hotline,address:printData.back.address}}/>);
 return <section className="min-w-0 rounded-xl border border-border bg-card p-4 space-y-3">
  <div className="no-print space-y-3"><Button type="button" variant="outline" disabled={busy} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{tr('title')}</Button>
  {open&&<div className="space-y-3">
   <p className="text-sm text-muted-foreground">{tr('scope')}</p>{error&&<p role="alert" className="text-sm text-destructive">{tr(error)}</p>}
   {reference&&!pending&&!confirmed&&<Button type="button" variant="outline" disabled={busy||storageBad} onClick={()=>void restore()}>{tr('restore')}</Button>}
   {pending&&<div className="rounded-lg border border-border p-3 space-y-2"><p>{tr('pending')}</p><div className="flex flex-wrap gap-2"><Button type="button" disabled={busy||storageBad} onClick={()=>void execute(pending,true)}>{tr('recover')}</Button><Button type="button" variant="outline" disabled={busy||storageBad} onClick={()=>void execute(pending)}>{tr('retry')}</Button></div></div>}
   <form className="space-y-3" onSubmit={e=>{e.preventDefault();save();}}>
    <label className="block text-sm">{tr('card')}<Input autoComplete="off" value={card} onChange={e=>setCard(e.target.value)} maxLength={128} required disabled={disabled}/></label>
    <label className="block text-sm">{tr('name')}<Input autoComplete="off" value={name} onChange={e=>setName(e.target.value)} maxLength={200} required disabled={disabled}/></label>
    <label className="block text-sm">{tr('phone')}<Input autoComplete="off" inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} maxLength={20} disabled={disabled}/></label>
    <label className="block text-sm">{tr('cccd')}<Input autoComplete="off" inputMode="numeric" value={cccd} onChange={e=>setCccd(e.target.value)} maxLength={32} disabled={disabled}/></label>
    <label className="block text-sm">{tr('reason')}<Textarea autoComplete="off" value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} required disabled={disabled}/></label>
    <Button type="submit" disabled={disabled||!card.trim()||!name.trim()||!reason.trim()}>{tr('save')}</Button>
   </form>
   {confirmed&&<div className="space-y-2"><p role="status" className="text-sm">{tr('confirmed')}</p><div className="flex flex-wrap gap-2"><Button type="button" disabled={busy||!!pending} onClick={()=>void print()}>{tr('print')}</Button><Button type="button" variant="outline" disabled={busy||!!pending} onClick={()=>{setConfirmed(null);setPrintData(null);setCard('');setName('');setPhone('');setCccd('');setReason('');setError(null);}}>{tr('another')}</Button></div></div>}
   {printData&&<div ref={previewRoot} data-card-preview className="min-w-0 max-w-full overflow-x-auto"><div className="space-y-3" style={{zoom:previewScale}}>{front}{back}</div></div>}
  </div>}</div>
  {printData&&<div ref={printRoot} style={{margin:0}} className="card-print-only fixed inset-0 z-[9999] hidden bg-white"><div className="card-print-page">{front}</div><div className="card-print-page">{back}</div></div>}
 </section>;
}
