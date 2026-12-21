import {useEffect,useRef,useState,type ChangeEvent,type MutableRefObject} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {supabase} from '@/integrations/supabase/client';
import {waitForManualPlayerResponse as wait} from '@/lib/floorManualPlayerIntent';
import {canonicalVoiceJson as json} from '@/lib/trackerVoice/canonicalRequest';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {preparePortrait} from '@/components/players/ClubPlayerPortrait';
import {portraitBackend,portraitBase64,portraitBlob} from './receptionPortraitIntent';
import {redactIdentityJournal,resolveRedactedIdentity,identityKey,identityPayload,readIdentityJournal,persistIdentityIntent,settleIdentityIntent,supersedeIdentityIntent,validateIdentityReceipt,validateIdentityPacket,type IdentityScope,type IdentityIntent,type IdentityPacket,type IdentityJournal,type IdentityReceipt} from './registrationIdentityIntent';

type Props={clubId:string;intentId:string;playerId:string;name:string;onUnavailable?:()=>void};
type Request=PromiseLike<{data:unknown;error:unknown}>&{setHeader:(name:string,value:string)=>Request};
function permissionDenied(cause:unknown):boolean{
 const c=cause as {code?:string;status?:number|string;statusCode?:number|string}|null;
 return ['42501','PT403','PGRST301'].includes(c?.code??'')||[c?.status,c?.statusCode].some(v=>[401,403].includes(Number(v)));
}
export default function ReceptionRegistrationIdentityPanel(props:Props){
 const {user,session,loading}=useAuth();
 if(loading||!user?.id||!session?.access_token)return null;
 return <Panel key={json([props.clubId,props.intentId,props.playerId,user.id,sessionReadEpoch(session),import.meta.env.VITE_SUPABASE_URL])} {...props} actor={user.id} token={session.access_token}/>;
}
function Panel(props:Props&{actor:string;token:string}){
 const [open,setOpen]=useState(false);
 return <section className="mt-3 rounded-xl border border-border p-3">
  <Button type="button" variant="ghost" className="min-h-11 w-full justify-start" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Hồ sơ nhận diện</Button>
  {open&&<Editor {...props}/>}
 </section>;
}
function Editor({clubId,intentId,playerId,name,actor,token,onUnavailable}:Props&{actor:string;token:string}){
 const [packet,setPacket]=useState<IdentityPacket|null>(null),[journal,setJournal]=useState<IdentityJournal|null>(null),[receipt,setReceipt]=useState<IdentityReceipt|null>(null);
 const [cccd,setCccd]=useState(''),[note,setNote]=useState(''),[reason,setReason]=useState(''),[jpeg,setJpeg]=useState<string|null>(null),[preview,setPreview]=useState<string|null>(null),[image,setImage]=useState<string|null>(null);
 const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[preparing,setPreparing]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState<string|null>(null),[message,setMessage]=useState<string|null>(null);
 const photoBusy=useRef(false);
 const alive=useRef(true),flight=useRef(false),sequence=useRef(0),photoSequence=useRef(0),imageUrl=useRef<string|null>(null),previewUrl=useRef<string|null>(null),callback=useRef(onUnavailable);callback.current=onUnavailable;
 let scope:IdentityScope|null=null,key='';try{scope={actor,club:clubId,intent:intentId,player:playerId,backend:portraitBackend(import.meta.env.VITE_SUPABASE_URL)};key=identityKey(scope);}catch{/* Invalid source disables reads and writes. */}
 const canLock=!!navigator.locks?.request,pending=journal?.state==='pending'?journal.intent:null;
 const release=(ref:MutableRefObject<string|null>)=>{if(ref.current){URL.revokeObjectURL(ref.current);ref.current=null;}};
 const clearPrivate=()=>{sequence.current++;photoSequence.current++;release(imageUrl);release(previewUrl);setPacket(null);setImage(null);setPreview(null);setJpeg(null);setCccd('');setNote('');setReason('');setReceipt(null);setReady(false);};
 const failure=(cause:unknown)=>{
  if(!alive.current)return;
  clearPrivate();setError('Chưa xác minh được hồ sơ nhận diện. Hãy tải lại; lần lưu chưa rõ kết quả vẫn được giữ.');
  if(permissionDenied(cause))callback.current?.();
 };
 const call=async(fn:string,args:Record<string,unknown>)=>{
  if(!alive.current||!scope||!key)throw Error('REGISTRATION_IDENTITY_SCOPE');
  const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Request;
  const r=await wait(rpc(fn,args).setHeader('Authorization','Bearer '+token));if(r.error)throw r.error;return r.data;
 };
 const args={p_club_id:clubId,p_buyin_intent_id:intentId};
 const current=async()=>{
  const seq=++sequence.current;setReady(false);release(imageUrl);setImage(null);
  const next=validateIdentityPacket(scope!,await call('get_reception_registration_identity_v1',args));
  if(!alive.current||seq!==sequence.current)return;
  setPacket(next);setCccd(next.profile.cccd??'');setNote(next.profile.note);
  if(next.profile.portrait_id){
   let bytes:string;
   try{
    const blob=await wait((async()=>{
     const downloaded=await fetch(scope!.backend+'/storage/v1/object/authenticated/reception-registration-identities/'+next.profile.portrait_id+'.jpg',{
      headers:{Authorization:'Bearer '+token,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},cache:'no-store',
     });
     if(!downloaded.ok)throw {status:downloaded.status};return downloaded.blob();
    })());
    if(!alive.current||seq!==sequence.current)return;bytes=await portraitBase64(blob);
   }catch(cause){
    if(!alive.current||seq!==sequence.current)return;
    // Storage intentionally hides missing and unauthorized objects behind 400.
    // Recheck this exact scope before deciding whether parent data may remain.
    validateIdentityPacket(scope!,await call('get_reception_registration_identity_v1',args));throw cause;
   }
   if(!alive.current||seq!==sequence.current)return;
   imageUrl.current=URL.createObjectURL(portraitBlob(bytes));setImage(imageUrl.current);
  }
  if(alive.current&&seq===sequence.current){setReady(true);return next;}
 };
 const recovered=async(i:IdentityIntent)=>{
  const raw=await call('get_reception_registration_identity_request_v1',{...args,p_request_id:i.id});
  if(raw===null){if(alive.current)setReceipt(null);return null;}
  const r=validateIdentityReceipt(i,raw);if(!r)throw Error('REGISTRATION_IDENTITY_RECEIPT');if(alive.current)setReceipt(r);return r;
 };
 const terminal=async(i:IdentityIntent,r:IdentityReceipt|null)=>{
  if(!alive.current||!r||r.state==='prepared')return false;
  settleIdentityIntent(localStorage,i,r);setJournal(readIdentityJournal(localStorage,scope!));setReceipt(r);setJpeg(null);setConsent(false);setReason('');release(previewUrl);setPreview(null);
  setMessage(r.state==='saved'?'Đã xác nhận hồ sơ được lưu.':'Đã xác nhận hủy ảnh đang chờ.');await current();return true;
 };
 const reconcile=async(i:IdentityIntent)=>{
  const latest=await current();if(!alive.current||!latest)return;
  const r=await recovered(i);if(!alive.current)return;
  if(r===null&&latest.profile.revision>i.revision){
   supersedeIdentityIntent(localStorage,i,latest,r);
   setJournal(readIdentityJournal(localStorage,scope!));setJpeg(null);setConsent(false);setReason('');release(previewUrl);setPreview(null);
   setMessage('Hồ sơ đã thay đổi. Hãy kiểm tra thông tin mới trước khi sửa lại.');return;
  }
  await terminal(i,r);
 };
 const saveRequest=async(i:IdentityIntent)=>{
  const payload=identityPayload(i),raw=await call('save_reception_registration_identity_v1',{...args,p_request_id:i.id,p_expected_revision:i.revision,p_cccd:payload.cccd,p_note:payload.note,p_reason:payload.reason,p_portrait:payload.portrait});
  const r=validateIdentityReceipt(i,raw);if(!r)throw Error('REGISTRATION_IDENTITY_RECEIPT');if(alive.current)setReceipt(r);return r;
 };
 const send=async(i:IdentityIntent)=>{
  let r:IdentityReceipt;
  try{r=await saveRequest(i);}
  catch(cause){
   const conflict=cause as {code?:string;message?:string}|null;
   if(conflict?.code!=='PT409'||conflict.message!=='registration_identity_revision_changed')throw cause;
   await reconcile(i);return;
  }
  if(!alive.current)return;
  if(await terminal(i,r))return;
  if(i.jpeg===null||!r.can_retry)throw Error('REGISTRATION_IDENTITY_CAPTURE_CHANGED');
  const uploaded=await wait(supabase.storage.from('reception-registration-identities').upload(i.id+'.jpg',portraitBlob(i.jpeg),{contentType:'image/jpeg',upsert:false,headers:{Authorization:'Bearer '+token}}));
  if(!alive.current)return;if(uploaded.error)throw uploaded.error;
  if(!await terminal(i,await recovered(i)))throw Error('REGISTRATION_IDENTITY_OUTCOME_UNKNOWN');
 };
 const execute=async(mode:'read'|'save'|'retry'|'cancel')=>{
  if(!alive.current||flight.current||!scope||!key||mode==='save'&&photoBusy.current)return;
  flight.current=true;setBusy(true);setError(null);setMessage(null);photoSequence.current++;
  photoBusy.current=false;setPreparing(false);
  try{
   if(!canLock){if(mode!=='read')throw Error('REGISTRATION_IDENTITY_LOCKS');await current();return;}
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!lock||!alive.current)throw Error('REGISTRATION_IDENTITY_LOCKED');
    try{
    const stored=readIdentityJournal(localStorage,scope!);setJournal(stored);
    if(stored?.state==='redacted'&&mode!=='save'){
     if(mode==='retry')throw Error('REGISTRATION_IDENTITY_REDACTED');
     await current();if(!alive.current)return;
     const ref=stored.intent,params={...args,p_request_id:ref.id};
     const raw=await call('get_reception_registration_identity_request_v1',params);
     if(!alive.current)return;
     let result=resolveRedactedIdentity(localStorage,ref,raw);
     if(mode==='cancel'&&result?.state==='prepared'){
      const reply=await call('cancel_reception_registration_identity_v1',params);
      if(!alive.current)return;
      if(reply===null)throw Error('REGISTRATION_IDENTITY_CANCEL_UNKNOWN');
      result=resolveRedactedIdentity(localStorage,ref,reply);
      if(!result||result.state==='prepared')throw Error('REGISTRATION_IDENTITY_CANCEL_UNKNOWN');
     }
     setReceipt(result);setJournal(readIdentityJournal(localStorage,scope!));
     setMessage(result?.state==='prepared'?'Ảnh nháp đã được xóa khỏi thiết bị. Hủy yêu cầu đang chờ trước khi chọn ảnh mới.':
      result?.state==='cancelled'?'Đã xác nhận hủy ảnh đang chờ.':result?.state==='saved'?'Đã xác nhận hồ sơ được lưu.':
      'Máy chủ chưa ghi nhận yêu cầu cũ. Kiểm tra hồ sơ trước khi nhập lại.');
     return;
    }
    if(mode==='read'){
     if(stored?.state==='pending')await reconcile(stored.intent);else await current();
     return;
    }
    if(mode==='save'){
     if(stored?.state==='pending'||stored?.state==='redacted'||!ready||!packet||jpeg!==null&&!consent)throw Error('REGISTRATION_IDENTITY_UNRESOLVED');
     const i:IdentityIntent={...scope!,id:crypto.randomUUID(),revision:packet.profile.revision,cccd:cccd.replace(/\s/g,'')||null,note:note.trim(),reason:reason.trim(),jpeg};
     persistIdentityIntent(localStorage,i);setJournal(readIdentityJournal(localStorage,scope!));setReceipt(null);await send(i);return;
    }
    if(stored?.state!=='pending')throw Error('REGISTRATION_IDENTITY_JOURNAL_CHANGED');
    const i=stored.intent,r=await recovered(i);if(!alive.current||await terminal(i,r))return;
    if(mode==='cancel'){
     if(i.jpeg===null)throw Error('REGISTRATION_IDENTITY_NO_PHOTO');
     // A lost prepare may have had no effect. Register the same immutable capture
     // before cancelling; this path never sends image bytes.
     if(r===null){const prepared=await saveRequest(i);if(!alive.current||await terminal(i,prepared))return;}
     const raw=await call('cancel_reception_registration_identity_v1',{...args,p_request_id:i.id}),cancelled=raw===null?null:validateIdentityReceipt(i,raw);
     if(!await terminal(i,cancelled))throw Error('REGISTRATION_IDENTITY_CANCEL_UNKNOWN');
    }else{
     if(r?.state==='prepared'&&!r.can_retry)throw Error('REGISTRATION_IDENTITY_CAPTURE_CHANGED');await send(i);
    }
    }catch(cause){
     if(permissionDenied(cause)){
      if(alive.current)setJournal(null);
      try{redactIdentityJournal(localStorage,scope!);}catch{throw cause;}
     }
     throw cause;
    }
   });
  }catch(cause){
   if(alive.current){
    if(permissionDenied(cause))failure(cause);
    else{setError(mode==='read'?'Chưa xác minh được hồ sơ nhận diện. Hãy tải lại.':'Chưa xác nhận kết quả. Xác nhận lần lưu trước khi tạo yêu cầu khác.');if(mode==='read')clearPrivate();}
   }
  }finally{flight.current=false;if(alive.current)setBusy(false);}
 };
 useEffect(()=>{
  alive.current=true;void execute('read');
  const refresh=()=>{if(!flight.current)void execute('read');};const changed=(e:StorageEvent)=>{if(e.key===null||e.key===key)refresh();};
  window.addEventListener('focus',refresh);window.addEventListener('storage',changed);
  return()=>{alive.current=false;sequence.current++;photoSequence.current++;release(imageUrl);release(previewUrl);window.removeEventListener('focus',refresh);window.removeEventListener('storage',changed);};
  // Remounted for actor/session/backend/club/intent/player changes; journal key survives payment-stage remounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const choose=async(e:ChangeEvent<HTMLInputElement>)=>{
  const file=e.target.files?.[0];e.target.value='';if(!file||busy||!ready||pending||photoBusy.current)return;
  const seq=++photoSequence.current;photoBusy.current=true;setPreparing(true);setError(null);setConsent(false);
  try{const value=await portraitBase64(await preparePortrait(file));if(!alive.current||seq!==photoSequence.current)return;
   release(previewUrl);previewUrl.current=URL.createObjectURL(portraitBlob(value));setPreview(previewUrl.current);setJpeg(value);
  }catch{if(alive.current&&seq===photoSequence.current)setError('Chưa đọc được ảnh. Hãy chọn ảnh khác.');}
  finally{if(alive.current&&seq===photoSequence.current){photoBusy.current=false;setPreparing(false);}}
 };
 const more=async()=>{
  if(!packet?.next_cursor||flight.current||!scope)return;flight.current=true;setBusy(true);setError(null);const seq=sequence.current;
  try{const next=validateIdentityPacket(scope,await call('get_reception_registration_identity_v1',{...args,p_cursor:packet.next_cursor}));
   if(!alive.current||seq!==sequence.current)return;
   if(json(next.profile)!==json(packet.profile)||next.events.some(e=>packet.events.some(old=>old.id===e.id)))throw Error('REGISTRATION_IDENTITY_HISTORY_CHANGED');
   setPacket({...next,events:[...packet.events,...next.events]});
  }catch(cause){failure(cause);}finally{flight.current=false;if(alive.current)setBusy(false);}
 };
 const disabled=busy||preparing||!ready||!canLock||!!pending;
 if(!key)return <p role="alert">Chưa xác minh được phạm vi hồ sơ nhận diện. Hãy tải lại trang.</p>;
 return <div className="space-y-3 pt-3 text-sm" aria-busy={busy}>
  <p className="text-muted-foreground">Nhận diện riêng cho yêu cầu này. Chỉ nhân sự được phân quyền tại CLB được xem.</p>
  {image&&<img src={image} alt={'Ảnh nhận diện '+name} className="h-24 w-24 rounded-lg object-cover"/>}
  {!ready&&!error&&<p role="status">Đang xác minh hồ sơ nhận diện…</p>}
  {preparing&&<p role="status">Đang chuẩn bị ảnh nhận diện…</p>}
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {!canLock&&<p role="alert">Trình duyệt chưa hỗ trợ khóa lần lưu. Có thể xem hồ sơ; hãy dùng trình duyệt hỗ trợ để cập nhật.</p>}
  <Button type="button" variant="outline" disabled={busy} onClick={()=>void execute('read')}>Tải lại hồ sơ nhận diện</Button>
  {journal?.state==='redacted'&&receipt?.state==='prepared'?
   <Button type="button" variant="outline" disabled={busy||!canLock} onClick={()=>void execute('cancel')}>Hủy ảnh đang chờ</Button>
   :pending?<div className="space-y-2 rounded-lg border border-border p-3">
   <p role="status">Có lần lưu chưa rõ kết quả. Xác nhận trước khi sửa tiếp.</p>
   <div className="flex flex-wrap gap-2">
    <Button type="button" variant="outline" disabled={busy||!canLock} onClick={()=>void execute('read')}>Xác nhận lần lưu</Button>
    {(!receipt||receipt.state==='prepared'&&receipt.can_retry)&&<Button type="button" disabled={busy||!canLock} onClick={()=>void execute('retry')}>Gửi lại đúng yêu cầu</Button>}
    {pending.jpeg!==null&&<Button type="button" variant="outline" disabled={busy||!canLock} onClick={()=>void execute('cancel')}>Hủy ảnh đang chờ</Button>}
   </div>
  </div>:<form className="space-y-3" onSubmit={e=>{e.preventDefault();void execute('save');}}>
   <label className="block space-y-1"><span>CCCD của yêu cầu</span><Input value={cccd} inputMode="numeric" maxLength={32} disabled={disabled} onChange={e=>setCccd(e.target.value)}/></label>
   <label className="block space-y-1"><span>Ghi chú nhận diện</span><textarea className="block min-h-20 w-full rounded-md border border-input bg-background p-2" value={note} maxLength={1000} disabled={disabled} onChange={e=>setNote(e.target.value)}/></label>
   <label className="block space-y-1"><span>Lý do cập nhật nhận diện</span><Input value={reason} maxLength={2000} disabled={disabled} onChange={e=>setReason(e.target.value)}/></label>
   {import.meta.env.VITE_CLUB_PLAYER_PORTRAITS==='true'&&<label className="block space-y-1"><span>Chọn ảnh nhận diện</span><input className="block max-w-full" type="file" accept="image/*" disabled={disabled} onChange={e=>void choose(e)}/></label>}
   {preview&&<><img src={preview} alt="Ảnh nhận diện xem trước" className="h-24 w-24 rounded-lg object-cover"/><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={consent} disabled={disabled} onChange={e=>setConsent(e.target.checked)}/>Khách đồng ý lưu ảnh nhận diện cho yêu cầu này.</label></>}
   <Button type="submit" disabled={disabled||!reason.trim()||jpeg!==null&&!consent}>Lưu nhận diện</Button>
  </form>}
  {packet&&<details><summary className="min-h-11 cursor-pointer py-3">Lịch sử nhận diện ({packet.events.length}{packet.has_more?'+':''})</summary>
   {packet.events.length===0?<p>Chưa có cập nhật nhận diện.</p>:<ol className="space-y-2">{packet.events.map(e=><li key={e.id} className="break-words rounded-lg border border-border p-2"><p>{new Date(e.created_at!).toLocaleString('vi-VN')} · Phiên bản {e.after!.revision}</p><p>{String(e.payload.reason)}</p><p className="break-all text-muted-foreground">Nhân sự: {e.actor_id}</p></li>)}</ol>}
   {packet.has_more&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void more()}>Xem lịch sử trước</Button>}
  </details>}
 </div>;
}
