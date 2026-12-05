import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';

type Profile={club_id:string;member_id:string;full_name:string|null;phone:string|null;cccd:string|null;member_card_id:string;player_user_id:string|null;version:string};
type Receipt={id:string;club_id:string;member_id:string;actor_id:string;request_id:string;reason:string;before:Profile;after:Profile};
type Event=Receipt&{created_at:string};
type Cursor={id:string;created_at:string};
type Intent={actor:string;club:string;member:string;args:{p_club_id:string;p_member_id:string;p_request_id:string;p_expected_version:string;p_full_name:string;p_phone:string|null;p_cccd:string|null;p_reason:string}};
type Props={clubId:string;memberId:string;onCurrent:(profile:Profile)=>void;onUnavailable:()=>void};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
function profile(v:unknown,club:string,member:string):v is Profile{
 const p=v as Profile;return !!p&&p.club_id===club&&p.member_id===member&&version(p.version)&&typeof p.member_card_id==='string'
  &&['full_name','phone','cccd','player_user_id'].every(k=>p[k as keyof Profile]===null||typeof p[k as keyof Profile]==='string');
}
function receipt(v:unknown,club:string,member:string):v is Receipt{
 const r=v as Receipt;return !!r&&uuid(r.id)&&uuid(r.request_id)&&typeof r.actor_id==='string'&&r.club_id===club&&r.member_id===member
  &&typeof r.reason==='string'&&r.reason.length>0&&r.reason.length<=2000&&profile(r.before,club,member)&&profile(r.after,club,member)
  &&r.before.member_card_id===r.after.member_card_id&&r.before.player_user_id===r.after.player_user_id;
}
export default function ReceptionProfilePanel(props:Props){
 const {user,session,loading}=useAuth();
 if(loading||!user?.id||!session?.access_token)return null;
 return <Panel key={JSON.stringify([props.clubId,props.memberId,user.id,sessionReadEpoch(session)])} {...props} actor={user.id} token={session.access_token}/>;
}
function Panel({clubId,memberId,onCurrent,onUnavailable,actor,token}:Props&{actor:string;token:string}){
 const {t,i18n}=useTranslation(),tr=(key:string)=>t('receptionProfile.'+key);
 const [open,setOpen]=useState(false),[baseline,setBaseline]=useState<Profile|null>(null),[events,setEvents]=useState<Event[]|null>(null),[cursor,setCursor]=useState<Cursor|null>(null);
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[cccd,setCccd]=useState(''),[reason,setReason]=useState('');
 const [pending,setPending]=useState<Intent|null>(null),[busy,setBusy]=useState(false),[reading,setReading]=useState(false),[storageBad,setStorageBad]=useState(false),[error,setError]=useState<string|null>(null);
 const mounted=useRef(true),writing=useRef(false),readBusy=useRef(false),generation=useRef(0);
 const key=JSON.stringify(['vinpoker-reception-profile-v1',actor,clubId,memberId]);
 const parse=(raw:string):Intent=>{
  const i=JSON.parse(raw) as Intent,a=i?.args;
  if(i?.actor!==actor||i.club!==clubId||i.member!==memberId||a?.p_club_id!==clubId||a.p_member_id!==memberId||!uuid(a.p_request_id)||!version(a.p_expected_version)
   ||typeof a.p_full_name!=='string'||a.p_full_name.length>200||typeof a.p_reason!=='string'||a.p_reason.length>2000
   ||!['p_phone','p_cccd'].every(k=>a[k as keyof typeof a]===null||typeof a[k as keyof typeof a]==='string'&&(a[k as keyof typeof a] as string).length<=32))throw Error('invalid journal');
  return i;
 };
 const readStored=()=>{const raw=localStorage.getItem(key);return raw?parse(raw):null;};
 const syncStored=()=>{try{setPending(readStored());}catch{setStorageBad(true);setError('storage');}};
 const clearStored=(intent:Intent)=>{const raw=localStorage.getItem(key);if(raw&&JSON.stringify(parse(raw))===JSON.stringify(intent))localStorage.removeItem(key);setPending(readStored());};
 useEffect(()=>{
  mounted.current=true;syncStored();const changed=(event:StorageEvent)=>{if(event.storageArea===localStorage&&(event.key===key||event.key===null))syncStored();};
  window.addEventListener('storage',changed);window.addEventListener('focus',syncStored);
  return()=>{mounted.current=false;generation.current++;window.removeEventListener('storage',changed);window.removeEventListener('focus',syncStored);};
 },[key]);
 const call=async(fn:string,args:Record<string,unknown>)=>{
  const abort=new AbortController(),timer=window.setTimeout(()=>abort.abort(),15000);
  try{const response=await supabase.rpc(fn as never,args as never).setHeader('Authorization','Bearer '+token).abortSignal(abort.signal);if(response.error)throw response.error;return response.data as unknown;}
  finally{window.clearTimeout(timer);}
 };
 const deny=(cause:unknown)=>{if(['42501','PT403','PGRST301'].includes((cause as {code?:string})?.code??''))onUnavailable();};
 const page=async(before:Cursor|null,previous:Event[])=>{
  const data=await call('list_reception_profile_history_v1',{p_club_id:clubId,p_member_id:memberId,...(before?{p_before_created_at:before.created_at,p_before_id:before.id}:{})}) as {club_id:string;member_id:string;events:Event[];has_more:boolean;next_cursor:Cursor|null};
  if(!data||data.club_id!==clubId||data.member_id!==memberId||!Array.isArray(data.events)||data.events.length>30||typeof data.has_more!=='boolean'
   ||!data.events.every(e=>receipt(e,clubId,memberId)&&typeof e.created_at==='string'&&Number.isFinite(Date.parse(e.created_at))))throw Error('invalid history');
  const rows=[...previous,...data.events];if(new Set(rows.map(e=>e.id)).size!==rows.length)throw Error('duplicate history');
  const last=data.events.at(-1),next=data.next_cursor;
  if(data.has_more?(data.events.length!==30||!next||!last||next.id!==last.id||next.created_at!==last.created_at):next!==null)throw Error('invalid history cursor');
  return {rows,cursor:next};
 };
 const refresh=async(append=false):Promise<Profile|null>=>{
  if(readBusy.current||append&&(!cursor||!events))return null;
  readBusy.current=true;setReading(true);const seq=++generation.current;
  if(!append){setBaseline(null);setEvents(null);setCursor(null);}
  try{
   const current=append?baseline:await call('get_reception_member_profile_v1',{p_club_id:clubId,p_member_id:memberId});
   if(!profile(current,clubId,memberId))throw Error('invalid profile');
   const next=await page(append?cursor:null,append?events!:[]);
   if(!mounted.current||seq!==generation.current)return null;
   setBaseline(current);setEvents(next.rows);setCursor(next.cursor);
   if(!append){setName(current.full_name??'');setPhone(current.phone??'');setCccd(current.cccd??'');onCurrent(current);}
   return current;
  }catch(cause){if(mounted.current&&seq===generation.current){setBaseline(null);setEvents(null);setCursor(null);setError('readError');deny(cause);}return null;}
  finally{readBusy.current=false;if(mounted.current&&seq===generation.current)setReading(false);}
 };
 const execute=async(intent:Intent,readOnly=false)=>{
  if(writing.current||readBusy.current||storageBad)return;writing.current=true;setBusy(true);setError(null);
  try{
   if(!navigator.locks?.request){setStorageBad(true);setError('storage');return;}
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!mounted.current)return;
    if(!lock){syncStored();setError('locked');return;}
    const saved=readStored();if(saved&&JSON.stringify(saved)!==JSON.stringify(intent)){setPending(saved);setError('unknown');return;}
    const raw=JSON.stringify(intent);localStorage.setItem(key,raw);if(localStorage.getItem(key)!==raw)throw Error('storage verification');setPending(intent);
    try{
     const result=await call(readOnly?'get_reception_profile_request_v1':'update_reception_member_profile_v1',readOnly?{p_club_id:clubId,p_member_id:memberId,p_request_id:intent.args.p_request_id}:intent.args);
     if(!mounted.current)return;
     if(result===null){setError('unknown');return;}
     const a=intent.args;
     if(!receipt(result,clubId,memberId)||result.actor_id!==actor||result.request_id!==a.p_request_id||result.before.version!==a.p_expected_version
      ||result.after.full_name!==a.p_full_name.trim()||result.after.phone!==(a.p_phone?.trim()||null)||result.after.cccd!==(a.p_cccd?.replace(/\s/g,'')||null)||result.reason!==a.p_reason.trim())throw Error('receipt mismatch');
     clearStored(intent);setReason('');await refresh();
    }catch(cause){if(mounted.current){
     const code=(cause as {code?:string})?.code;
     if(['PT409','23505','22023'].includes(code??'')){clearStored(intent);await refresh();if(mounted.current)setError(code==='23505'?'phoneUsed':code==='22023'?'invalid':'conflict');}
     else{setError('unknown');deny(cause);}
    }}
   });
  }catch{if(mounted.current){setStorageBad(true);setError('storage');}}
  finally{writing.current=false;if(mounted.current)setBusy(false);}
 };
 const save=()=>{
  if(!baseline||busy||reading||pending||storageBad||!name.trim()||!reason.trim())return;
  void execute({actor,club:clubId,member:memberId,args:{p_club_id:clubId,p_member_id:memberId,p_request_id:crypto.randomUUID(),p_expected_version:baseline.version,p_full_name:name.trim(),p_phone:phone.trim()||null,p_cccd:cccd.replace(/\s/g,'')||null,p_reason:reason.trim()}});
 };
 const disabled=busy||reading||!!pending||storageBad;
 const fields=['full_name','phone','cccd'] as const;
 const labels={full_name:'name',phone:'phone',cccd:'cccd'};
 return <section className="mt-3 border-t border-border pt-3 space-y-3">
  <Button type="button" variant="outline" disabled={busy||reading} aria-expanded={open} onClick={()=>{setOpen(v=>!v);if(!open)void refresh();}}>{tr('title')}</Button>
  {open&&<div className="space-y-3">
   {error&&<p role="alert" className="text-sm text-destructive">{tr(error)}</p>}
   {pending&&<div className="rounded-lg border border-border p-3 space-y-2"><p className="text-sm">{tr('pending')}</p><div className="flex flex-wrap gap-2"><Button type="button" disabled={busy||reading||storageBad} onClick={()=>void execute(pending,true)}>{tr('recover')}</Button><Button type="button" variant="outline" disabled={busy||reading||storageBad} onClick={()=>void execute(pending)}>{tr('retry')}</Button></div></div>}
   <Button type="button" variant="ghost" disabled={busy||reading} onClick={()=>{setError(null);void refresh();}}>{tr('refresh')}</Button>
   {reading&&<p role="status">{tr('loading')}</p>}
   {baseline&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();save();}}>
    <label className="block text-sm">{tr('name')}<Input autoComplete="off" value={name} onChange={e=>setName(e.target.value)} maxLength={200} required disabled={disabled}/></label>
    <label className="block text-sm">{tr('phone')}<Input autoComplete="off" inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} maxLength={20} disabled={disabled}/></label>
    <label className="block text-sm">{tr('cccd')}<Input autoComplete="off" inputMode="numeric" value={cccd} onChange={e=>setCccd(e.target.value)} maxLength={32} disabled={disabled}/></label>
    <label className="block text-sm">{tr('reason')}<Textarea autoComplete="off" value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} required disabled={disabled}/></label>
    <Button type="submit" disabled={disabled||!name.trim()||!reason.trim()}>{tr('save')}</Button>
   </form>}
   {events&&<details><summary className="cursor-pointer text-sm font-medium">{tr('history')}</summary>
    {!events.length&&<p className="mt-2 text-sm text-muted-foreground">{tr('empty')}</p>}
    <ol className="mt-3 space-y-3">{events.map(e=><li key={e.id} className="rounded-lg border border-border p-3 space-y-2 text-sm">
     <p className="break-words font-medium">{e.reason}</p><p className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString(i18n.language)} · {e.actor_id===actor?tr('you'):tr('staff')+' …'+e.actor_id.slice(-8)}</p>
     <div className="grid grid-cols-2 gap-3">{(['before','after'] as const).map(side=><div key={side} className="min-w-0"><p className="font-medium">{tr(side)}</p><dl>{fields.map(field=><div key={field} className="mt-1 break-words"><dt className="text-xs text-muted-foreground">{tr(labels[field])}</dt><dd>{e[side][field]??tr('missing')}</dd></div>)}</dl></div>)}</div>
    </li>)}</ol>
    {cursor&&<Button type="button" className="mt-3" variant="outline" disabled={busy||reading} onClick={()=>void refresh(true)}>{tr('more')}</Button>}
   </details>}
  </div>}
 </section>;
}
