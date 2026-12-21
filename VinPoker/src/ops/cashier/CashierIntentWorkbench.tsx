import {useEffect,useState} from 'react';
import {z} from 'zod';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {buyinIntentReceipt} from '@/components/tournament/buyinIntentContract';
import {formatVND} from '@/lib/format';
import {Button} from '@/components/ui/button';

const count=z.number().int().nonnegative().refine(Number.isSafeInteger);
const stamp=z.string().refine(s=>Number.isFinite(Date.parse(s)));
const listSchema=z.object({ok:z.literal(true),workflow:z.literal('v04_intent_worklist_v2'),
 club_id:z.string().uuid(),tournament_id:z.string().uuid(),updated_at:stamp,enabled:z.boolean(),page:count,limit:count,
 counts:z.object({active:count,committed:count,cancelled:count,total:count}),
 rows:z.array(z.object({player_name:z.string().min(1),member_card_id:z.string().nullable(),phone:z.string().nullable(),
  created_at:stamp,receipt:buyinIntentReceipt})),
}).refine(v=>v.counts.active+v.counts.committed+v.counts.cancelled===v.counts.total);
type List=z.infer<typeof listSchema>;
const buckets={active:'Đang chờ',committed:'Đã tạo buy-in',cancelled:'Đã hủy',all:'Tất cả'} as const;
type Bucket=keyof typeof buckets;
type Props={clubId:string;tournamentId:string;refreshToken?:number};
export default function CashierIntentWorkbench({clubId,tournamentId,refreshToken=0}:Props){
 const client=useSupabaseClient();
 const [expanded,setExpanded]=useState(false),[query,setQuery]=useState(''),[bucket,setBucket]=useState<Bucket>('active');
 const [page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[data,setData]=useState<List|null>(null);
 const [loading,setLoading]=useState(false),[failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!expanded)return;
  let live=true,version=0,controller:AbortController|undefined;
  const load=async()=>{
   const run=++version;controller?.abort();controller=new AbortController();
   setLoading(true);setFailed(false);
   try{
    const response=await waitForManualPlayerResponse(client.rpc('cashier_intent_worklist_v2' as never,
     {p_club_id:clubId,p_tournament_id:tournamentId,p_query:query,p_bucket:bucket,p_page:page,p_limit:50} as never).abortSignal(controller.signal));
    if(!live||version!==run)return;if(response.error)throw response.error;
    const parsed=listSchema.safeParse(response.data);
    if(!parsed.success||parsed.data.club_id!==clubId||parsed.data.tournament_id!==tournamentId
     ||parsed.data.page!==page||parsed.data.limit!==50||parsed.data.rows.length>50
     ||parsed.data.rows.some(row=>row.receipt.club_id!==clubId||row.receipt.tournament_id!==tournamentId
      ||bucket==='active'&&!['open','funding','needs_review'].includes(row.receipt.status)
      ||bucket!=='active'&&bucket!=='all'&&row.receipt.status!==bucket))throw Error('unverified');
    setData(parsed.data);
   }catch{if(live&&version===run){setFailed(true);setData(null);}}
   finally{if(live&&version===run)setLoading(false);}
  };
  void load();const timer=window.setInterval(()=>void load(),10000);
  return()=>{live=false;version++;controller?.abort();window.clearInterval(timer);};
 },[expanded,clubId,tournamentId,query,bucket,page,refresh,refreshToken,client]);
 const change=()=>{setData(null);setFailed(false);setPage(0);};
 return <section className="rounded-2xl border border-border bg-card p-4" aria-label="Hàng chờ đăng ký">
  <Button variant="outline" aria-expanded={expanded} className="min-h-11 w-full justify-start" onClick={()=>{setData(null);setFailed(false);setExpanded(v=>!v);}}>Hàng chờ đăng ký</Button>
  {expanded&&<div className="mt-4 space-y-4" aria-busy={loading}>
   <p className="text-xs text-muted-foreground">Suất miễn rake được xét khi buy-in đủ tiền. Tiền chưa phân bổ là khoản cần xử lý, chưa phải doanh thu.</p>
   <div className="flex flex-wrap items-end gap-2">
    <label className="min-w-0 flex-1 text-sm">Tìm báo giá<input className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" value={query} maxLength={120}
     placeholder="Tên, thẻ, điện thoại hoặc VINQ" onChange={e=>{change();setQuery(e.target.value);}}/></label>
    <Button variant="outline" onClick={()=>{setRefresh(v=>v+1);}}>Làm mới báo giá</Button>
   </div>
   <div className="flex flex-wrap gap-2" aria-label="Nhóm báo giá">{(Object.keys(buckets) as Bucket[]).map(key=><Button key={key} variant={key===bucket?'default':'outline'}
    aria-pressed={key===bucket} onClick={()=>{change();setBucket(key);}}>{buckets[key]}{data?` · ${data.counts[key==='all'?'total':key]}`:''}</Button>)}</div>
   {failed&&<p role="alert" className="text-sm text-destructive">Chưa xác minh được danh sách báo giá. Không dùng số liệu cũ để nhận hoặc hoàn tiền.</p>}
   {loading&&!data&&<p role="status" className="text-sm text-muted-foreground">Đang đọc báo giá…</p>}
   {data&&<>
    {!data.enabled&&<p role="status" className="text-sm text-amber-200">Đang tắt nhận buy-in mới qua báo giá. Các khoản đã có vẫn được giữ để xử lý.</p>}
    <p className="text-xs text-muted-foreground">Cập nhật {new Date(data.updated_at).toLocaleString('vi-VN')} · tự làm mới mỗi 10 giây</p>
    {!data.rows.length&&<p className="text-sm">Không có báo giá trong nhóm này.</p>}
    <div className="space-y-3">{data.rows.map(({receipt:r,...row})=><article key={r.intent_id} className="rounded-xl border border-border p-3 text-sm space-y-2">
     <div className="flex flex-wrap justify-between gap-2"><strong>{row.player_name}</strong><span className="font-mono break-all">{r.reference_code}</span></div>
     <p className="text-xs text-muted-foreground">{[row.member_card_id,row.phone,r.accepted?'Khách đã đồng ý báo giá':'Khách chưa đồng ý báo giá'].filter(Boolean).join(' · ')}</p>
     {r.admission_state==='not_committed' && (r.status==='open'||r.status==='funding')
       && Date.parse(r.expires_at)<=Date.parse(data.updated_at) &&
       <p className="text-sm font-medium text-warning">Báo giá đã hết hạn. Nếu khách đã chuyển tiền, đối soát theo mã báo giá trước khi thu thêm.</p>}
     <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <div><dt className="text-xs text-muted-foreground">Báo giá tối đa</dt><dd className="font-mono">{formatVND(r.quote.maximum_total)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Tiền còn giữ sau hoàn</dt><dd className="font-mono">{formatVND(r.net_received)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Chưa phân bổ</dt><dd className="font-mono">{formatVND(r.unallocated)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Còn áp dụng cho buy-in</dt><dd className="font-mono">{formatVND(r.net_applied)}</dd></div>
      {r.status==='committed' && r.admission_state==='committed' && r.registration_id && r.registration_status!=='cancelled' && r.refund_status!=='paid' && (
       <div><dt className="text-xs text-muted-foreground">Miễn rake</dt><dd>{r.free_rake_awarded?'Đã áp dụng':'Không áp dụng'}</dd></div>
      )}
     </dl>
     <p className="text-xs">{r.refund_status==='paid'&&r.registration_status==='cancelled'&&r.refunded_amount>0
      ?`Đã ghi nhận hoàn ${formatVND(r.refunded_amount)}; đăng ký đã hủy.`
      :r.status==='cancelled'?'Báo giá đã hủy':r.status==='needs_review'?'Cần thu ngân kiểm tra':r.admission_state==='committed'?'Đã tạo đăng ký; trạng thái ghế theo phiếu của giải.':'Chưa tạo đăng ký hoặc giữ chỗ ngồi.'}</p>
    </article>)}</div>
    <div className="grid grid-cols-2 gap-2"><span className="col-span-2 text-center text-sm">Trang {page+1}</span>
     <Button className="h-auto min-h-11 whitespace-normal px-2 text-xs" variant="outline" disabled={loading||page===0} onClick={()=>{setData(null);setPage(v=>v-1);}}>Trang trước báo giá</Button>
     <Button className="h-auto min-h-11 whitespace-normal px-2 text-xs" variant="outline" disabled={loading||(page+1)*data.limit>=data.counts[bucket==='all'?'total':bucket]} onClick={()=>{setData(null);setPage(v=>v+1);}}>Trang sau báo giá</Button></div>
   </>}
  </div>}
 </section>;
}
