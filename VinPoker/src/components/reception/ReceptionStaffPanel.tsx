import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';

type Row={club_id:string;user_id:string;enabled:boolean;revision:number;updated_at:string;display_name:string|null;avatar_url:string|null};
type Candidate={id:string;club_id:string;user_id:string;full_name:string};
type Intent={actor:string;club:string;args:{p_club_id:string;p_user_id:string;p_request_id:string;p_enabled:boolean;p_expected_revision:number}};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
function validRow(v:unknown,club:string):v is Row{
 const r=v as Row;return !!r&&r.club_id===club&&uuid(r.user_id)&&typeof r.enabled==='boolean'&&Number.isSafeInteger(r.revision)&&r.revision>0&&typeof r.updated_at==='string'
  &&(r.display_name===null||typeof r.display_name==='string')&&(r.avatar_url===null||typeof r.avatar_url==='string');
}
export default function ReceptionStaffPanel({clubId}:{clubId:string}){
 const {user,session,loading}=useAuth();
 if(loading||!user?.id||!session?.access_token)return null;
 return <Panel key={JSON.stringify([clubId,user.id,session.access_token])} clubId={clubId} actor={user.id} token={session.access_token}/>;
}
function Panel({clubId,actor,token}:{clubId:string;actor:string;token:string}){
 const [open,setOpen]=useState(false),[rows,setRows]=useState<Row[]|null>(null),[candidates,setCandidates]=useState<Candidate[]>([]),[candidate,setCandidate]=useState(''),[capped,setCapped]=useState(false),[candidateError,setCandidateError]=useState(false);
 const [pending,setPending]=useState<Intent|null>(null),[busy,setBusy]=useState(false),[reading,setReading]=useState(false),[storageBad,setStorageBad]=useState(false),[error,setError]=useState<string|null>(null);
 const mounted=useRef(true),working=useRef(false),generation=useRef(0);
 const key=JSON.stringify(['vinpoker-reception-staff-v1',actor,clubId]);
 const parse=(raw:string):Intent=>{
  const i=JSON.parse(raw) as Intent,a=i?.args;
  if(i?.actor!==actor||i.club!==clubId||a?.p_club_id!==clubId||!uuid(a.p_user_id)||!uuid(a.p_request_id)||typeof a.p_enabled!=='boolean'||!Number.isSafeInteger(a.p_expected_revision)||a.p_expected_revision<0)throw Error('invalid journal');
  return i;
 };
 const readStored=()=>{const raw=localStorage.getItem(key);return raw?parse(raw):null;};
 const syncStored=()=>{try{setPending(readStored());}catch{setStorageBad(true);setError('Không đọc được yêu cầu đã lưu. Chưa thể gửi thay đổi mới.');}};
 const clearStored=(intent:Intent)=>{
  const raw=localStorage.getItem(key);if(raw&&JSON.stringify(parse(raw))===JSON.stringify(intent))localStorage.removeItem(key);setPending(readStored());
 };
 useEffect(()=>{
  mounted.current=true;syncStored();const changed=(event:StorageEvent)=>{if(event.storageArea===localStorage&&(event.key===key||event.key===null))syncStored();};
  window.addEventListener('storage',changed);window.addEventListener('focus',syncStored);
  return()=>{mounted.current=false;generation.current++;window.removeEventListener('storage',changed);window.removeEventListener('focus',syncStored);};
 },[key]);
 const call=async(name:string,args:Record<string,unknown>)=>{
  const abort=new AbortController(),timer=window.setTimeout(()=>abort.abort(),15000);
  try{const result=await supabase.rpc(name as never,args as never).setHeader('Authorization','Bearer '+token).abortSignal(abort.signal);if(result.error)throw result.error;return result.data as unknown;}
  finally{window.clearTimeout(timer);}
 };
 const refresh=async()=>{
  const seq=++generation.current;setReading(true);setRows(null);setCandidates([]);setCandidate('');setCandidateError(false);setCapped(false);
  try{
   const roster=await call('list_club_reception_staff_v1',{p_club_id:clubId});
   if(!Array.isArray(roster)||!roster.every(r=>validRow(r,clubId))||new Set(roster.map(r=>r.user_id)).size!==roster.length)throw Error('invalid roster');
   if(!mounted.current||seq!==generation.current)return;
   setRows(roster);
   // Reuse the existing staff directory and its RLS, selecting no salary fields.
   // This is a candidate picker, never the authority for granting a role.
   try{
    const {data,error}=await observeTrackerContextRead(supabase.from('staff').select('id,club_id,user_id,full_name').eq('club_id',clubId).eq('status','active').is('deleted_at',null).not('user_id','is',null).order('full_name').limit(201));
    if(error||!Array.isArray(data)||!data.every(r=>r.club_id===clubId&&uuid(r.user_id)&&typeof r.id==='string'&&typeof r.full_name==='string'))throw Error('staff unavailable');
    if(mounted.current&&seq===generation.current){setCandidates(data.slice(0,200) as Candidate[]);setCapped(data.length>200);}
   }catch{if(mounted.current&&seq===generation.current)setCandidateError(true);}
  }catch{if(mounted.current&&seq===generation.current){setRows(null);setError('Chưa xác minh được phân công hiện tại hoặc quyền quản lý.');}}
  finally{if(mounted.current&&seq===generation.current)setReading(false);}
 };
 const execute=async(intent:Intent,readOnly=false)=>{
  if(working.current||reading||storageBad)return;working.current=true;setBusy(true);setError(null);
  try{
   if(!navigator.locks?.request){setStorageBad(true);setError('Trình duyệt chưa hỗ trợ lưu yêu cầu an toàn.');return;}
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!mounted.current)return;
    if(!lock){syncStored();setError('Một cửa sổ khác đang xử lý phân công.');return;}
    const saved=readStored();if(saved&&JSON.stringify(saved)!==JSON.stringify(intent)){setPending(saved);setError('Có yêu cầu khác chưa xác nhận.');return;}
    const raw=JSON.stringify(intent);localStorage.setItem(key,raw);if(localStorage.getItem(key)!==raw)throw Error('storage verification');setPending(intent);
    try{
     const receipt=await call(readOnly?'get_reception_staff_request_v1':'set_club_reception_staff_v1',readOnly?{p_club_id:clubId,p_request_id:intent.args.p_request_id}:intent.args);
     if(!mounted.current)return;
     if(receipt===null){setError('Chưa xác nhận được kết quả. Giữ nguyên yêu cầu để kiểm tra hoặc thử lại.');return;}
     const r=receipt as Row&{actor_id:string;request_id:string};
     if(!r||r.club_id!==clubId||r.user_id!==intent.args.p_user_id||r.actor_id!==actor||r.request_id!==intent.args.p_request_id||r.enabled!==intent.args.p_enabled||r.revision!==intent.args.p_expected_revision+1)throw Error('receipt mismatch');
     clearStored(intent);await refresh(); // A historical receipt never replaces the current roster.
    }catch(cause){if(mounted.current){
     const code=(cause as {code?:string})?.code;
     if(code==='PT409'){clearStored(intent);await refresh();if(mounted.current)setError('Phân công đã thay đổi. Kiểm tra trạng thái mới trước khi thao tác lại.');}
     else{if(['42501','PT403','PGRST301'].includes(code??'')){setRows(null);setCandidates([]);}setError('Chưa xác nhận được kết quả. Yêu cầu vẫn được giữ để kiểm tra.');}
    }}
   });
  }catch{if(mounted.current){setStorageBad(true);setError('Không lưu được yêu cầu an toàn. Chưa gửi thay đổi mới.');}}
  finally{working.current=false;if(mounted.current)setBusy(false);}
 };
 const assign=(userId:string,enabled:boolean)=>{
  if(!rows||busy||reading||pending||storageBad)return;
  const row=rows.find(r=>r.user_id===userId);
  if(!row&&!candidates.some(c=>c.user_id===userId))return;
  void execute({actor,club:clubId,args:{p_club_id:clubId,p_user_id:userId,p_request_id:crypto.randomUUID(),p_enabled:enabled,p_expected_revision:row?.revision??0}});
 };
 const disabled=busy||reading||!!pending||storageBad;
 return <section className="rounded-xl border border-border bg-card p-4 space-y-3">
  <Button type="button" variant="outline" aria-expanded={open} onClick={()=>{setOpen(v=>!v);if(!open)void refresh();}}>Phân công Lễ tân</Button>
  {open&&<div className="space-y-3">
   <p className="text-sm text-muted-foreground">Cấp quyền xử lý hồ sơ và bàn giao khách tại CLB này.</p>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   {pending&&<div className="rounded-lg border border-border p-3 space-y-2"><p>Có yêu cầu chưa xác nhận kết quả.</p><div className="flex flex-wrap gap-2"><Button disabled={busy||reading||storageBad} onClick={()=>void execute(pending,true)}>Kiểm tra kết quả</Button><Button variant="outline" disabled={busy||reading||storageBad} onClick={()=>void execute(pending)}>Thử lại cùng yêu cầu</Button></div></div>}
   <Button variant="ghost" disabled={busy||reading} onClick={()=>{setError(null);void refresh();}}>Tải lại phân công</Button>
   {reading&&<p role="status">Đang xác minh phân công…</p>}
   {rows?.length===0&&<p>Chưa phân công nhân viên Lễ tân.</p>}
   {rows&&<ul className="space-y-2">{rows.map(r=><li key={r.user_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"><div><p className="font-medium">{r.display_name||'Tài khoản chưa đặt tên'}</p><p className="text-xs text-muted-foreground">Tài khoản …{r.user_id.slice(-8)}</p><p className="text-sm text-muted-foreground">{r.enabled?'Đang có quyền':'Đã thu hồi'}</p></div><Button disabled={disabled} variant="outline" onClick={()=>assign(r.user_id,!r.enabled)}>{r.enabled?'Thu hồi quyền':'Cấp lại quyền'}</Button>
    {r.enabled&&<ShiftReminder key={r.revision} row={r} actor={actor} disabled={disabled} call={call}/>}
   </li>)}</ul>}
   {candidateError&&<p role="status">Chưa tải được hồ sơ nhân viên để phân công mới.</p>}
   {capped&&<p role="status">Chỉ hiển thị 200 hồ sơ đầu tiên. Danh sách nhân viên chưa đầy đủ.</p>}
   {rows&&candidates.length>0&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();if(candidate)assign(candidate,true);}}><label className="block text-sm">Nhân viên đã liên kết tài khoản<select className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3" value={candidate} onChange={e=>setCandidate(e.target.value)} disabled={disabled}><option value="">Chọn nhân viên</option>{candidates.filter(c=>!rows.some(r=>r.user_id===c.user_id)).map(c=><option key={c.id} value={c.user_id}>{c.full_name} · …{c.user_id.slice(-8)}</option>)}</select></label><Button type="submit" disabled={disabled||!candidate}>Cấp quyền Lễ tân</Button></form>}
  </div>}
 </section>;
}

type Reminder={time:string;request:string};
function ShiftReminder({actor,row,disabled,call}:{
 actor:string;row:Row;disabled:boolean;call:(name:string,args:Record<string,unknown>)=>Promise<unknown>;
}){
 const key=JSON.stringify(['reception-shift-v1',actor,row.club_id,row.user_id,row.revision]);
 const [open,setOpen]=useState(false),[time,setTime]=useState(''),[busy,setBusy]=useState(false);
 const [pending,setPending]=useState<Reminder|null>(null),[message,setMessage]=useState(''),[error,setError]=useState('');
 const working=useRef(false);
 const clear=(request:string)=>{
  const raw=sessionStorage.getItem(key);
  if(raw&&JSON.parse(raw).request===request)sessionStorage.removeItem(key);
 };
 const validTime=(v:string)=>/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v)&&Number.isFinite(Date.parse(v+':00+07:00'));
 useEffect(()=>{
  try{
   const raw=sessionStorage.getItem(key);
   if(!raw)return;
   const saved=JSON.parse(raw);
   if(!uuid(saved.request)||!validTime(saved.time))throw Error();
   setTime(saved.time);setPending(saved);setOpen(true);
  }catch{setError('Không đọc được yêu cầu cũ. Kiểm tra hộp thư trước khi gửi.');}
 },[key]);
 const send=async()=>{
  if(disabled||working.current||!validTime(time))return;
  working.current=true;setBusy(true);setMessage('');setError('');
  let intent:Reminder|undefined;
  try{
   intent=pending??{time,request:crypto.randomUUID()};
   sessionStorage.setItem(key,JSON.stringify(intent));setPending(intent);
   const shift=intent.time+':00+07:00';
   const result=await call('send_reception_shift_notice_v1',{
    p_club_id:row.club_id,p_recipient_id:row.user_id,p_expected_revision:row.revision,
    p_shift_start:shift,p_request_id:intent.request,
   }) as Record<string,unknown>;
   if(!result||result.actor_id!==actor||result.club_id!==row.club_id||result.recipient_id!==row.user_id
     ||result.membership_revision!==row.revision||result.request_id!==intent.request||!uuid(result.notification_id)
     ||typeof result.replayed!=='boolean'||typeof result.shift_start!=='string'||Date.parse(result.shift_start)!==Date.parse(shift))throw Error();
   clear(intent.request);setPending(null);setOpen(false);setTime('');
   setMessage('Đã lưu vào hộp thư lễ tân cho ca '+intent.time.replace('T',' ')+' (UTC+7).');
  }catch(cause){
   const code=(cause as {code?:string})?.code;
   if(code==='PT409'||code==='42501'||code==='22023'){
    setError(code==='PT409'?'Ca đã có thông báo hoặc phân công đã thay đổi. Kiểm tra lại danh sách.':
     code==='42501'?'Chỉ chủ CLB được gửi. Kiểm tra lại phiên đăng nhập.':'Kiểm tra lại thời gian bắt đầu ca.');
    if(intent)clear(intent.request);
    setPending(null);
   }else setError('Chưa xác minh được thông báo. Hãy dùng nút thử lại để tránh gửi trùng.');
  }finally{working.current=false;setBusy(false);}
 };
 return <div className="w-full space-y-2">
  {!pending&&<Button type="button" variant="outline" aria-expanded={open} disabled={disabled||busy}
    onClick={()=>{setMessage('');setOpen(!open);}}>Nhắc ca</Button>}
  {open&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void send();}}>
   <p className="text-sm text-muted-foreground">Nhắc {row.display_name||'lễ tân'} kiểm tra hàng chờ đăng ký tại quầy.</p>
   <label className="block text-sm">Bắt đầu ca (UTC+7)
    <input className="mt-1 block min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3"
     type="datetime-local" required value={time} disabled={disabled||busy||!!pending} onChange={e=>setTime(e.target.value)}/>
   </label>
   <Button type="submit" disabled={disabled||busy||!validTime(time)}>{busy?'Đang gửi…':pending?'Thử lại cùng yêu cầu':'Gửi nhắc ca'}</Button>
  </form>}
  {message&&<p role="status" className="text-sm">{message}</p>}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 </div>;
}
