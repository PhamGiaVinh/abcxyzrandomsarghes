import {useCallback,useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';

const guidance = {
  starting_stack_missing: 'Nhờ quản lý giải kiểm tra stack khởi điểm trước khi xếp ghế.',
  player_already_active: 'Đối chiếu ghế đang hoạt động trước khi xử lý lượt mới.',
  tournament_not_open: 'Kiểm tra trạng thái giải với quản lý giải.',
  missing_receipt: 'Đã xác nhận nhưng thiếu phiếu. Đối chiếu với quầy trước khi cấp lại.',
  seating_failed: 'Kiểm tra bàn, ghế và lượt chơi với quầy.'
};
const review = z.object({
  club_id:z.string().uuid(), tournament_id:z.string().uuid(),
  items:z.array(z.object({
    registration_id:z.string().uuid(), reference_code:z.string().trim().min(1),
    player_name:z.string().min(1),
    reason:z.enum(['starting_stack_missing','player_already_active','tournament_not_open','missing_receipt','seating_failed'])
  })).refine(rows=>new Set(rows.map(row=>row.registration_id)).size===rows.length)
});

export default function FloorPaidSeatReview({clubId,tournamentId}:{clubId:string;tournamentId:string}) {
  const client=useSupabaseClient();
  const request=useRef<AbortController|null>(null);
  const [result,setResult]=useState<z.infer<typeof review>|null>(null);
  const [failed,setFailed]=useState(false);
  const refresh=useCallback(async()=>{
    request.current?.abort();
    if(!navigator.onLine){
      request.current=null;
      setResult(null);
      setFailed(true);
      return;
    }
    const active=new AbortController();
    request.current=active;
    const timeout=window.setTimeout(()=>active.abort(),9000);
    try {
      const {data,error}=await client.rpc('get_floor_paid_seat_review_v1' as never,
        {p_club_id:clubId,p_tournament_id:tournamentId} as never).abortSignal(active.signal);
      if(request.current!==active)return;
      const parsed=review.safeParse(data);
      if(error||active.signal.aborted||!parsed.success||parsed.data.club_id!==clubId||parsed.data.tournament_id!==tournamentId)
        throw Error('unverified');
      setResult(parsed.data);
      setFailed(false);
    } catch {
      if(request.current===active){setResult(null);setFailed(true);}
    } finally {
      window.clearTimeout(timeout);
      if(request.current===active)request.current=null;
    }
  },[client,clubId,tournamentId]);

  useEffect(()=>{
    const cancel=()=>{request.current?.abort();request.current=null;};
    const visibility=()=>{
      if(document.hidden){cancel();setResult(null);}
      else void refresh();
    };
    visibility();
    const timer=window.setInterval(()=>{if(!document.hidden&&!request.current)void refresh();},15000);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',visibility);
    window.addEventListener('online',visibility);
    return ()=>{
      cancel();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',visibility);
      window.removeEventListener('online',visibility);
    };
  },[refresh]);

  const rows=result?.club_id===clubId&&result.tournament_id===tournamentId?result.items:[];
  if(!failed&&!rows.length)return null;
  return <section aria-label="Ghế cần xử lý" className="space-y-2 rounded-xl border border-amber-300/40 bg-amber-950/20 p-3 text-sm text-amber-100">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{failed?'Ghế cần xử lý':'Đã thu đủ · '+rows.length+' ghế cần xử lý'}</strong>
      <button type="button" className="min-h-11 rounded-lg border border-amber-300/40 px-3" onClick={()=>void refresh()}>Kiểm tra lại ghế</button>
    </div>
    {failed?<p role="alert">Chưa xác minh được danh sách lỗi xếp ghế. Đối chiếu với quầy.</p>:<>
      <p>Không thu lại tiền. Đối chiếu mã đăng ký với quầy.</p>
      <ul className="max-h-64 divide-y divide-amber-300/20 overflow-y-auto">
        {rows.map(row=><li key={row.registration_id} className="space-y-1 break-words py-2">
          <strong className="text-white">{row.player_name}</strong>{' '}<code className="break-all">{row.reference_code}</code>
          <p>{guidance[row.reason]}</p>
        </li>)}
      </ul>
    </>}
  </section>;
}
