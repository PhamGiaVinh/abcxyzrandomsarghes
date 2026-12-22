import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import type {createFloorTableControlV3Client} from '@/lib/floorTableControlV3';
import {sameArrivalPayload,arrivalJournalKey,parseEntryArrival,parseArrivalResolution,readArrivalJournal,saveArrivalJournal,
 type EntryArrival,type EntryArrivalIntent,type EntryArrivalPayload} from '@/lib/floorEntryArrivalIntent';

type Props={moveOpen?:boolean;actorId:string;clubId:string;payload:EntryArrivalPayload;
 client:Pick<ReturnType<typeof createFloorTableControlV3Client>,'getEntryArrival'|'resolveEntryArrival'>};
export function FloorSeatArrivalPanel(p:Props){
 return <ArrivalSession key={JSON.stringify([p.actorId,p.clubId,p.payload])} {...p}/>;
}
function ArrivalSession({moveOpen=false,actorId,clubId,payload,client}:Props){
 const {tournament_id:tour,entry_id:entry,player_id:player}=payload;
 const key=arrivalJournalKey(actorId,payload.tournament_id,payload.entry_id);
 const loadJournal=useCallback(()=>{try{return{row:readArrivalJournal(localStorage,actorId,{tournament_id:tour,entry_id:entry,player_id:player}),error:false};}
  catch{return{row:null,error:true};}},[actorId,tour,entry,player]);
 const [journal,setJournal]=useState(loadJournal),[proof,setProof]=useState<EntryArrival|null>(null);
 const [staleSeat,setStaleSeat]=useState(false);
 const [readError,setReadError]=useState(false),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const alive=useRef(false),authorized=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null);
 const readController=useRef<AbortController|null>(null),reload=useRef<(()=>void)|null>(null);
 const moveActive=useRef(moveOpen);
 // Keep the arrival journal and any in-flight write alive while the move dialog owns the seat.
 useLayoutEffect(()=>{
  const wasOpen=moveActive.current;
  moveActive.current=moveOpen;
  if(wasOpen&&!moveOpen&&!flight.current)reload.current?.();
 },[moveOpen]);
 useEffect(()=>{
  alive.current=true;
  const stopRead=()=>{generation.current++;readController.current?.abort();readController.current=null;};
  const load=async()=>{
   if(moveActive.current||!alive.current||document.hidden||flight.current||readController.current)return;
   const controller=new AbortController(),revision=++generation.current;readController.current=controller;
   try{
    const response=await observeTrackerContextRead(client.getEntryArrival(tour,entry,controller.signal));
    if(!alive.current||revision!==generation.current)return;
    if(!response.ok)throw Error('unverified');const result=parseEntryArrival(response.data,clubId,{tournament_id:tour,entry_id:entry,player_id:player});
    authorized.current=true;setReady(true);setReadError(false);setProof(result.attendance);
   }catch{if(alive.current&&revision===generation.current){authorized.current=false;setReady(false);setReadError(true);setProof(null);}}
   finally{controller.abort();if(readController.current===controller)readController.current=null;}
  };
  const refresh=()=>{stopRead();authorized.current=false;setReady(false);setProof(null);void load();};
  reload.current=refresh;void load();const timer=window.setInterval(()=>void load(),2000);
  const visibility=()=>{if(document.hidden){stopRead();
   authorized.current=false;setReady(false);setProof(null);}else refresh();};
  const storage=(event:StorageEvent)=>{if(event.key===null||event.key===key)setJournal(loadJournal());};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',refresh);window.addEventListener('storage',storage);
  return()=>{alive.current=false;authorized.current=false;stopRead();flight.current?.abort();
   reload.current=null;window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
   window.removeEventListener('focus',refresh);window.removeEventListener('storage',storage);};
 },[client,clubId,key,tour,entry,player,loadJournal]);
 const run=async(action:'confirm'|'read'|'cancel')=>{
  if(moveActive.current||flight.current||!authorized.current||journal.error||staleSeat)return;
  if(!navigator.locks){setNotice('Trình duyệt chưa hỗ trợ giữ yêu cầu giữa các tab. Chưa thể xác nhận.');return;}
  const controller=new AbortController();flight.current=controller;setBusy(true);setNotice('');
  generation.current++;readController.current?.abort();readController.current=null;
  let deadline:ReturnType<typeof setTimeout>|undefined;
  let dispatched=false,revalidate=false;
  try{
   const intent=await navigator.locks.request(key,()=>{
    if(!alive.current||!authorized.current)throw Error('scope_changed');
    const current=readArrivalJournal(localStorage,actorId,payload);
    if(current?.state==='pending')return current.intent;
    if(action!=='confirm')throw Error('missing_intent');
    const next:EntryArrivalIntent={actorId,requestId:crypto.randomUUID(),payload};saveArrivalJournal(localStorage,next,'pending');return next;
   });
   if(!alive.current||!authorized.current)return;setJournal(loadJournal());dispatched=true;
   const response=await Promise.race([client.resolveEntryArrival(intent,action,controller.signal),new Promise<never>((_,reject)=>{
    deadline=setTimeout(()=>{controller.abort();reject(Error('outcome_unknown'));},15000);
   })]);
   if(!alive.current||!authorized.current)return;
   const result=response.ok?parseArrivalResolution(intent,clubId,response.data):{status:'unknown' as const};
   if(result.status==='denied'){authorized.current=false;setReady(false);setProof(null);setReadError(true);return;}
   if(result.status==='unknown'){setNotice('Chưa xác minh được kết quả. Giữ nguyên yêu cầu, không xác nhận bằng mã mới.');return;}
   if(result.status==='not_found'){setNotice('Server chưa có chứng từ cho yêu cầu này. Có thể gửi lại cùng yêu cầu hoặc đóng yêu cầu chưa ghi.');return;}
   saveArrivalJournal(localStorage,intent,'settled');setJournal(loadJournal());
   if(result.status==='confirmed'){setProof(result.attendance);setNotice('');}
   else{
    // A receipt lookup cannot prove the seat is current. A new payload remounts this panel.
    if(result.status==='rejected'&&result.error==='seat_context_changed'&&sameArrivalPayload(intent.payload,payload))setStaleSeat(true);
    setNotice(result.status==='cancelled'?'Đã đóng yêu cầu chưa ghi.': 'Ghế hoặc phiên bàn đã thay đổi. Tải lại danh sách rồi kiểm tra đúng người chơi.');revalidate=true;
   }
  }catch{if(alive.current)setNotice(dispatched?'Chưa xác minh được kết quả. Giữ nguyên yêu cầu và kiểm tra lại.':
   'Chưa gửi xác nhận. Kiểm tra quyền và yêu cầu đã lưu rồi thử lại.');}
  finally{clearTimeout(deadline);if(flight.current===controller)flight.current=null;if(alive.current){setJournal(loadJournal());setBusy(false);if(revalidate)reload.current?.();}}
 };
 const pending=journal.row?.state==='pending',locked=staleSeat||moveOpen||busy||!ready||journal.error;
 return <section className="space-y-2 rounded-lg border border-border p-3 text-sm" aria-label="Xác nhận nhận ghế">
  {proof&&ready&&<p role="status" data-testid="floor-entry-arrival-confirmed" data-entry-id={proof.entry_id} data-arrival-id={proof.id}>
   Đã xác nhận nhận ghế · {new Date(proof.confirmed_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}. Đã ghi nhận tham dự.</p>}
  {readError&&<p role="alert">Chưa xác minh được quyền hoặc xác nhận nhận ghế. Hãy tải lại trước khi thao tác.</p>}
  {journal.error&&<p role="alert">Không đọc được yêu cầu đã lưu. Chưa thể tạo xác nhận mới.</p>}
  {!proof&&!pending&&<><p>Chỉ xác nhận khi người chơi đã thực sự vào chỗ. Entry được tính đã chơi ngay từ mốc này.</p>
   <Button type="button" className="min-h-12 w-full" disabled={locked} onClick={()=>void run('confirm')}>Xác nhận đã nhận ghế</Button></>}
  {pending&&<div className="space-y-2"><p>Đang giữ yêu cầu trước. Không tạo xác nhận bằng mã mới.</p>
   <Button type="button" variant="outline" className="min-h-12 w-full" disabled={locked} onClick={()=>void run('read')}>Kiểm tra xác nhận đang chờ</Button>
   <Button type="button" variant="outline" className="min-h-12 w-full" disabled={locked} onClick={()=>void run('confirm')}>Gửi lại cùng yêu cầu xác nhận</Button>
   <Button type="button" variant="outline" className="min-h-12 w-full" disabled={locked} onClick={()=>void run('cancel')}>Đóng yêu cầu chưa ghi</Button></div>}
  {notice&&<p role="status">{notice}</p>}
  <Button type="button" variant="ghost" className="min-h-11" disabled={busy} onClick={()=>reload.current?.()}>Tải lại xác nhận nhận ghế</Button>
 </section>;
}
