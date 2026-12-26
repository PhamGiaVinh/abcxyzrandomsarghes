import {useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {Button} from '@/components/ui/button';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {formatVND} from '@/lib/format';
import type {BankFundingDetails} from '@/lib/cashPaymentIntent';

const count=z.number().int().nonnegative().refine(Number.isSafeInteger);
const stamp=z.string().refine(v=>Number.isFinite(Date.parse(v)));
const candidate=z.object({bank_transaction_id:z.string().uuid(),provider_txn_id:z.string().min(1),amount:count.refine(v=>v>0),
 account_last4:z.string().min(1).max(4),content:z.string().max(2000),txn_ref:z.string().max(2000).nullable(),occurred_at:stamp.nullable(),api_verified_at:stamp});
const candidates=z.object({ok:z.literal(true),workflow:z.literal('v04_bank_candidates_v2'),intent_id:z.string().uuid(),club_id:z.string().uuid(),
 tournament_id:z.string().uuid(),enabled:z.boolean(),updated_at:stamp,query:z.string().max(120),page:count,limit:count,total:count,rows:z.array(candidate)})
 .refine(v=>v.rows.length<=v.limit&&v.rows.length<=v.total&&new Set(v.rows.map(r=>r.bank_transaction_id)).size===v.rows.length);
type Candidate=z.infer<typeof candidate>;
type Props={clubId:string;tournamentId:string;intentId:string;enabled:boolean;record:(intent:string,amount:number,details:BankFundingDetails)=>Promise<void>};
export default function BankFundingPanel(props:Props){
 return <ScopedBankFunding key={JSON.stringify([props.clubId,props.tournamentId,props.intentId])} {...props}/>;
}
function ScopedBankFunding({clubId,tournamentId,intentId,enabled,record}:Props){
 const client=useSupabaseClient(),pending=useRef(false),version=useRef(0),mounted=useRef(false),selectedRow=useRef<Candidate|null>(null);
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0);
 const [data,setData]=useState<z.infer<typeof candidates>|null>(null),[selected,setSelected]=useState<Candidate|null>(null);
 const [reading,setReading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const [operationError,setOperationError]=useState<string|null>(null);
 const [reason,setReason]=useState(''),[evidence,setEvidence]=useState(''),[checked,setChecked]=useState(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;version.current++;};},[]);
 useEffect(()=>{
  if(!open)return;let live=true,loading=false;let controller:AbortController|undefined;
  const load=async()=>{
   if(loading||pending.current)return;loading=true;const run=++version.current;controller=new AbortController();setReading(true);
   try{
    const response=await waitForManualPlayerResponse(client.rpc('cashier_intent_bank_candidates_v2' as never,
     {p_intent_id:intentId,p_query:query,p_page:page,p_limit:20} as never).abortSignal(controller.signal));
    if(!live||version.current!==run)return;if(response.error)throw response.error;
    const parsed=candidates.safeParse(response.data);
    if(!parsed.success||parsed.data.intent_id!==intentId||parsed.data.club_id!==clubId||parsed.data.tournament_id!==tournamentId
     ||parsed.data.query!==query||parsed.data.page!==page||parsed.data.limit!==20)throw Error('unverified');
    setData(parsed.data);setError(null);
    if(selectedRow.current&&!parsed.data.rows.some(row=>JSON.stringify(row)===JSON.stringify(selectedRow.current))){
     selectedRow.current=null;setSelected(null);setChecked(false);
    }
    if(!parsed.data.enabled)setChecked(false);
   }catch{if(live&&version.current===run){setData(null);selectedRow.current=null;setSelected(null);setChecked(false);setError('Chưa xác minh được khoản ngân hàng. Đọc lại trước khi ghép tiền.');}}
   finally{loading=false;if(live&&version.current===run)setReading(false);}
  };
  void load();const timer=window.setInterval(()=>void load(),10000);
  return()=>{live=false;version.current++;controller?.abort();window.clearInterval(timer);};
 },[open,query,page,refresh,intentId,clubId,tournamentId,client]);
 const clearSelection=()=>{setData(null);selectedRow.current=null;setSelected(null);setChecked(false);setError(null);setOperationError(null);};
 const submit=async()=>{
  if(!enabled||!data?.enabled||!selected||!checked||reading||pending.current||reason.trim().length<8||evidence.trim().length<8)return;
  pending.current=true;setBusy(true);setOperationError(null);const run=++version.current;
  try{await record(intentId,selected.amount,{bank_transaction_id:selected.bank_transaction_id,reason:reason.trim(),evidence:evidence.trim()});}
  catch{if(mounted.current&&version.current===run)setOperationError('Chưa thể ghi nhận lệnh ghép. Đọc lại trạng thái quầy và lệnh đang chờ trước khi thao tác tiếp.');}
  finally{pending.current=false;if(mounted.current&&version.current===run){setBusy(false);setChecked(false);setRefresh(v=>v+1);}}
 };
 const blocked=!enabled||!data?.enabled||reading||busy;
 return <div className="space-y-3 border-t border-border pt-3">
  <Button variant="outline" aria-expanded={open} className="h-auto min-h-11 w-full whitespace-normal" disabled={busy}
   onClick={()=>{clearSelection();setOpen(v=>!v);}}>Ghép khoản ngân hàng vào báo giá</Button>
  {open&&<div className="space-y-3" aria-busy={reading||busy}>
   <p className="text-xs text-muted-foreground">Chỉ chọn khoản tiền vào đã được hệ thống xác minh. Đối chiếu khách, giải và khoản gốc; chọn khoản chưa ghi nhận không tự tạo ghế ngồi.</p>
   <label className="block text-sm">Tìm khoản ngân hàng<input value={query} maxLength={120} disabled={busy}
    onChange={e=>{clearSelection();setPage(0);setQuery(e.target.value);}} placeholder="Mã giao dịch hoặc nội dung chuyển khoản"
    className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3"/></label>
   <Button variant="outline" disabled={busy||reading} onClick={()=>{clearSelection();setRefresh(v=>v+1);}}>Làm mới khoản ngân hàng</Button>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   {operationError&&<p role="alert" className="text-sm text-destructive">{operationError}</p>}
   {reading&&!data&&<p role="status" className="text-xs">Đang đọc khoản ngân hàng…</p>}
   {data&&<>
    {!data.enabled&&<p role="status" className="text-xs">Báo giá hiện chỉ cho đối chiếu; chưa thể ghép thêm tiền.</p>}
    <p className="text-xs text-muted-foreground">{data.total} khoản có thể đối chiếu · cập nhật {new Date(data.updated_at).toLocaleString('vi-VN')}</p>
    {!data.rows.length&&<p className="text-sm">Không có khoản phù hợp. Khoản thiếu xác minh hoặc có mã tham chiếu xung đột cần xử lý tại Đối soát SePay.</p>}
    <div className="space-y-2">{data.rows.map(row=><div key={row.bank_transaction_id} className="space-y-1 rounded-lg border border-border p-3 text-xs">
     <p className="break-all font-mono">{row.provider_txn_id} · {formatVND(row.amount)}</p>
     <p>Tài khoản nhận ••••{row.account_last4} · xác minh {new Date(row.api_verified_at).toLocaleString('vi-VN')}</p>
     <p className="break-words whitespace-pre-wrap">{row.content||'Không có nội dung'}{row.txn_ref?` · ${row.txn_ref}`:''}</p>
     <Button variant={selected?.bank_transaction_id===row.bank_transaction_id?'default':'outline'} aria-pressed={selected?.bank_transaction_id===row.bank_transaction_id}
      disabled={reading||busy} className="h-auto min-h-11 w-full whitespace-normal" aria-label={`Chọn khoản ${row.provider_txn_id}`}
      onClick={()=>{selectedRow.current=row;setSelected(row);setChecked(false);}}>Chọn khoản này</Button>
    </div>)}</div>
    <div className="flex flex-wrap items-center gap-2"><Button variant="outline" disabled={reading||busy||page===0} onClick={()=>{clearSelection();setPage(v=>v-1);}}>Khoản trước</Button>
     <span className="text-xs">Trang {page+1}</span><Button variant="outline" disabled={reading||busy||(page+1)*20>=data.total} onClick={()=>{clearSelection();setPage(v=>v+1);}}>Khoản sau</Button></div>
   </>}
   {selected&&data&&<div className="space-y-3 rounded-lg border border-border p-3">
    <p className="text-sm font-medium">Ghép {formatVND(selected.amount)} · {selected.provider_txn_id}</p>
    <label className="block text-sm">Lý do ghép khoản<textarea value={reason} maxLength={2000} disabled={blocked} onChange={e=>{setReason(e.target.value);setChecked(false);}}
     className="mt-1 min-h-20 w-full rounded-lg border border-border bg-background p-3"/></label>
    <label className="block text-sm">Chứng từ đối chiếu<textarea value={evidence} maxLength={2000} disabled={blocked} onChange={e=>{setEvidence(e.target.value);setChecked(false);}}
     className="mt-1 min-h-20 w-full rounded-lg border border-border bg-background p-3"/></label>
    <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={checked} disabled={blocked} onChange={e=>setChecked(e.target.checked)}/>Đã đối chiếu đúng khách, giải và khoản tiền vào gốc</label>
    <Button disabled={blocked||!checked||reason.trim().length<8||evidence.trim().length<8} className="h-auto min-h-11 w-full whitespace-normal" onClick={()=>void submit()}>Ghi nhận khoản ngân hàng đã chọn</Button>
   </div>}
  </div>}
 </div>;
}
