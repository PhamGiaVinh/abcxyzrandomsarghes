import {useQuery} from '@tanstack/react-query';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {parseWageMinuteAttribution} from '@/lib/wageMinuteAttribution';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {formatVND,formatDateTime} from '@/lib/format';
import {Button} from '@/components/ui/button';
type Props={clubId:string;from:string;to:string;actorId:string;epoch:number};
export function WageMinuteAttributionCard(props:Props){
 return <WageMinuteAttributionScoped key={JSON.stringify([props.clubId,props.from,props.to,props.actorId,props.epoch])} {...props}/>;
}
function WageMinuteAttributionScoped({clubId,from,to,actorId,epoch}:Props){
 const client=useSupabaseClient();
 const key=['finance','wageMinutes',clubId,from,to,actorId,epoch];
 const query=useQuery({queryKey:key,enabled:!!actorId,retry:false,refetchInterval:5000,
  queryFn:async({signal})=>{
   const {data,error}=await observeTrackerContextRead(client.rpc('finance_get_wage_allocation_v1' as never,
    {p_club_id:clubId,p_from:from,p_to:to}as never).abortSignal(signal));
   if(error)throw error;return data===null?null:parseWageMinuteAttribution(data,clubId,from,to);
  }});
 const data=actorId&&!query.error&&!query.isPaused?query.data:undefined;
 const blocked=!!query.error||query.isPaused;
 return <section aria-label="Phân bổ chi phí nhân sự" data-wage-revision={data?.revision}
  data-wage-source-current={data?String(data.source_current):undefined}
  className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#121c17] p-4 text-white">
  <h2 className="text-base font-semibold">Phân bổ chi phí nhân sự</h2>
  <p className="text-xs text-[#9fb1a6]">Kỳ {new Date(from).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',month:'2-digit',year:'numeric'})} · Bản đã lưu, chỉ xem.</p>
  <p className="text-sm text-[#9fb1a6]">Đã nằm trong chi phí lương, không cộng thêm. Số tiền nhân viên nhận giữ nguyên.</p>
  {blocked?<div role="alert" className="space-y-2"><p>Chưa xác minh được phân bổ. Không thể kết luận là không phát sinh.</p>
   <Button variant="outline" className="min-h-11 min-w-11" onClick={()=>void query.refetch()}>Thử đọc lại phân bổ</Button></div>
   :query.isPending?<p role="status">Đang đọc bản phân bổ đã lưu…</p>
   :<>
    {data?<>
     {!data.source_current&&<p role="alert" className="text-sm text-amber-200">Nguồn đã thay đổi. Đây là bản đã lưu; cần xác minh bản mới trước khi dùng số phân bổ hiện tại.</p>}
     <p>{data.source_current?'Chi phí nguồn':'Chi phí nguồn của bản đã lưu'}: <strong>{formatVND(data.totals.source_cost_vnd)}</strong></p>
     {data.source_count===0?(data.source_current?<p>Không có chi phí đã ghi nhận trong kỳ.</p>:<p>Chưa xác minh chi phí hiện tại của kỳ này.</p>):<dl className="space-y-2">
      {data.groups.map(g=><div key={g.tournament_id??'unallocated'} className="flex flex-wrap justify-between gap-2 rounded-xl border border-white/10 p-3">
       <dt className="min-w-0 break-words">{g.name}</dt><dd className="font-semibold tabular-nums">{formatVND(g.amount_vnd)}</dd>
      </div>)}
     </dl>}
     <p className="text-xs text-[#9fb1a6]">Bản {data.revision} · Đã lưu {formatDateTime(data.captured_at)}. Thiếu bằng chứng làm việc theo giải được giữ ở “Chưa phân bổ”.</p>
    </>:<p>Chưa có bản phân bổ được xác minh cho kỳ này.</p>}
    <Button variant="outline" className="min-h-11 min-w-11" disabled={query.isFetching} onClick={()=>void query.refetch()}>Đọc lại phân bổ</Button>
   </>}
 </section>;
}
