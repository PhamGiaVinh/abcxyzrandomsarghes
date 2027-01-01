import {useCallback,useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {crmJournalKey,loadPlayerCrm,resolveCrmMerge,readCrmJournal,saveCrmJournal,type CrmIntent,type CrmReport} from '@/lib/playerCrm';

export default function PlayerAttendanceReport(){
 const {user,session}=useAuth(),[params,setParams]=useSearchParams(),club=params.get('club');
 if(!user)return <p>Đăng nhập để xem tham dự.</p>;
 return <AttendanceSession key={`${user.id}:${sessionReadEpoch(session)}:${club}`} actor={user.id} club={club}
  selectClub={id=>setParams({view:'attendance',...(id?{club:id}:{})})}/>;
}
function AttendanceSession({actor,club,selectClub}:{actor:string;club:string|null;selectClub:(id:string)=>void}){
 const [query,setQuery]=useState(''),[offset,setOffset]=useState(0),[attempt,setAttempt]=useState(0);
 const [state,setState]=useState<{key:string;data:CrmReport}|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 const [source,setSource]=useState(''),[target,setTarget]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState('');
 const loadJournal=useCallback(()=>{try{return{row:club?readCrmJournal(localStorage,actor,club):null,error:false};}catch{return{row:null,error:true};}},[actor,club]);
 const [journal,setJournal]=useState(loadJournal);
 const alive=useRef(false),authorized=useRef(false),flight=useRef<AbortController|null>(null),read=useRef<AbortController|null>(null),generation=useRef(0);
 const key=JSON.stringify([club,query,offset,attempt]),data=state?.key===key?state.data:null;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;authorized.current=false;flight.current?.abort();};},[]);
 useEffect(()=>{
  authorized.current=false;let current=true;
  const invalidate=()=>{generation.current++;read.current?.abort();read.current=null;authorized.current=false;setState(null);};
  const load=async()=>{
   if(!current||document.hidden||read.current||flight.current)return;
   const controller=new AbortController(),epoch=++generation.current;read.current=controller;
   try{const result=await observeTrackerContextRead(loadPlayerCrm(club,query,offset,controller.signal));
    if(!current||epoch!==generation.current)return;authorized.current=true;setError(false);setState({key,data:result});
   }catch{if(current&&epoch===generation.current){authorized.current=false;setState(null);setNotice('');setError(true);}}
   finally{controller.abort();if(read.current===controller)read.current=null;}
  };
  const refresh=()=>{invalidate();void load();},visibility=()=>{if(document.hidden){invalidate();setNotice('');}else refresh();};
  const timer=window.setTimeout(()=>void load(),250),poll=window.setInterval(()=>void load(),2000);
  document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',refresh);
  return()=>{current=false;invalidate();clearTimeout(timer);clearInterval(poll);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',refresh);};
 },[club,query,offset,key]);
 useEffect(()=>{const change=(e:StorageEvent)=>{if(e.key===null||e.key===(club?crmJournalKey(actor,club):''))setJournal(loadJournal());};window.addEventListener('storage',change);return()=>window.removeEventListener('storage',change);},[actor,club,loadJournal]);
 const pending=journal.row?.state==='pending';
 const sourcePerson=data?.people.find(p=>p.person_key===source),targetPerson=data?.people.find(p=>p.person_key===target);
 const canMerge=!!club&&!!data&&!!sourcePerson&&!!targetPerson&&source!==target&&reason.trim().length>=3&&confirmed&&!journal.error&&!busy;
 const run=async(action:'merge'|'read'|'cancel')=>{
  if(!club||!data||!authorized.current||flight.current||journal.error||(!pending&&(action!=='merge'||!canMerge)))return;
  if(!navigator.locks){setNotice('Trình duyệt chưa hỗ trợ giữ yêu cầu giữa các tab. Chưa thể gộp hồ sơ.');return;}
  const controller=new AbortController();flight.current=controller;setBusy(true);setNotice('');generation.current++;read.current?.abort();read.current=null;
  let deadline:ReturnType<typeof setTimeout>|undefined,dispatched=false;
  try{
   const intent=await navigator.locks.request(crmJournalKey(actor,club),()=>{
    if(!alive.current||!authorized.current)throw Error('scope_changed');
    const old=readCrmJournal(localStorage,actor,club);
    if(old?.state==='pending'){if(!pending)throw Error('pending_changed');return old.intent;}
    if(pending||action!=='merge'||!sourcePerson||!targetPerson)throw Error('missing_intent');
    const next:CrmIntent={actorId:actor,requestId:crypto.randomUUID(),payload:{club_id:club,source_key:source,target_key:target,
     source_hash:sourcePerson.identity_hash,target_hash:targetPerson.identity_hash,reason:reason.trim()}};
    saveCrmJournal(localStorage,next,'pending');return next;
   });
   if(!alive.current||!authorized.current)return;setJournal(loadJournal());dispatched=true;
   const result=await Promise.race([resolveCrmMerge(intent,action,controller.signal),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>{controller.abort();reject(Error('unknown'));},15000);})]);
   if(!alive.current||!authorized.current)return;
   if(result.status==='denied'){authorized.current=false;setState(null);setNotice('');setError(true);return;}
   if(result.status==='unknown'){setNotice('Chưa xác minh được kết quả. Giữ nguyên yêu cầu và kiểm tra lại.');return;}
   if(result.status==='not_found'){setNotice('Server chưa có chứng từ cho yêu cầu này. Có thể gửi lại cùng yêu cầu hoặc đóng yêu cầu chưa ghi.');return;}
   saveCrmJournal(localStorage,intent,'settled');setJournal(loadJournal());setSource('');setTarget('');setReason('');setConfirmed(false);
   setNotice(result.status==='merged'?`Đã gộp hồ sơ · chứng từ ${result.mergeId}`:result.status==='cancelled'?'Đã đóng yêu cầu chưa ghi.':'Hồ sơ đã thay đổi. Tải lại và xác minh trước khi gộp.');
   setAttempt(n=>n+1);
  }catch{if(alive.current)setNotice(dispatched?'Chưa xác minh được kết quả. Giữ nguyên yêu cầu và kiểm tra lại.':'Chưa gửi yêu cầu gộp. Kiểm tra quyền và yêu cầu đã lưu rồi thử lại.');}
  finally{clearTimeout(deadline);if(flight.current===controller)flight.current=null;if(alive.current){setJournal(loadJournal());setBusy(false);}}
 };
 return <main className="space-y-5">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="font-display text-2xl">Tham dự & hồ sơ người chơi</h1><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Entry được tính đã chơi ngay khi Floor xác nhận người chơi đã nhận ghế, kể cả trước hand đầu tiên. Đăng ký và thanh toán được theo dõi riêng.</p></div><Button variant="outline" disabled={busy} onClick={()=>setAttempt(n=>n+1)}>Tải lại tham dự</Button></div>
  <label className="block max-w-md space-y-1 text-sm"><span>CLB</span><select className="h-11 w-full rounded-md border border-input bg-background px-3" value={club??''} disabled={busy} onChange={e=>selectClub(e.target.value)}><option value="">Chọn CLB</option>{state?.data.clubs.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
  {error?<p role="alert">Chưa xác minh được quyền hoặc dữ liệu tham dự. Hãy tải lại trước khi thao tác.</p>:!data?<p role="status">Đang tải tham dự…</p>:!club?<p>{data.clubs.length?'Chọn CLB để xem tham dự.':'Không có CLB thuộc quyền quản lý.'}</p>:<>
   <section className="space-y-3" aria-labelledby="crm-totals"><h2 id="crm-totals" className="font-semibold">Tổng tham dự trong CLB</h2><p className="text-sm text-muted-foreground">Tổng toàn CLB, không đổi theo từ khóa tìm kiếm. Lịch sử đã nhận ghế vẫn được giữ khi bust hoặc hoàn tiền.</p>
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{([['played_people','Người đã chơi'],['played_parents','Giải cha đã chơi'],['played_flights','Flight đã chơi'],['played_entries','Entries đã chơi']] as const).map(([k,label])=><div className="rounded-lg border bg-card p-4" key={k}><dt className="text-sm text-muted-foreground">{label}</dt><dd data-testid={`crm-${k}`} className="mt-2 font-mono text-2xl">{data.totals?.[k].toLocaleString('vi-VN')}</dd></div>)}</dl>
    <p className="text-sm">{data.totals?.registered_count.toLocaleString('vi-VN')} đăng ký · {data.totals?.unconfirmed_entries.toLocaleString('vi-VN')} entries chưa có xác nhận nhận ghế. Thiếu chứng từ lịch sử không có nghĩa là người chơi chưa từng tham dự.</p>
   </section>
   <label className="block max-w-md space-y-1 text-sm"><span>Tìm hồ sơ hoặc tên khác</span><Input value={query} maxLength={100} disabled={busy} onChange={e=>{setQuery(e.target.value);setOffset(0);setSource('');setTarget('');setConfirmed(false);}}/></label>
   <div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><caption className="p-3 text-left">{data.total_count} hồ sơ · số tham dự do server xác nhận</caption><thead className="bg-muted/40"><tr>{['Người chơi / tên khác','Đăng ký','Giải cha','Flight','Entries đã chơi','Thiếu xác nhận'].map(c=><th scope="col" key={c} className="p-3">{c}</th>)}</tr></thead><tbody>{data.people.map(p=><tr key={p.person_key} className="border-t"><th scope="row" className="p-3 font-normal"><strong>{p.display_name}</strong><ul className="mt-1 text-xs text-muted-foreground">{p.aliases.map(a=><li key={a.key}>{a.name} · {a.key.startsWith('member:')?'Hồ sơ CLB':'Tài khoản'} {a.key.slice(-8)}</li>)}</ul></th>{(['registered_count','played_parents','played_flights','played_entries','unconfirmed_entries'] as const).map(k=><td key={k} className="p-3 font-mono">{p[k].toLocaleString('vi-VN')}</td>)}</tr>)}</tbody></table></div>
   {!data.people.length&&<p>Không có hồ sơ phù hợp.</p>}
   <div className="flex items-center gap-3"><Button variant="outline" disabled={busy||offset===0} onClick={()=>{setOffset(n=>Math.max(0,n-25));setSource('');setTarget('');setConfirmed(false);}}>Trang trước</Button><span>Trang {Math.floor(offset/25)+1}</span><Button variant="outline" disabled={busy||offset+25>=data.total_count} onClick={()=>{setOffset(n=>n+25);setSource('');setTarget('');setConfirmed(false);}}>Trang sau</Button></div>
   <section className="space-y-3 rounded-lg border bg-card p-4" aria-labelledby="crm-merge"><h2 id="crm-merge" className="text-lg font-semibold">Gộp hồ sơ cùng một người</h2><p className="text-sm text-muted-foreground">Chỉ gộp sau khi xác minh danh tính. Chọn hai hồ sơ trên trang hiện tại. Chứng từ gộp được lưu; lịch sử đăng ký, tiền và tham dự giữ nguyên.</p>
    {journal.error&&<p role="alert">Không đọc được yêu cầu đã lưu. Chưa thể tạo yêu cầu gộp mới.</p>}
    {pending?<div className="space-y-2"><p>Đang giữ yêu cầu gộp trước. Không tạo yêu cầu bằng mã mới.</p><div className="flex flex-wrap gap-2">{([['read','Kiểm tra yêu cầu gộp đang chờ'],['merge','Gửi lại cùng yêu cầu gộp'],['cancel','Đóng yêu cầu gộp chưa ghi']] as const).map(([action,label])=><Button key={action} variant="outline" disabled={busy||journal.error} onClick={()=>void run(action)}>{label}</Button>)}</div></div>:<>
     <div className="grid gap-3 sm:grid-cols-2">{([['Hồ sơ cần gộp',source,setSource],['Hồ sơ giữ tên hiển thị',target,setTarget]] as const).map(([label,value,change])=><label key={label} className="space-y-1 text-sm"><span>{label}</span><select aria-label={label} className="h-11 w-full rounded-md border border-input bg-background px-3" disabled={busy||journal.error} value={value} onChange={e=>{change(e.target.value);setConfirmed(false);}}><option value="">Chọn hồ sơ</option>{data.people.map(p=><option key={p.person_key} value={p.person_key}>{p.display_name} · {p.person_key.slice(-8)}</option>)}</select></label>)}</div>
     <label className="block space-y-1 text-sm"><span>Lý do gộp hồ sơ</span><Input maxLength={500} value={reason} disabled={busy||journal.error} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
     <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" disabled={busy||journal.error} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>Tôi đã xác minh hai hồ sơ là cùng một người và đồng ý giữ tên của hồ sơ đích.</span></label>
     <p className="text-xs text-muted-foreground">Chọn hai hồ sơ khác nhau, nhập lý do tối thiểu 3 ký tự và xác nhận danh tính để tiếp tục.</p><Button disabled={!canMerge} onClick={()=>void run('merge')}>Gộp hai hồ sơ</Button>
    </>}
   </section>
   {data.merges.length>0&&<section className="space-y-2"><h2 className="font-semibold">Chứng từ gộp gần đây</h2><ul className="space-y-2 text-sm">{data.merges.map(m=><li className="rounded-md border p-3" key={m.id}>{m.source_name} → {m.target_name}<p className="text-muted-foreground">{m.reason} · {new Date(m.created_at).toLocaleString('vi-VN')} · {m.id.slice(0,8)}</p></li>)}</ul></section>}
   <p className="text-xs text-muted-foreground">Dữ liệu lúc {new Date(data.as_of).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p>
  </>}
  {notice&&<p role="status">{notice}</p>}
 </main>;
}
