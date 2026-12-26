import {bookingCashierUrl} from '@/lib/bookingCashierTarget';
import BankReturnReviewPanel from './BankReturnReviewPanel';
import BankFundingPanel from './BankFundingPanel';
import type {CashReturnDetails,BankReturnDetails,BankFundingDetails} from '@/lib/cashPaymentIntent';
import {useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {buyinIntentReceipt} from '@/components/tournament/buyinIntentContract';
import {formatVND} from '@/lib/format';
import {Button} from '@/components/ui/button';
import type {TournamentRegistrationState} from '@/hooks/useTournamentRegistrationGate';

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
type Props={clubId:string;tournamentId:string;refreshToken?:number;cashEnabled?:boolean;returnEnabled?:boolean;bankEnabled?:boolean;bankFundingEnabled?:boolean;
 registrationState?:TournamentRegistrationState;onRegistrationRefresh?:()=>void;
 onReceiveCash?:(intentId:string,amount:number)=>Promise<void>;
 onReceiveBank?:(intentId:string,amount:number,details:BankFundingDetails)=>Promise<void>;
 onReturnCash?:(intentId:string,amount:number,details:CashReturnDetails)=>Promise<void>;
 onRequestBankReview?:(intentId:string,requestId:string,action:CashReturnDetails['return_action'],reason:string)=>Promise<void>;
 onRecordBankAck?:(intentId:string,amount:number,details:BankReturnDetails)=>Promise<void>};

export default function CashierIntentWorkbench(props:Props){
 return <ScopedIntentWorkbench key={JSON.stringify([props.clubId,props.tournamentId])} {...props}/>;
}
function ScopedIntentWorkbench({clubId,tournamentId,refreshToken=0,cashEnabled=false,returnEnabled=cashEnabled,bankEnabled=false,bankFundingEnabled=false,registrationState='loading',onRegistrationRefresh,onReceiveCash,onReceiveBank,onReturnCash,onRequestBankReview,onRecordBankAck}:Props){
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
 return <section className="rounded-2xl border border-border bg-card p-4" aria-label="Báo giá và tiền nhận trước">
  <Button variant="outline" aria-expanded={expanded} className="min-h-11 w-full justify-start" onClick={()=>{setData(null);setExpanded(v=>!v);}}>Báo giá và tiền nhận trước</Button>
  {expanded&&<div className="mt-4 space-y-4" aria-busy={loading}>
   <p className="text-xs text-muted-foreground">Suất miễn rake được xét khi buy-in đủ tiền. Tiền chưa phân bổ là khoản cần xử lý, chưa phải doanh thu.</p>
   <div className="flex flex-wrap items-end gap-2">
    <label className="min-w-0 flex-1 text-sm">Tìm báo giá<input className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" value={query} maxLength={120}
     placeholder="Tên, thẻ, điện thoại hoặc VINQ" onChange={e=>{change();setQuery(e.target.value);}}/></label>
    <Button variant="outline" onClick={()=>{onRegistrationRefresh?.();setRefresh(v=>v+1);}}>Làm mới báo giá</Button>
   </div>
   <div className="flex flex-wrap gap-2" aria-label="Nhóm báo giá">{(Object.keys(buckets) as Bucket[]).map(key=><Button key={key} variant={key===bucket?'default':'outline'}
    aria-pressed={key===bucket} onClick={()=>{change();setBucket(key);}}>{buckets[key]}{data?` · ${data.counts[key==='all'?'total':key]}`:''}</Button>)}</div>
   {failed&&<p role="alert" className="text-sm text-destructive">Chưa xác minh được danh sách báo giá. Không dùng số liệu cũ để nhận hoặc hoàn tiền.</p>}
   {loading&&!data&&<p role="status" className="text-sm text-muted-foreground">Đang đọc báo giá…</p>}
   {data&&<>
    {registrationState!=='open'&&<p role="status" className="text-sm text-amber-200">{registrationState==='closed'
     ?'Đã đóng đăng ký. Không nhận thêm tiền; chỉ đối chiếu và xử lý các khoản đã có.'
     :'Chưa xác minh cửa đăng ký. Không nhận thêm tiền; làm mới báo giá để kiểm tra.'}</p>}
    {!data.enabled&&<p role="status" className="text-sm text-amber-200">Đang tắt nhận buy-in mới qua báo giá. Các khoản đã có vẫn được giữ để xử lý.</p>}
    <p className="text-xs text-muted-foreground">Cập nhật {new Date(data.updated_at).toLocaleString('vi-VN')} · tự làm mới mỗi 10 giây</p>
    {!data.rows.length&&<p className="text-sm">Không có báo giá trong nhóm này.</p>}
    <div className="space-y-3">{data.rows.map(({receipt:r,...row})=><article key={r.intent_id} className="rounded-xl border border-border p-3 text-sm space-y-2">
     <div className="flex flex-wrap justify-between gap-2"><strong>{row.player_name}</strong><span className="font-mono break-all">{r.reference_code}</span></div>
     <p className="text-xs text-muted-foreground">{[row.member_card_id,row.phone,r.accepted?'Khách đã đồng ý báo giá':'Khách chưa đồng ý báo giá'].filter(Boolean).join(' · ')}</p>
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
     {r.status==='committed' && r.admission_state==='committed' && r.registration_id &&
       (r.registration_status==='pending'||r.registration_status==='confirmed') && (
       <Button asChild variant="outline" className="min-h-11">
        <a href={bookingCashierUrl(clubId,tournamentId,r.registration_id)+'&from=quote'}>Xem đăng ký và ghế</a>
       </Button>
     )}
     {data.enabled&&r.accepted&&['open','funding'].includes(r.status)&&r.admission_state==='not_committed'&&Date.parse(r.expires_at)>Date.now()&&onReceiveCash
      &&<FundingCashForm intentId={r.intent_id} remaining={Math.max(0,r.quote.maximum_total-r.net_received)} received={r.received}
        disabled={!cashEnabled||loading||registrationState!=='open'} receive={onReceiveCash}/>}
     {r.unallocated>0&&onReturnCash&&<ReturnCashForm key={r.intent_id} clubId={clubId} tournamentId={tournamentId}
      intentId={r.intent_id} committed={r.admission_state==='committed'} disabled={!returnEnabled||loading} giveBack={onReturnCash}/>}
     {r.received>0&&onRequestBankReview&&onRecordBankAck&&<BankReturnReviewPanel clubId={clubId} tournamentId={tournamentId} intentId={r.intent_id}
      playerId={r.player_id} committed={r.admission_state==='committed'} enabled={bankEnabled&&!loading} request={onRequestBankReview} record={onRecordBankAck}/>}
     {onReceiveBank&&<BankFundingPanel key={JSON.stringify([r.intent_id,r.quote_hash,r.received,r.status])} clubId={clubId} tournamentId={tournamentId} intentId={r.intent_id} enabled={bankFundingEnabled&&!loading&&registrationState==='open'} record={onReceiveBank}/>}
    </article>)}</div>
    <div className="grid grid-cols-2 gap-2"><span className="col-span-2 text-center text-sm">Trang {page+1}</span>
     <Button className="h-auto min-h-11 whitespace-normal px-2 text-xs" variant="outline" disabled={loading||page===0} onClick={()=>{setData(null);setPage(v=>v-1);}}>Trang trước báo giá</Button>
     <Button className="h-auto min-h-11 whitespace-normal px-2 text-xs" variant="outline" disabled={loading||data.rows.length<data.limit||(page+1)*data.limit>=data.counts[bucket==='all'?'total':bucket]} onClick={()=>{setData(null);setPage(v=>v+1);}}>Trang sau báo giá</Button></div>
   </>}
  </div>}
 </section>;
}

function FundingCashForm({intentId,remaining,received,disabled,receive}:{intentId:string;remaining:number;received:number;disabled:boolean;receive:NonNullable<Props['onReceiveCash']>}){
 const [amount,setAmount]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const pending=useRef(false);
 useEffect(()=>{setAmount('');setError(false);},[received]);
 const submit=async()=>{
  if(disabled||pending.current)return;
  const value=Number(amount);
  if(!/^[0-9]+$/.test(amount)||!Number.isSafeInteger(value)||value<1||value>remaining){setError(true);return;}
  pending.current=true;setBusy(true);setError(false);
  try{await receive(intentId,value);}finally{pending.current=false;setBusy(false);}
 };
 return <div className="space-y-2 border-t border-border pt-3">
  <p className="text-xs text-muted-foreground">Tối đa còn nhận theo báo giá: {formatVND(remaining)}. Chỉ ghi số tiền mặt thực nhận; suất miễn rake do máy chủ xét khi đủ tiền.</p>
  <label className="block text-sm">Tiền mặt thực nhận<input inputMode="numeric" maxLength={16} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3"
   value={amount} disabled={disabled||busy} onChange={event=>{setAmount(event.target.value);setError(false);}}/></label>
  {error&&<p role="alert" className="text-xs text-destructive">Nhập số nguyên từ 1 đến {formatVND(remaining)}.</p>}
  <Button className="h-auto min-h-11 w-full whitespace-normal" disabled={disabled||busy||remaining<1||!amount} onClick={()=>void submit()}>Ghi nhận tiền mặt cho báo giá</Button>
 </div>;
}

const cashAvailable=z.object({ok:z.literal(true),workflow:z.literal('v04_cash_return_available_v2'),intent_id:z.string().uuid(),
 club_id:z.string().uuid(),tournament_id:z.string().uuid(),available_cash:count,total_unallocated:count})
 .refine(v=>v.available_cash<=v.total_unallocated);
function ReturnCashForm({clubId,tournamentId,intentId,committed,disabled,giveBack}:{clubId:string;tournamentId:string;intentId:string;committed:boolean;disabled:boolean;giveBack:NonNullable<Props['onReturnCash']>}){
 const client=useSupabaseClient(),pending=useRef(false);
 const [open,setOpen]=useState(false),[available,setAvailable]=useState<number|null>(null),[readError,setReadError]=useState(false),[refresh,setRefresh]=useState(0);
 const [amount,setAmount]=useState(''),[reason,setReason]=useState(''),[evidence,setEvidence]=useState(''),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 useEffect(()=>{
  if(!open)return;let live=true,reading=false;
  const load=async()=>{if(reading)return;reading=true;
   try{const response=await waitForManualPlayerResponse(client.rpc('cashier_get_unallocated_cash_return_v2' as never,{p_intent_id:intentId} as never));
    if(!live)return;if(response.error)throw response.error;const parsed=cashAvailable.safeParse(response.data);
    if(!parsed.success||parsed.data.intent_id!==intentId||parsed.data.club_id!==clubId||parsed.data.tournament_id!==tournamentId)throw Error('unverified');
    setAvailable(parsed.data.available_cash);setReadError(false);
   }catch{if(live){setAvailable(null);setReadError(true);setChecked(false);}}finally{reading=false;}
  };
  void load();const timer=window.setInterval(()=>void load(),10000);return()=>{live=false;window.clearInterval(timer);};
 },[open,intentId,clubId,tournamentId,client,refresh]);
 useEffect(()=>setChecked(false),[available]);
 const submit=async()=>{
  if(disabled||pending.current||available===null||!checked)return;const value=Number(amount);
  if(!/^[0-9]+$/.test(amount)||!Number.isSafeInteger(value)||value<1||value>available||reason.trim().length<8||evidence.trim().length<8){setError(true);return;}
  pending.current=true;setBusy(true);setError(false);
  try{await giveBack(intentId,value,{return_action:committed?'return_surplus':'cancel_intent',reason:reason.trim(),evidence:evidence.trim()});}
  finally{pending.current=false;setBusy(false);setChecked(false);setAmount('');setRefresh(v=>v+1);}
 };
 return <div className="border-t border-border pt-3 space-y-2">
  <Button variant="outline" className="min-h-11 h-auto whitespace-normal" aria-expanded={open} onClick={()=>{setOpen(v=>!v);setAvailable(null);setChecked(false);}}>Trả tiền mặt chưa phân bổ</Button>
  {open&&<div className="space-y-3">
   <p className="text-xs text-muted-foreground">Chỉ trả phần tiền mặt còn chưa phân bổ. Chuyển khoản phải theo quy trình duyệt trả riêng. Không hoàn buy-in đã áp dụng tại đây.</p>
   {readError?<p role="alert">Chưa xác minh được tiền mặt có thể trả. <button type="button" className="underline" onClick={()=>setRefresh(v=>v+1)}>Đọc lại tiền có thể trả</button></p>
    :available===null?<p role="status">Đang kiểm tra tiền mặt có thể trả…</p>:<p>Tiền mặt có thể trả: {formatVND(available)}</p>}
   <label className="block">Tiền mặt thực trả<input inputMode="numeric" maxLength={16} disabled={disabled||busy||available===null} value={amount} onChange={e=>{setAmount(e.target.value);setChecked(false);}} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3"/></label>
   <label className="block">Lý do trả tiền<input maxLength={2000} value={reason} disabled={disabled||busy} onChange={e=>{setReason(e.target.value);setChecked(false);}} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3"/></label>
   <label className="block">Chứng từ giao tiền<input maxLength={2000} value={evidence} disabled={disabled||busy} onChange={e=>{setEvidence(e.target.value);setChecked(false);}} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3"/></label>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={checked} disabled={disabled||busy||available===null} onChange={e=>setChecked(e.target.checked)}/>Đã kiểm tra người nhận và thực giao tiền mặt</label>
   {error&&<p role="alert">Kiểm tra số tiền trong giới hạn có thể trả, lý do và chứng từ tối thiểu 8 ký tự.</p>}
   <Button disabled={disabled||busy||available===null||available===0||!checked||!amount} className="h-auto min-h-11 w-full whitespace-normal" onClick={()=>void submit()}>Ghi nhận đã trả tiền mặt</Button>
  </div>}
 </div>;
}
