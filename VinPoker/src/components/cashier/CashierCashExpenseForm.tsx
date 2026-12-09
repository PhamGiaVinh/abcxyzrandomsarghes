import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {financeBusinessToday} from '@/lib/financeSummaryRead';
import {formatVND} from '@/lib/format';
import {EXPENSE_CATEGORIES,EXPENSE_CATEGORY_LABELS,type ExpenseCategory} from '@/lib/clubExpenses/types';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';

const fields=z.object({shiftId:z.string().uuid(),category:z.custom<ExpenseCategory>(v=>EXPENSE_CATEGORIES.includes(v as ExpenseCategory)),
  amount:z.number().int().safe().positive(),incurredAt:z.string().datetime({offset:true}),description:z.string().max(1000).nullable()}).strict();
const intentSchema=z.object({version:z.literal(1),actor:z.string().uuid(),club:z.string().uuid(),request:z.string().uuid(),fields}).strict();
const receiptSchema=z.object({status:z.literal('ok'),idempotent:z.boolean(),expense_id:z.string().uuid(),request_id:z.string().uuid(),
  shift_id:z.string().uuid(),amount_vnd:z.number().int().safe().positive(),paid_at:z.string().datetime({offset:true})});
const expenseSchema=z.object({id:z.string().uuid(),category:fields.shape.category,amount_vnd:z.number().int().safe().positive(),
  incurred_at:z.string().datetime({offset:true}),description:z.string().nullable(),payment_status:z.literal('paid'),payment_source:z.literal('cash')});
type Intent=z.infer<typeof intentSchema>;
type Receipt=z.infer<typeof receiptSchema>;
type Props={actorId:string;clubId:string;clubName:string;sessionEpoch:number;shiftId:string|null;shiftOpenedAt:string|null;disabled?:boolean;
  rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>;onRecorded:(receipt:Receipt)=>void};

export default function CashierCashExpenseForm(props:Props){
  return <ScopedCashExpense key={JSON.stringify([props.actorId,props.clubId,props.sessionEpoch])} {...props}/>;
}

function ScopedCashExpense({actorId,clubId,clubName,shiftId,shiftOpenedAt,disabled=false,rpc,onRecorded}:Props){
  const {t}=useTranslation();
  const key=`vinpoker:cash-expense:v1:${actorId}:${clubId}`;
  const unknown=t('cashierCashExpense.unknown','Chưa xác minh được khoản chi. Không chi tiền lần nữa; kiểm tra lại cùng yêu cầu đã lưu.');
  const load=()=>{const raw=sessionStorage.getItem(key);if(raw===null)return null;const value=intentSchema.parse(JSON.parse(raw));
    if(value.actor!==actorId||value.club!==clubId)throw Error(unknown);return value;};
  const [initial]=useState(()=>{try{return {intent:load(),error:false};}catch{return {intent:null,error:true};}});
  const [pending,setPending]=useState<Intent|null>(initial.intent),[error,setError]=useState<string|null>(initial.error?unknown:null);
  const [open,setOpen]=useState(false),[confirm,setConfirm]=useState<z.infer<typeof fields>|null>(null);
  const [amount,setAmount]=useState(''),[category,setCategory]=useState<ExpenseCategory>('misc');
  const [date,setDate]=useState(financeBusinessToday),[description,setDescription]=useState('');
  const [busy,setBusy]=useState(false),[receipt,setReceipt]=useState<(Receipt&{incurredAt:string})|null>(null);
  const [viewOpen,setViewOpen]=useState(false),[viewBusy,setViewBusy]=useState(false),[viewError,setViewError]=useState(false);
  const [expense,setExpense]=useState<z.infer<typeof expenseSchema>|null>(null);
  const readFlight=useRef(false);
  const flight=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const clear=(intent:Intent)=>{const raw=sessionStorage.getItem(key);
    if(raw!==null&&raw!==JSON.stringify(intent))throw Error(unknown);
    sessionStorage.removeItem(key);if(sessionStorage.getItem(key)!==null)throw Error(unknown);};

  async function viewReceipt(){
    if(!receipt||readFlight.current)return;
    readFlight.current=true;setViewOpen(true);setViewBusy(true);setViewError(false);setExpense(null);
    try{
      const [year,month]=financeBusinessToday(new Date(receipt.incurredAt)).slice(0,7).split('-').map(Number);
      const from=new Date(Date.UTC(year,month-1,1)-7*60*60*1000).toISOString();
      const to=new Date(Date.UTC(year,month,1)-7*60*60*1000).toISOString();
      const response=await waitForManualPlayerResponse(rpc('get_club_expenses',{p_club_id:clubId,p_from:from,p_to:to}));
      if(!alive.current)return;
      if(response.error)throw response.error;
      const packet=z.object({club_id:z.string(),from:z.string(),to:z.string(),rows:z.array(z.unknown())}).parse(response.data);
      if(packet.club_id!==clubId||Date.parse(packet.from)!==Date.parse(from)||Date.parse(packet.to)!==Date.parse(to))throw Error('EXPENSE_SCOPE');
      const matches=packet.rows.filter(row=>row&&typeof row==='object'&&'id'in row&&row.id===receipt.expense_id);
      if(matches.length!==1)throw Error('EXPENSE_RECEIPT');
      const row=expenseSchema.parse(matches[0]);
      if(row.amount_vnd!==receipt.amount_vnd||Date.parse(row.incurred_at)!==Date.parse(receipt.incurredAt))throw Error('EXPENSE_RECEIPT');
      setExpense(row);
    }catch{if(alive.current)setViewError(true);}
    finally{readFlight.current=false;if(alive.current)setViewBusy(false);}
  }

  async function submit(retry?:Intent){
    if(flight.current||disabled||initial.error)return;
    flight.current=true;setBusy(true);setError(null);let intent:Intent|null=null,fresh=false,refusal:string|null=null;
    try{
      const saved=load();
      if(retry){if(!saved||JSON.stringify(saved)!==JSON.stringify(retry))throw Error(unknown);intent=saved;}
      else{
        if(saved){setPending(saved);setConfirm(null);setOpen(false);throw Error(unknown);}
        if(!confirm||confirm.shiftId!==shiftId)throw Error(t('cashierCashExpense.shiftChanged','Ca két đã thay đổi. Kiểm tra lại trước khi ghi.'));
        intent=intentSchema.parse({version:1,actor:actorId,club:clubId,request:crypto.randomUUID(),fields:confirm});fresh=true;
        sessionStorage.setItem(key,JSON.stringify(intent));if(sessionStorage.getItem(key)!==JSON.stringify(intent))throw Error(unknown);
      }
      setPending(intent);setConfirm(null);setOpen(false);
      const f=intent.fields;
      const response=await waitForManualPlayerResponse(rpc('record_cashier_club_expense_v1',{
        p_request_id:intent.request,p_club_id:clubId,p_shift_id:f.shiftId,p_category:f.category,p_amount_vnd:f.amount,
        p_incurred_at:f.incurredAt,p_description:f.description,p_tournament_id:null,p_series_id:null,p_attachment_url:null,
      }));
      if(!alive.current)return;
      if(response.error){
        const code=(response.error as {code?:string}).code;
        // Only a first request with a definite SQL rollback can release its journal.
        if(fresh&&response.data==null&&code&&['42501','55000','22023','23514','23503'].includes(code)){
          clear(intent);setPending(null);
          refusal=t('cashierCashExpense.refused','Máy chủ từ chối khoản chi. Chưa ghi chứng từ hoặc trừ két; kiểm tra quyền, ca và số tiền trước khi sửa.');
        }
        throw Error(unknown);
      }
      const data=response.data as Record<string,unknown>|null;
      if(data?.error||data?.ok===false||data?.success===false)throw Error(unknown);
      const result=receiptSchema.parse(data);
      if(result.request_id!==intent.request||result.shift_id!==f.shiftId||result.amount_vnd!==f.amount)throw Error(unknown);
      clear(intent);setPending(null);setReceipt({...result,incurredAt:f.incurredAt});setAmount('');setDescription('');onRecorded(result);
    }catch{
      if(alive.current){setConfirm(null);setError(refusal??unknown);}
    }finally{flight.current=false;if(alive.current)setBusy(false);}
  }

  return <section aria-label={t('cashierCashExpense.title','Chi phí từ két')} className="space-y-3 rounded-2xl border border-white/10 bg-[#101c17] p-3 text-sm">
    <h2 className="font-semibold">{t('cashierCashExpense.title','Chi phí từ két')}</h2>
    <p className="text-[#a9baae]">{clubName} · {t('cashierCashExpense.explainer','Ghi khoản chi phí đã trả từ ca két đang mở. Máy chủ xác minh tiền và chứng từ.')}</p>
    {error&&<p role="alert" className="text-amber-200">{error}</p>}
    {receipt&&<p role="status" className="break-all text-emerald-200">{t('cashierCashExpense.saved','Đã ghi chứng từ chi')}: {receipt.expense_id} · {formatVND(receipt.amount_vnd)}.
      {' '}<Button variant="outline" disabled={viewBusy} onClick={()=>void viewReceipt()}>{t('cashierCashExpense.ledger','Xem chứng từ')}</Button></p>}
    {pending?<div className="space-y-2">
      <p>{t('cashierCashExpense.pending','Khoản chi đang chờ xác minh')}: {formatVND(pending.fields.amount)} · {t(`cashierCashExpense.categories.${pending.fields.category}`,EXPENSE_CATEGORY_LABELS[pending.fields.category])} · {pending.fields.description}</p>
      <Button disabled={busy||disabled} onClick={()=>void submit(pending)}>{t('cashierCashExpense.retry','Kiểm tra / ghi nhận lại khoản chi')}</Button>
    </div>:!initial.error&&<Button disabled={disabled||busy||!shiftId} onClick={()=>{setOpen(v=>!v);setError(null);}}>{t('cashierCashExpense.title','Chi phí từ két')}</Button>}
    {open&&!pending&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();setError(null);
      if(!shiftId||disabled||busy)return;
      const value=Number(amount);
      const now=new Date();
      // Freeze today's actual intent time before confirmation, rather than a
      // future noon that a month-to-now report would correctly exclude.
      const incurredAt=date===financeBusinessToday(now)?now.toISOString():`${date}T12:00:00+07:00`;
      const candidate=fields.safeParse({shiftId,category,amount:value,incurredAt,description:description.trim()||null});
      if(!/^\d+$/.test(amount)||!candidate.success){setError(t('cashierCashExpense.invalid','Nhập số tiền nguyên dương và ngày hợp lệ.'));return;}setConfirm(candidate.data);
    }}>
      <fieldset disabled={disabled||busy} className="min-w-0 space-y-3">
        <p>{t('cashierCashExpense.shift','Ca két mở lúc')}: {shiftOpenedAt?new Date(shiftOpenedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'—'}</p>
        <div className="grid gap-2 sm:grid-cols-2"><div><Label htmlFor="cash-expense-amount">{t('cashierCashExpense.amount','Số tiền (VND)')}</Label><Input id="cash-expense-amount" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)}/></div>
          <div><Label htmlFor="cash-expense-date">{t('cashierCashExpense.date','Ngày chi')}</Label><Input id="cash-expense-date" type="date" value={date} onChange={e=>setDate(e.target.value)}/></div></div>
        <div><Label htmlFor="cash-expense-category">{t('cashierCashExpense.category','Danh mục')}</Label><select id="cash-expense-category" className="block min-h-11 w-full rounded-lg border border-white/15 bg-[#08110c] px-2" value={category} onChange={e=>setCategory(e.target.value as ExpenseCategory)}>
          {EXPENSE_CATEGORIES.map(c=><option key={c} value={c}>{t(`cashierCashExpense.categories.${c}`,EXPENSE_CATEGORY_LABELS[c])}</option>)}</select></div>
        <div><Label htmlFor="cash-expense-description">{t('cashierCashExpense.description','Mô tả khoản chi')}</Label><Textarea id="cash-expense-description" maxLength={1000} value={description} onChange={e=>setDescription(e.target.value)}/></div>
        <Button type="submit">{t('cashierCashExpense.review','Kiểm tra khoản chi')}</Button>
      </fieldset>
    </form>}
    <Dialog open={!!confirm} onOpenChange={value=>{if(!value)setConfirm(null);}}><DialogContent><DialogHeader>
      <DialogTitle>{t('cashierCashExpense.confirmTitle','Xác nhận chi từ két')}</DialogTitle>
      <DialogDescription>{clubName} · {clubId.slice(0,8)} · {confirm&&formatVND(confirm.amount)} · {confirm&&t(`cashierCashExpense.categories.${confirm.category}`,EXPENSE_CATEGORY_LABELS[confirm.category])}</DialogDescription>
      </DialogHeader><p className="break-all">{t('cashierCashExpense.shiftRef','Mã ca két')}: {confirm?.shiftId}</p><p>{confirm?.description}</p><p>{t('cashierCashExpense.confirmHint','Chỉ xác nhận khoản tiền đã chi. Ghi lại cùng yêu cầu nếu chưa nhận được phản hồi; không chi tiền lần nữa.')}</p>
      <Button disabled={busy||disabled} onClick={()=>void submit()}>{t('cashierCashExpense.confirm','Xác nhận đã chi')}</Button>
    </DialogContent></Dialog>
    <Dialog open={viewOpen} onOpenChange={setViewOpen}><DialogContent><DialogHeader>
      <DialogTitle>{t('cashierCashExpense.ledger','Xem chứng từ')}</DialogTitle><DialogDescription>{clubName} · {clubId.slice(0,8)}</DialogDescription>
    </DialogHeader>
      {viewBusy&&<p role="status">{t('cashierCashExpense.loading','Đang đọc chứng từ…')}</p>}
      {viewError&&<div role="alert"><p>{t('cashierCashExpense.readError','Chưa đọc được chứng từ. Khoản chi đã xác nhận vẫn được giữ nguyên; không chi lại.')}</p><Button onClick={()=>void viewReceipt()}>{t('cashierCashExpense.readAgain','Đọc lại chứng từ')}</Button></div>}
      {expense&&<div className="space-y-2"><p className="break-all">{expense.id}</p><p>{formatVND(expense.amount_vnd)} · {t(`cashierCashExpense.categories.${expense.category}`,EXPENSE_CATEGORY_LABELS[expense.category])}</p><p>{financeBusinessToday(new Date(expense.incurred_at))}</p><p className="break-words">{expense.description}</p><p className="break-all">{t('cashierCashExpense.shiftRef','Mã ca két')}: {receipt?.shift_id}</p></div>}
    </DialogContent></Dialog>
  </section>;
}
