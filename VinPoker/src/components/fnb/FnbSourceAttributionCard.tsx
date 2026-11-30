import {useEffect} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {parseFnbSourceAttribution} from '@/lib/fnbSourceAttribution';
import {formatVND,formatDateTime} from '@/lib/format';
import {Button} from '@/components/ui/button';

export function FnbSourceAttributionCard({clubId,from,to}:{clubId:string;from:string;to:string}){
 const {user,session,loading:authLoading}=useAuth(),actor=authLoading?undefined:user?.id;
 const epoch=sessionReadEpoch(session),qc=useQueryClient();
 const key=['fnb','sourceAttribution',clubId,from,to,actor,epoch];
 const query=useQuery({queryKey:key,enabled:!!actor,retry:false,refetchInterval:5000,
  queryFn:async({signal})=>{
   const {data,error}=await observeTrackerContextRead(supabase.rpc('fnb_get_source_attribution_v1' as never,
    {p_club_id:clubId,p_from:from,p_to:to} as never).abortSignal(signal));
   if(error)throw error;return parseFnbSourceAttribution(data,clubId,from,to);
  }});
 useEffect(()=>{
  if(!actor)return;
  const sourceKey=['fnb','sourceAttribution',clubId,from,to,actor,epoch];
  const reportKey=['fnb','report',clubId,from,to,actor,epoch];
  let alive=true;const refresh=()=>{
   // Cancel an earlier read before accepting the committed notification's state.
   void Promise.all([qc.cancelQueries({queryKey:sourceKey,exact:true}),qc.cancelQueries({queryKey:reportKey,exact:true})]).then(()=>{
    if(!alive)return;
    void qc.invalidateQueries({queryKey:sourceKey,exact:true});
    void qc.invalidateQueries({queryKey:reportKey,exact:true});
   });
  };
  const channel=supabase.channel(`fnb-source:${clubId}:${actor}:${epoch}`)
   // Payment, shipping and cancellation update this published lifecycle row.
   // The audit table is not published; binding it rejects CDC registration.
   .on('postgres_changes',{event:'*',schema:'public',table:'fnb_orders',filter:`club_id=eq.${clubId}`},refresh)
   .subscribe();
  return()=>{alive=false;void supabase.removeChannel(channel);};
 },[actor,clubId,epoch,from,to,qc]);
 const data=actor&&!query.error&&!query.isPaused?query.data:undefined;
 return <section aria-label="F&B theo nguồn giải" className="space-y-3 rounded-xl border border-border bg-card p-4"
  data-source-revision={data?.source_revision}>
  <h3 className="font-semibold">F&B theo giải · nguồn giữ từ lúc tạo đơn</h3>
  <p className="text-sm text-muted-foreground">Các khoản này đã nằm trong báo cáo F&B, không cộng thêm lần nữa.</p>
  {query.error||query.isPaused?<div role="alert" className="space-y-2 text-sm"><p>Chưa xác minh được phân bổ. Không thể kết luận là không phát sinh.</p>
   <Button variant="outline" onClick={()=>void query.refetch()}>Tải lại phân bổ F&B</Button></div>
   :!data?<p role="status" className="text-sm text-muted-foreground">Đang kiểm tra nguồn giải…</p>:<>
    {!data.has_activity?<p>Không phát sinh trong kỳ.</p>:<>
     <p className="text-sm">Doanh thu sau hoàn: <strong>{formatVND(data.totals.revenue)}</strong> · Đóng góp sau món tặng: <strong>{formatVND(data.totals.contribution)}</strong></p>
     {data.totals.revenue===0&&<p className="text-sm text-muted-foreground">Doanh thu ròng bằng 0; vẫn có chứng từ trong kỳ.</p>}
     <div className="space-y-2">{data.groups.map(g=><div key={g.tournament_id??'unallocated'} className="rounded-lg border border-border p-3 text-sm">
      <p className="break-words font-semibold">{g.name}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
       <dt className="text-muted-foreground">Doanh thu sau hoàn</dt><dd className="text-right tabular-nums">{formatVND(g.revenue)}</dd>
       <dt className="text-muted-foreground">Giá vốn</dt><dd className="text-right tabular-nums">{formatVND(g.cogs)}</dd>
       <dt className="text-muted-foreground">Chi phí món tặng</dt><dd className="text-right tabular-nums">{formatVND(g.comp_cogs)}</dd>
       <dt>Đóng góp sau món tặng</dt><dd className="text-right font-semibold tabular-nums">{formatVND(g.contribution)}</dd>
      </dl>
     </div>)}</div>
    </>}
    <p className="text-xs text-muted-foreground">Đơn chưa có nguồn giải được giữ ở “Chưa phân bổ”. Chưa xác minh được liên kết Series.</p>
    <p className="text-xs text-muted-foreground">Đã kiểm tra {formatDateTime(data.as_of)}</p>
   </>}
 </section>;
}
