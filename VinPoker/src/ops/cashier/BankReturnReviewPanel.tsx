import {useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {Button} from '@/components/ui/button';
import {useSupabaseClient} from '@/integrations/supabase/SupabaseClientContext';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {formatVND} from '@/lib/format';
import type {BankReturnDetails,CashReturnDetails} from '@/lib/cashPaymentIntent';

const money=z.number().int().nonnegative().refine(Number.isSafeInteger);
const stamp=z.string().refine(v=>Number.isFinite(Date.parse(v)));
const identity={ok:z.literal(true),intent_id:z.string().uuid(),club_id:z.string().uuid(),tournament_id:z.string().uuid()};
const bankReceipt=z.union([
 z.object({...identity,status:z.literal('none')}),
 z.object({...identity,status:z.enum(['pending_review','paid']),player_id:z.string().uuid(),
  bank_return_request_id:z.string().uuid(),request_id:z.string().uuid(),amount:money.refine(v=>v>0),amount_paid:money,
  action:z.enum(['return_surplus','cancel_intent']),reason:z.string().min(8),requested_at:stamp,
  bank_reference:z.string().nullable(),paid_at:stamp.nullable(),
  source_receipts:z.array(z.object({movement_id:z.string().uuid(),bank_transaction_id:z.string().uuid(),amount:money.refine(v=>v>0),verified_at:stamp})).min(1),
 }).refine(v=>v.source_receipts.reduce((sum,s)=>sum+s.amount,0)===v.amount
  &&new Set(v.source_receipts.map(s=>s.movement_id)).size===v.source_receipts.length
  &&(v.status==='paid'?v.amount_paid===v.amount&&!!v.bank_reference&&v.bank_reference.length>=4&&!!v.paid_at
   :v.amount_paid===0&&v.bank_reference===null&&v.paid_at===null)),
]);
type Receipt=z.infer<typeof bankReceipt>;
type Props={clubId:string;tournamentId:string;intentId:string;playerId:string;committed:boolean;enabled:boolean;
 request:(intent:string,requestId:string,action:CashReturnDetails['return_action'],reason:string)=>Promise<void>;
 record:(intent:string,amount:number,details:BankReturnDetails)=>Promise<void>};

export default function BankReturnReviewPanel(props:Props){
 return <ScopedBankReturnReview key={JSON.stringify([props.clubId,props.tournamentId,props.intentId,props.playerId])} {...props}/>;
}
function ScopedBankReturnReview({clubId,tournamentId,intentId,playerId,committed,enabled,request,record}:Props){
 const client=useSupabaseClient();
 const [open,setOpen]=useState(false),[receipt,setReceipt]=useState<Receipt|null>(null),[refresh,setRefresh]=useState(0);
 const [reading,setReading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[operationError,setOperationError]=useState<string|null>(null);
 const [reason,setReason]=useState(''),[reference,setReference]=useState(''),[evidence,setEvidence]=useState(''),[checked,setChecked]=useState(false);
 const pending=useRef(false),version=useRef(0),mounted=useRef(false),requestId=useRef<string>();
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;version.current++;};},[]);
 useEffect(()=>{
  if(!open)return;let live=true,loading=false;let controller:AbortController|undefined;
  const load=async()=>{
   if(loading||pending.current)return;loading=true;const run=++version.current;controller=new AbortController();setReading(true);
   try{
    const response=await waitForManualPlayerResponse(client.rpc('cashier_get_unallocated_bank_return_v2' as never,{p_intent_id:intentId} as never).abortSignal(controller.signal));
    if(!live||run!==version.current)return;if(response.error)throw response.error;
    const parsed=bankReceipt.safeParse(response.data);
    if(!parsed.success||parsed.data.intent_id!==intentId||parsed.data.club_id!==clubId||parsed.data.tournament_id!==tournamentId
     ||parsed.data.status!=='none'&&parsed.data.player_id!==playerId)throw Error('unverified');
    setReceipt(parsed.data);setError(null);if(parsed.data.status!=='none')setOperationError(null);
   }catch{if(live&&run===version.current){setReceipt(null);setChecked(false);setError('Chưa xác minh được yêu cầu ngân hàng. Đọc lại trước khi thao tác.');}}
   finally{loading=false;if(live&&run===version.current)setReading(false);}
  };
  void load();const timer=window.setInterval(()=>void load(),10000);
  return()=>{live=false;version.current++;controller?.abort();window.clearInterval(timer);};
 },[open,intentId,clubId,tournamentId,playerId,client,refresh]);
 const submit=async(kind:'request'|'record')=>{
  if(!enabled||pending.current||reading||!receipt)return;
  if(kind==='request'&&(receipt.status!=='none'||reason.trim().length<8))return;
  if(kind==='record'&&(receipt.status!=='pending_review'||!checked||reference.trim().length<4||evidence.trim().length<8))return;
  pending.current=true;const run=++version.current;setBusy(true);setError(null);setOperationError(null);
  try{
   if(kind==='request'){
    requestId.current??=crypto.randomUUID();
    await request(intentId,requestId.current,committed?'return_surplus':'cancel_intent',reason.trim());
   }else if(receipt.status==='pending_review')await record(intentId,receipt.amount,
    {bank_return_request_id:receipt.bank_return_request_id,bank_reference:reference.trim(),evidence:evidence.trim()});
  }catch(cause){if(mounted.current&&version.current===run){setReceipt(null);setOperationError(cause instanceof Error&&cause.message==='no_unallocated_bank_funds'
   ?'Không có khoản ngân hàng chưa phân bổ để tạo yêu cầu.':'Chưa xác minh được thao tác ngân hàng. Đọc lại yêu cầu; không chuyển tiền lần nữa.');}}
  finally{pending.current=false;if(mounted.current){setBusy(false);setReading(false);setChecked(false);setRefresh(v=>v+1);}}
 };
 const disabled=!enabled||busy||reading;
 const inputClass='mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3';
 return <div className="space-y-3 border-t border-border pt-3">
  <Button variant="outline" className="h-auto min-h-11 whitespace-normal" aria-expanded={open} disabled={busy} onClick={()=>{setOpen(v=>!v);setReceipt(null);setChecked(false);}}>Đối soát trả ngân hàng</Button>
  {open&&<div className="space-y-3">
   <p className="text-xs text-muted-foreground">VinPoker chỉ ghi nhận lệnh đã thực hiện ngoài hệ thống, không gửi lệnh chuyển tiền.</p>
   {(error||operationError)&&<p role="alert" className="text-sm text-destructive">{error||operationError}</p>}
   {!receipt&&reading&&<p role="status">Đang đọc yêu cầu ngân hàng…</p>}
   <Button variant="outline" disabled={busy||reading} onClick={()=>{setReceipt(null);setRefresh(v=>v+1);}}>Đọc lại yêu cầu ngân hàng</Button>
   {receipt?.status==='none'&&<>
    <p>Chưa có yêu cầu đối soát trả ngân hàng.</p>
    <label className="block text-sm">Lý do đối soát ngân hàng<input className={inputClass} value={reason} maxLength={2000} disabled={disabled} onChange={e=>setReason(e.target.value)}/></label>
    <Button className="h-auto min-h-11 w-full whitespace-normal" disabled={disabled||reason.trim().length<8} onClick={()=>void submit('request')}>Tạo yêu cầu đối soát ngân hàng</Button>
   </>}
   {receipt&&receipt.status!=='none'&&<>
    <p role="status">{receipt.status==='paid'?'Đã ghi nhận trả ngân hàng.':'Chờ đối soát trả ngân hàng — chưa ghi nhận chi.'}</p>
    <p>Số tiền theo yêu cầu: <strong>{formatVND(receipt.amount)}</strong></p>
    <p className="text-xs break-words">Lý do: {receipt.reason}</p>
    <ul className="space-y-2 text-xs" aria-label="Chứng từ nguồn ngân hàng">{receipt.source_receipts.map(source=><li key={source.movement_id} className="break-all rounded-lg border border-border p-2">
     <p>{formatVND(source.amount)} · {new Date(source.verified_at).toLocaleString('vi-VN')}</p><p>Giao dịch nguồn: {source.bank_transaction_id}</p>
    </li>)}</ul>
    {receipt.status==='paid'?<p className="break-all">Mã giao dịch đã trả: {receipt.bank_reference}</p>:<>
     <label className="block text-sm">Mã giao dịch ngân hàng đã trả<input className={inputClass} maxLength={2000} value={reference} disabled={disabled} onChange={e=>{setReference(e.target.value);setChecked(false);}}/></label>
     <label className="block text-sm">Chứng từ lệnh ngân hàng<input className={inputClass} maxLength={2000} value={evidence} disabled={disabled} onChange={e=>{setEvidence(e.target.value);setChecked(false);}}/></label>
     <label className="flex items-start gap-2 text-xs"><input type="checkbox" disabled={disabled} checked={checked} onChange={e=>setChecked(e.target.checked)}/>Đã đối chiếu người nhận và lệnh đã thực hiện ngoài VinPoker</label>
     <Button className="h-auto min-h-11 w-full whitespace-normal" disabled={disabled||!checked||reference.trim().length<4||evidence.trim().length<8} onClick={()=>void submit('record')}>Ghi nhận lệnh ngân hàng đã thực hiện</Button>
    </>}
   </>}
  </div>}
 </div>;
}
