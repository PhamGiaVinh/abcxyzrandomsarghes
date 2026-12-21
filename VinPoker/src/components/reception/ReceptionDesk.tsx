import {useEffect,useRef,useState} from 'react';
import {redactRevokedIdentityDrafts} from './registrationIdentityIntent';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import MemberHandoffPanel from '@/components/cashier/MemberHandoffPanel';
import ReceptionStaffPanel from './ReceptionStaffPanel';
import ReceptionProfilePanel from './ReceptionProfilePanel';
import ReceptionMemberCreatePanel from './ReceptionMemberCreatePanel';
import ReceptionMemberCardPanel from './ReceptionMemberCardPanel';
import ReceptionPortraitPanel from './ReceptionPortraitPanel';
import ReceptionRegistrationResults,{isReceptionRegistration,type ReceptionRegistration} from './ReceptionRegistrationResults';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';

type Club={club_id:string;club_name:string;can_manage_staff:boolean};
type Member={id:string;club_id:string;full_name:string;member_card_id:string|null;phone:string|null;cccd:string|null;avatar_url:string|null};
const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args?:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
export default function ReceptionDesk({requestedClub}:{requestedClub?:string}){
 const {user,session,loading}=useAuth();
 if(loading)return <p role="status">Đang xác minh phiên đăng nhập…</p>;
 if(!user?.id||!session?.access_token)return <p role="alert">Đăng nhập để mở bàn Lễ tân.</p>;
 return <Desk key={JSON.stringify([user.id,session.access_token,requestedClub])} requestedClub={requestedClub} actor={user.id}/>;
}
async function readScope():Promise<Club[]>{
   const {data,error}=await waitForManualPlayerResponse(rpc('reception_club_scope_v1'));
   if(error||!Array.isArray(data)||!data.every(c=>c&&typeof c.club_id==='string'&&typeof c.club_name==='string'&&typeof c.can_manage_staff==='boolean')||new Set(data.map(c=>c.club_id)).size!==data.length)throw Error();
   return data;
}
function Desk({requestedClub,actor}:{requestedClub?:string;actor:string}){
 const [clubs,setClubs]=useState<Club[]|null>(null),[club,setClub]=useState(''),[scopeError,setScopeError]=useState(false),[reload,setReload]=useState(0);
 const [term,setTerm]=useState(''),[hits,setHits]=useState<Member[]|null>(null),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [registrations,setRegistrations]=useState<ReceptionRegistration[]|null>(null),[registrationMore,setRegistrationMore]=useState(false);
 const [checking,setChecking]=useState(false);
 const sequence=useRef(0),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;sequence.current++;};},[]);
 useEffect(()=>{
  let active=true;setChecking(false);setClubs(null);setScopeError(false);setClub('');setHits(null);setRegistrations(null);sequence.current++;
  void (async()=>{try{
   const {data,error}=await rpc('reception_club_scope_v1');
   if(error||!Array.isArray(data)||!data.every(c=>c&&typeof c.club_id==='string'&&typeof c.club_name==='string'&&typeof c.can_manage_staff==='boolean')||new Set(data.map(c=>c.club_id)).size!==data.length)throw Error();
   if(active)await redactRevokedIdentityDrafts(actor,data.map(c=>c.club_id),()=>active);
   if(active){setClubs(data);setClub(requestedClub??data[0]?.club_id??'');}
  }catch{if(active)setScopeError(true);}})();
  return()=>{active=false;};
 },[reload,requestedClub,actor]);
 // Keep unsaved work mounted but concealed until the server confirms the selected club.
 useEffect(()=>{
  if(!club||scopeError)return;
  let generation=0;
  const conceal=()=>{generation++;setChecking(true);};
  const recheck=async()=>{
   const current=++generation;
   setChecking(true);
   if(document.hidden||!navigator.onLine)return;
   try{
    const allowed=await readScope();
    if(current!==generation)return;
    await redactRevokedIdentityDrafts(actor,allowed.map(c=>c.club_id),()=>current===generation);
    if(current!==generation)return;
    if(!allowed.some(c=>c.club_id===club))throw Error();
    setClubs(allowed);
    setChecking(false);
   }catch{
    if(current!==generation)return;
    sequence.current++;
    setBusy(false);setTerm('');setHits(null);setRegistrations(null);
    setClub('');setClubs(null);setScopeError(true);
   }
  };
  if(!navigator.onLine||document.hidden)conceal();
  window.addEventListener('offline',conceal);
  window.addEventListener('online',recheck);
  window.addEventListener('focus',recheck);
  document.addEventListener('visibilitychange',recheck);
  return ()=>{
   generation++;
   window.removeEventListener('offline',conceal);
   window.removeEventListener('online',recheck);
   window.removeEventListener('focus',recheck);
   document.removeEventListener('visibilitychange',recheck);
  };
 },[club,scopeError,actor]);
 // Changing the query invalidates results but a pending access denial must still close the desk.
 const queryVersion=useRef(0);
 const changeQuery=(value:string)=>{
  queryVersion.current++;
  setTerm(value);setHits(null);setRegistrations(null);
  setMore(false);setRegistrationMore(false);setError(false);
 };
 const search=async()=>{
  if(!club||term.trim().length<2||term.trim().length>128)return;
  const version=queryVersion.current;
  const request=++sequence.current;setBusy(true);setError(false);setHits(null);setRegistrations(null);setMore(false);setRegistrationMore(false);
  // Either lookup can revoke access while its sibling is still pending.
  const checkAccess=(cause:unknown)=>{
   if(!mounted.current||request!==sequence.current)return;
   const code=(cause as {code?:unknown}|null)?.code;
   if(code==='42501'||code==='PT403'||code==='PT401'||code==='PGRST301'){
    sequence.current++;setBusy(false);setClubs(null);setClub('');setTerm('');setScopeError(true);
   }
  };
  const lookup=async(name:string)=>{
   try{
    const response=await rpc(name,{p_club_id:club,p_term:term.trim()});
    checkAccess(response.error);
    return response;
   }catch(cause){checkAccess(cause);throw cause;}
  };
  try{
   const [{data,error},registered]=await waitForManualPlayerResponse(Promise.all([
    lookup('lookup_reception_members_v1'),
    lookup('lookup_reception_registrations_v1'),
   ]),10000);
   if(!mounted.current||request!==sequence.current)return;
   if(version!==queryVersion.current)return;
   const result=data as {club_id:string;hits:Member[];has_more:boolean};
   const bookings=registered.data as {club_id:string;rows:ReceptionRegistration[];has_more:boolean};
   if(error||!result||result.club_id!==club||!Array.isArray(result.hits)||result.hits.length>30||typeof result.has_more!=='boolean'
    ||!result.hits.every(m=>m&&m.club_id===club&&typeof m.id==='string'&&typeof m.full_name==='string'&&['member_card_id','phone','cccd','avatar_url'].every(k=>m[k as keyof Member]===null||typeof m[k as keyof Member]==='string'))
    ||new Set(result.hits.map(m=>m.id)).size!==result.hits.length)throw Error();
   if(registered.error||!bookings||bookings.club_id!==club||!Array.isArray(bookings.rows)||bookings.rows.length>30
    ||typeof bookings.has_more!=='boolean'||!bookings.rows.every(row=>isReceptionRegistration(row,club))
    ||new Set(bookings.rows.map(row=>row.source_kind+':'+row.source_id)).size!==bookings.rows.length)throw Error();
   if(mounted.current&&request===sequence.current){setHits(result.hits);setMore(result.has_more);setRegistrations(bookings.rows);setRegistrationMore(bookings.has_more);}
  }catch{if(mounted.current&&request===sequence.current&&version===queryVersion.current)setError(true);}
  finally{if(mounted.current&&request===sequence.current)setBusy(false);}
 };
 const unavailable=()=>{sequence.current++;setHits(null);setRegistrations(null);setError(true);setBusy(false);};
 if(scopeError)return <div role="alert">Chưa xác minh được quyền Lễ tân. <Button onClick={()=>setReload(x=>x+1)}>Thử lại</Button></div>;
 if(!clubs)return <p role="status">Đang tải CLB được phân công…</p>;
 if(requestedClub!==undefined&&!clubs.some(c=>c.club_id===requestedClub))return <p role="alert">Bạn không còn quyền tại CLB trong thông báo này.</p>;
 if(!clubs.length)return <p>Bạn chưa được phân công Lễ tân tại CLB nào.</p>;
 return <>{checking&&<p role="status">Đang xác minh quyền Lễ tân…</p>}<section hidden={checking} className="mx-auto max-w-4xl space-y-4 p-4">
  <header><h1 className="text-2xl font-semibold">Lễ tân</h1><p className="text-sm text-muted-foreground">Tra cứu khách và bàn giao công việc theo CLB.</p></header>
  <label className="block text-sm font-medium">CLB<select className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3" value={club} onChange={e=>{sequence.current++;setClub(e.target.value);setHits(null);setRegistrations(null);setTerm('');setError(false);setBusy(false);setMore(false);}}>{clubs.map(c=><option key={c.club_id} value={c.club_id}>{c.club_name}</option>)}</select></label>
  {clubs.find(c=>c.club_id===club)?.can_manage_staff&&<ReceptionStaffPanel clubId={club}/>}
  <ReceptionMemberCreatePanel clubId={club} onUnavailable={()=>{unavailable();setReload(v=>v+1);}} onCreated={p=>{changeQuery(p.member_card_id);setHits([{id:p.member_id,club_id:p.club_id,full_name:p.full_name??'',phone:p.phone,cccd:p.cccd,member_card_id:p.member_card_id,avatar_url:null}]);}}/>
  <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void search();}}>
   <Input aria-label="Tìm khách" placeholder="Tên / Mã yêu cầu / SĐT / Mã thẻ / CCCD" maxLength={128} value={term} onChange={e=>changeQuery(e.target.value)}/>
   <Button disabled={busy||term.trim().length<2} type="submit">{busy?'Đang tìm…':'Tìm khách'}</Button>
  </form>
  {error&&<p role="alert">Chưa tra cứu được khách hoặc quyền truy cập đã thay đổi. Hãy thử lại.</p>}
  {hits?.length===0&&registrations?.length===0&&<p role="status">Không tìm thấy khách trong CLB này.</p>}
  {registrations&&<ReceptionRegistrationResults rows={registrations} more={registrationMore} onUnavailable={unavailable}/>}
  {more&&<p role="status">Đang hiển thị 30 khách. Nhập thêm thông tin để tìm chính xác hơn.</p>}
  {!!hits?.length&&<h2 className="font-semibold">Hồ sơ CLB</h2>}
  {hits?.map(m=><article key={m.id} className="rounded-xl border border-border bg-card p-4">
   <div className="flex items-center gap-3">{m.avatar_url&&<img className="h-12 w-12 rounded-full object-cover" src={m.avatar_url} alt={`Ảnh ${m.full_name}`}/>}
    <div className="min-w-0 break-words"><h2 className="font-semibold">{m.full_name||'Chưa có tên'}</h2><p className="text-sm text-muted-foreground">Mã thẻ: {m.member_card_id??'Chưa cấp'}</p></div></div>
   <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Số điện thoại</dt><dd>{m.phone??'Chưa có'}</dd></div><div><dt className="text-muted-foreground">CCCD</dt><dd>{m.cccd??'Chưa có'}</dd></div></dl>
   <ReceptionProfilePanel clubId={club} memberId={m.id} onUnavailable={unavailable} onCurrent={p=>setHits(rows=>rows?.map(hit=>hit.id===p.member_id&&hit.club_id===p.club_id?{...hit,full_name:p.full_name??'',phone:p.phone,cccd:p.cccd}:hit)??null)}/>
   <ReceptionPortraitPanel clubId={club} memberId={m.id} name={m.full_name} onUnavailable={unavailable} onCurrent={url=>{if(url)setHits(rows=>rows?.map(hit=>hit.id===m.id&&hit.club_id===club?{...hit,avatar_url:url}:hit)??null);}}/>
   <MemberHandoffPanel clubId={club} memberId={m.id} onUnavailable={unavailable}/>
   <ReceptionMemberCardPanel clubId={club} memberId={m.id} onUnavailable={unavailable} onCurrent={p=>setHits(rows=>rows?.map(hit=>hit.id===p.member_id&&hit.club_id===p.club_id?{...hit,full_name:p.full_name??'',member_card_id:p.member_card_id,phone:p.phone,cccd:p.cccd}:hit)??null)}/>
  </article>)}
 </section></>;
}
