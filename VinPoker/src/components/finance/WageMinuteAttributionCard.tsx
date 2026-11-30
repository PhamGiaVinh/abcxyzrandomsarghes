import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {parseWageMinuteAttribution} from '@/lib/wageMinuteAttribution';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {formatVND,formatDateTime} from '@/lib/format';
import {Button} from '@/components/ui/button';
type Props={clubId:string;from:string;to:string;actorId:string;epoch:number;canCapture?:boolean};
export function WageMinuteAttributionCard(props:Props){
 return <WageMinuteAttributionScoped key={JSON.stringify([props.clubId,props.from,props.to,props.actorId,props.epoch,props.canCapture??true])} {...props}/>;
}
function WageMinuteAttributionScoped({clubId,from,to,actorId,epoch,canCapture=true}:Props){
 const client=useSupabaseClient(),qc=useQueryClient(),alive=useRef(true);
 const intent=useRef<{id:string;expected:number}|null>(null);
 const [busy,setBusy]=useState(false),[unresolved,setUnresolved]=useState(false),[captureError,setCaptureError]=useState(false);
 const key=['finance','wageMinutes',clubId,from,to,actorId,epoch];
 const query=useQuery({queryKey:key,enabled:!!actorId,retry:false,refetchInterval:5000,
  queryFn:async({signal})=>{
   const {data,error}=await observeTrackerContextRead(client.rpc('finance_get_wage_allocation_v1' as never,
    {p_club_id:clubId,p_from:from,p_to:to}as never).abortSignal(signal));
   if(error)throw error;return data===null?null:parseWageMinuteAttribution(data,clubId,from,to);
  }});
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const capture=async()=>{
  if(busy||!canCapture)return;
  intent.current??={id:crypto.randomUUID(),expected:query.data?.revision??0};
  const current=intent.current;setBusy(true);setCaptureError(false);
  try{
   const {data,error}=await client.rpc('finance_capture_wage_allocation_v1' as never,
    {p_club_id:clubId,p_from:from,p_to:to,p_expected_revision:current.expected,p_request_id:current.id}as never);
   if(error){
    if(['40001','42501','22023'].includes(error.code)){intent.current=null;if(alive.current)setUnresolved(false);}
    throw error;
   }
   const ack=data as unknown as Record<string,unknown>|null;
   const saved=parseWageMinuteAttribution({...ack,source_current:false},clubId,from,to);
   if(saved.revision!==current.expected+1)throw Error('WAGE_CAPTURE_UNVERIFIED');
   intent.current=null;if(!alive.current)return;setUnresolved(false);
   // The receipt confirms capture only. Read the saved report and current source
   // from the server before presenting any allocation as verified.
   await qc.cancelQueries({queryKey:key,exact:true});await query.refetch();
  }catch{
   if(!alive.current)return;setCaptureError(true);setUnresolved(intent.current!==null);
   // Revoke/stale responses must also revalidate any formerly visible values.
   if(intent.current===null)await query.refetch();
  }finally{if(alive.current)setBusy(false);}
 };
 const data=actorId&&!query.error&&!query.isPaused?query.data:undefined;
 const blocked=!!query.error||query.isPaused;
 return <section aria-label="Phân bổ chi phí nhân sự" data-wage-revision={data?.revision}
  data-wage-source-current={data?String(data.source_current):undefined}
  className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#121c17] p-4 text-white">
  <h2 className="text-base font-semibold">Phân bổ chi phí nhân sự</h2>
  <p className="text-sm text-[#9fb1a6]">Đã nằm trong chi phí lương, không cộng thêm. Số tiền nhân viên nhận giữ nguyên.</p>
  {blocked?<div role="alert" className="space-y-2"><p>Chưa xác minh được phân bổ. Không thể kết luận là không phát sinh.</p>
   <Button variant="outline" onClick={()=>void query.refetch()}>Thử đọc lại phân bổ</Button></div>
   :query.isPending?<p role="status">Đang đọc bản phân bổ đã lưu…</p>
   :<>
    {data?<>
     {!data.source_current&&<p role="alert" className="text-sm text-amber-200">Nguồn đã thay đổi. Đây là bản đã lưu; cần xác minh bản mới trước khi dùng số phân bổ hiện tại.</p>}
     <p>Chi phí nguồn: <strong>{formatVND(data.totals.source_cost_vnd)}</strong></p>
     {data.source_count===0?<p>Không có chi phí đã ghi nhận trong kỳ.</p>:<dl className="space-y-2">
      {data.groups.map(g=><div key={g.tournament_id??'unallocated'} className="flex flex-wrap justify-between gap-2 rounded-xl border border-white/10 p-3">
       <dt className="min-w-0 break-words">{g.name}</dt><dd className="font-semibold tabular-nums">{formatVND(g.amount_vnd)}</dd>
      </div>)}
     </dl>}
     <p className="text-xs text-[#9fb1a6]">Bản {data.revision} · Đã lưu {formatDateTime(data.captured_at)}. Thiếu bằng chứng làm việc theo giải được giữ ở “Chưa phân bổ”.</p>
    </>:<p>Chưa có bản phân bổ được xác minh cho kỳ này.</p>}
    {captureError&&<p role="alert" className="text-sm text-amber-200">Chưa xác nhận được yêu cầu. Kiểm tra lại trước khi tạo bản khác.</p>}
    {canCapture&&(unresolved||!data||!data.source_current)?<Button disabled={busy||query.isFetching} onClick={()=>void capture()}>
     {busy?'Đang xác minh…':unresolved?'Kiểm tra lại yêu cầu':data?'Xác minh bản mới':'Xác minh phân bổ'}</Button>
     :<Button variant="outline" disabled={busy||query.isFetching} onClick={()=>void query.refetch()}>Đọc lại phân bổ</Button>}
   </>}
 </section>;
}
