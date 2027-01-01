import {useEffect,useRef,useState,type ChangeEvent} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {supabase} from '@/integrations/supabase/client';
import {waitForManualPlayerResponse as wait} from '@/lib/floorManualPlayerIntent';
import {canonicalVoiceJson} from '@/lib/trackerVoice/canonicalRequest';
import {Button} from '@/components/ui/button';
import {Camera,ImagePlus} from 'lucide-react';
import {preparePortrait} from '@/components/players/ClubPlayerPortrait';
import {isReceptionUuid as uuid} from './receptionProfileContract';
import {portraitBackend,portraitKey,portraitBase64,portraitBlob,readPortraitJournal,persistPortraitIntent,settlePortraitIntent,validatePortraitReceipt,type PortraitIntent,type PortraitReference,type PortraitJournal,type PortraitReceipt} from './receptionPortraitIntent';

type Props={clubId:string;memberId:string;name:string;onCurrent:(url:string|null)=>void;onUnavailable:()=>void};
type Current={club:string;member:string;version:string|null;url:string|null};
type Request=PromiseLike<{data:unknown;error:unknown}>&{setHeader:(name:string,value:string)=>Request};
export default function ReceptionPortraitPanel(props:Props){
 const {user,session,loading}=useAuth();
 if(import.meta.env.VITE_CLUB_PLAYER_PORTRAITS!=='true'||loading||!user?.id||!session?.access_token)return null;
 return <Panel key={JSON.stringify([props.clubId,props.memberId,user.id,sessionReadEpoch(session),import.meta.env.VITE_SUPABASE_URL])} {...props} actor={user.id} token={session.access_token}/>;
}
function Panel(props:Props&{actor:string;token:string}){
 const [open,setOpen]=useState(false);
 return <section className="mt-3 rounded-xl border border-border p-3">
  <Button type="button" variant="ghost" className="min-h-11 w-full justify-start" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Ảnh hồ sơ khách</Button>
  {open&&<Editor {...props}/>}
 </section>;
}
function Editor({clubId,memberId,name,actor,token,onCurrent,onUnavailable}:Props&{actor:string;token:string}){
 const [current,setCurrent]=useState<Current|null>(null),[journal,setJournal]=useState<PortraitJournal|null>(null),[receipt,setReceipt]=useState<PortraitReceipt|null>(null);
 const [draft,setDraft]=useState<{jpeg:string;expected:string|null}|null>(null),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[checked,setChecked]=useState(false),[blocked,setBlocked]=useState(false),[error,setError]=useState<'unknown'|'changed'|'journal_changed'|'format'|null>(null);
 const camera=useRef<HTMLInputElement>(null),gallery=useRef<HTMLInputElement>(null);
 const alive=useRef(true),flight=useRef(false),currentSequence=useRef(0),receiptSequence=useRef(0),refreshSequence=useRef(0),callbacks=useRef({onCurrent,onUnavailable});callbacks.current={onCurrent,onUnavailable};
 let backend='',key='';try{backend=portraitBackend(import.meta.env.VITE_SUPABASE_URL);key=portraitKey({actor,club:clubId,member:memberId,backend});}catch{/* Invalid scope disables all writes. */}
 const scope={actor,club:clubId,member:memberId,backend};
 const call=async(fn:string,args:Record<string,unknown>)=>{
  if(!alive.current||!key)throw Error('PORTRAIT_SCOPE');
  const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Request;
  const response=await wait(rpc(fn,args).setHeader('Authorization','Bearer '+token));if(response.error)throw response.error;return response.data;
 };
 const deny=(cause:unknown)=>{if(['42501','PT403','PGRST301'].includes((cause as {code?:string})?.code??'')){
  if(alive.current){setCurrent(null);setReceipt(null);callbacks.current.onUnavailable();}
 }};
 const currentPacket=(packet:unknown):Current=>{
  const p=packet as Current;if(!p||p.club!==clubId||p.member!==memberId||!(p.version===null||uuid(p.version))
   ||p.url!==(p.version?backend+'/storage/v1/object/public/club-player-portraits/'+p.version+'.jpg':null))throw Error('PORTRAIT_PACKET');return p;
 };
 const readCurrent=async()=>{
  const sequence=++currentSequence.current;const p=currentPacket(await call('club_player_portrait_v1',{p_context:{kind:'member',club:clubId,member:memberId},p_action:'read',p_expected:null,p_upload:null}));
  if(alive.current&&sequence===currentSequence.current){setCurrent(p);callbacks.current.onCurrent(p.url);}return p;
 };
 const readReceipt=async(intent:PortraitReference)=>{
  const sequence=++receiptSequence.current;const packet=await call('reception_portrait_receipt_v1',{p_club_id:clubId,p_member_id:memberId,p_upload_id:intent.id});
  const result=packet===null?null:validatePortraitReceipt(intent,packet);if(packet!==null&&!result)throw Error('PORTRAIT_RECEIPT');
  if(alive.current&&sequence===receiptSequence.current){setReceipt(result);setChecked(true);}return result;
 };
 const refresh=async()=>{
  const sequence=++refreshSequence.current;receiptSequence.current++;setError(null);setChecked(false);
  try{const row=readPortraitJournal(localStorage,scope);if(alive.current)setJournal(row);await readCurrent();if(row&&alive.current&&sequence===refreshSequence.current)await readReceipt(row.intent);}
  catch(cause){deny(cause);if(alive.current)setError('unknown');}
 };
 useEffect(()=>{
  alive.current=true;setBlocked(!key||!navigator.locks?.request);void refresh();
  const changed=(event:StorageEvent)=>{if(!flight.current&&(event.key===null||event.key===key))void refresh();};
  const focused=()=>{if(!flight.current)void refresh();};window.addEventListener('storage',changed);window.addEventListener('focus',focused);
  return()=>{alive.current=false;window.removeEventListener('storage',changed);window.removeEventListener('focus',focused);};
  // This editor is remounted for backend, actor, session, club or member changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const acceptTerminal=async(intent:PortraitReference,result:PortraitReceipt|null)=>{
  if(!alive.current||!result||!['published','cancelled'].includes(result.state))return;
  settlePortraitIntent(localStorage,intent,result);setJournal(readPortraitJournal(localStorage,scope));setReceipt(result);setChecked(true);setDraft(null);setConsent(false);await readCurrent();
 };
 const confirm=async(intent:PortraitReference)=>{
  const result=await readReceipt(intent);await acceptTerminal(intent,result);return result;
 };
 const send=async(intent:PortraitIntent)=>{
  const p=currentPacket(await call('club_player_portrait_v1',{p_context:{kind:'member',club:clubId,member:memberId,expected_member:memberId,allow_table_display:true},p_action:'prepare',p_expected:intent.expected,p_upload:intent.id}));
  if(!alive.current)return;
  if(p.version!==intent.expected&&p.version!==intent.id)throw Error('PORTRAIT_CHANGED');
  if(p.version!==intent.id){const uploaded=await wait(supabase.storage.from('club-player-portraits').upload(intent.id+'.jpg',portraitBlob(intent.jpeg),{contentType:'image/jpeg',upsert:false}));if(uploaded.error)throw uploaded.error;}
  if(alive.current&&(await confirm(intent))?.state!=='published')throw Error('PORTRAIT_UNKNOWN');
 };
 const execute=async(mode:'save'|'read'|'retry'|'cancel')=>{
  if(!alive.current||flight.current||blocked||!key||!navigator.locks?.request)return;
  flight.current=true;refreshSequence.current++;receiptSequence.current++;setReceipt(null);setChecked(false);setBusy(true);setError(null);
  let intent:PortraitReference|undefined;
  try{await navigator.locks.request(key,{ifAvailable:true},async lock=>{
   if(!lock||!alive.current)throw Error('PORTRAIT_LOCK');
   const stored=readPortraitJournal(localStorage,scope);setJournal(stored);setChecked(false);
   if(mode==='save'){
    if(stored?.state==='pending'||!draft||!consent)throw Error('PORTRAIT_UNRESOLVED');
    const latest=await readCurrent();if(!alive.current)return;
    if(latest.version!==draft.expected){setDraft(null);setConsent(false);throw Error('PORTRAIT_CHANGED');}
    const next:PortraitIntent={...scope,id:crypto.randomUUID(),expected:draft.expected,jpeg:draft.jpeg};
    persistPortraitIntent(localStorage,next);intent=next;setJournal({state:'pending',intent:next});setDraft(null);setConsent(false);await send(next);
   }else{
    if(!stored)return;
    if(!journal||canonicalVoiceJson(stored.intent)!==canonicalVoiceJson(journal.intent))throw Error('PORTRAIT_JOURNAL_CHANGED');
    intent=stored.intent;
    if(mode==='cancel'&&stored.state==='pending'){
     const packet=await call('cancel_reception_portrait_v1',{p_club_id:clubId,p_member_id:memberId,p_upload_id:intent.id,p_expected:intent.expected});
     const result=validatePortraitReceipt(intent,packet);
     if(!result||!['published','cancelled'].includes(result.state))throw Error('PORTRAIT_CANCEL_UNKNOWN');
     await acceptTerminal(intent,result);return;
    }
    const result=await confirm(intent);if(result&&result.state!=='prepared'||!alive.current||mode==='read'||mode==='cancel')return;
    if(stored.state!=='pending'||result&&!result.can_retry)throw Error('PORTRAIT_RETRY_BLOCKED');
    // Reuse the exact saved nonce, baseline and JPEG; never create an automatic retry.
    await send(stored.intent);
   }
  });}catch(cause){
   deny(cause);let known=false;
   // This GET cannot overwrite the journal outside its Web Lock.
   if(intent&&alive.current)try{const result=await readReceipt(intent);known=!!result&&['published','cancelled'].includes(result.state);}catch(readError){deny(readError);}
   if(alive.current)setError(known?null:(cause as {message?:string})?.message==='PORTRAIT_CHANGED'?'changed':(cause as {message?:string})?.message==='PORTRAIT_JOURNAL_CHANGED'?'journal_changed':'unknown');
  }finally{flight.current=false;if(alive.current)setBusy(false);}
 };
 const select=async(event:ChangeEvent<HTMLInputElement>)=>{
  const file=event.target.files?.[0];event.target.value='';if(!file||!current||flight.current||journal?.state==='pending')return;const expected=current.version;
  flight.current=true;setBusy(true);setError(null);setConsent(false);setDraft(null);
  try{const jpeg=await portraitBase64(await preparePortrait(file));if(alive.current)setDraft({jpeg,expected});}catch{if(alive.current)setError('format');}
  finally{flight.current=false;if(alive.current)setBusy(false);}
 };
 const pending=journal?.state==='pending';
 return <div className="mt-3 space-y-3" aria-busy={busy}>
  <p className="break-words text-sm font-medium">{name}</p>
  {current?.url&&<img src={current.url} alt={'Ảnh hồ sơ hiện tại của '+name} className="h-24 w-24 rounded-xl object-cover"/>}
  {current&&!current.url&&<p className="text-sm text-muted-foreground">Chưa có ảnh hồ sơ tại CLB.</p>}
  {!current&&!error&&<p role="status" className="text-sm">Đang xác minh ảnh…</p>}
  {error&&<p role="alert" className="text-sm text-destructive">{error==='changed'?'Ảnh đã được cập nhật từ phiên khác. Kiểm tra ảnh mới rồi chọn lại.':error==='journal_changed'?'Lượt tải đã thay đổi từ phiên khác. Hãy xác minh lại trước khi thao tác.':error==='format'?'Chưa xử lý được ảnh. Chọn ảnh JPEG, PNG hoặc WebP tối đa 16 MB.':pending?'Chưa xác nhận được ảnh. Giữ nguyên lượt tải và xác minh lại trước khi chọn ảnh khác.':'Chưa xác nhận được trạng thái ảnh. Hãy tải lại để kiểm tra.'}</p>}
  {blocked&&<p role="status" className="text-sm text-muted-foreground">Thiết bị chưa hỗ trợ lưu lượt tải an toàn. Bạn vẫn có thể xem ảnh.</p>}
  {pending&&<div className="space-y-2 rounded-lg border border-border p-3">
   <p role="status" className="text-sm">{receipt?.state==='published'?'Máy chủ đã lưu lượt tải này. Xác nhận để tiếp tục.':receipt?.state==='cancelled'?'Máy chủ đã hủy lượt tải này. Xác nhận để tiếp tục.':'Có lượt tải đang chờ xác minh. Chưa thể chọn ảnh khác.'}</p>
   {checked&&(!receipt||receipt.state==='prepared')&&journal?.state==='pending'&&<img src={'data:image/jpeg;base64,'+journal.intent.jpeg} alt="Ảnh của lượt đang chờ" className="h-24 w-24 rounded-xl object-cover"/>}
   <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('read')}>{receipt?.state==='published'?'Xác nhận lượt tải':receipt?.state==='cancelled'?'Xác nhận hủy':'Xác minh lại'}</Button>
    {checked&&(!receipt||receipt.state==='prepared'&&receipt.can_retry)&&<Button type="button" disabled={busy||blocked} onClick={()=>void execute('retry')}>Tải lại đúng ảnh</Button>}
    {(!receipt||receipt.state==='prepared')&&<Button type="button" variant="outline" disabled={busy||blocked} onClick={()=>void execute('cancel')}>Hủy lượt tải đang chờ</Button>}</div>
   {(!receipt||receipt.state==='prepared')&&<p className="text-xs text-muted-foreground">Chỉ hủy lượt chưa công bố; giữ nguyên ảnh đã lưu.</p>}
  </div>}
  {receipt?.state==='published'&&<p role="status" className="text-sm">{receipt.is_current?'Đã xác nhận ảnh đã lưu.':'Lượt tải đã lưu; hồ sơ hiện có ảnh mới hơn.'}</p>}
  {receipt?.state==='cancelled'&&<p role="status" className="text-sm">Đã hủy lượt tải chưa công bố. Ảnh đã lưu vẫn được giữ.</p>}
  {!pending&&<>
   <div className="grid gap-2 sm:grid-cols-2">
    <Button type="button" variant="outline" className="min-h-11 gap-2" disabled={busy||blocked||!current} onClick={()=>camera.current?.click()}><Camera size={16} aria-hidden="true"/>Chụp ảnh</Button>
    <Button type="button" variant="outline" className="min-h-11 gap-2" disabled={busy||blocked||!current} onClick={()=>gallery.current?.click()}><ImagePlus size={16} aria-hidden="true"/>Chọn ảnh</Button>
    <input ref={camera} aria-label="Chụp ảnh" className="hidden" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" capture="environment" disabled={busy||blocked||!current} onChange={e=>void select(e)}/>
    <input ref={gallery} aria-label="Chọn ảnh" className="hidden" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" disabled={busy||blocked||!current} onChange={e=>void select(e)}/>
   </div>
   {draft&&<><img src={'data:image/jpeg;base64,'+draft.jpeg} alt="Ảnh xem trước" className="h-24 w-24 rounded-xl object-cover"/>
    <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>Khách đồng ý dùng ảnh thu nhỏ trên bàn chơi và màn hình theo dõi. Ai có đường dẫn ảnh có thể xem ảnh.</label>
    <p className="text-xs text-muted-foreground">Chỉ lưu ảnh JPEG thu nhỏ; ảnh gốc từ máy ảnh giữ trên thiết bị.</p>
    <Button type="button" disabled={busy||blocked||!consent} onClick={()=>void execute('save')}>Lưu ảnh hồ sơ</Button></>}
  </>}
  {!pending&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void refresh()}>Tải lại ảnh hiện tại</Button>}
 </div>;
}
