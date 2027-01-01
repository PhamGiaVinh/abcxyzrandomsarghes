import {useEffect,useRef,useState} from 'react';
import type {z} from 'zod';
import {useAuth} from '@/hooks/useAuth';
import {useExpenseRequests} from '@/hooks/clubExpenses/useExpenseRequests';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {expenseRequest,type ExpenseCommand} from '@/lib/clubExpenses/requests';
import {EXPENSE_CATEGORIES,EXPENSE_CATEGORY_LABELS,type ExpenseCategory} from '@/lib/clubExpenses/types';
import {assertFinanceCalendarRange,financeBusinessToday} from '@/lib/financeSummaryRead';
import {formatVND} from '@/lib/format';
import {Card} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {Label} from '@/components/ui/label';
import {Badge} from '@/components/ui/badge';

type Request=z.infer<typeof expenseRequest>;
type Props={clubId:string;clubName:string;onOpenLedger:(value:{expenseId:string;incurredAt:string})=>void};
const labels={submitted:'Chờ chủ CLB duyệt',needs_info:'Cần bổ sung',rejected:'Đã từ chối',approved:'Đã duyệt · chưa ghi chi',recorded:'Đã ghi nhận chi'};
const actions={submitted:'Gửi đề nghị',needs_info:'Yêu cầu bổ sung',rejected:'Từ chối',approved:'Duyệt',resubmitted:'Gửi lại đề nghị',recorded:'Xác nhận đã chi'};
const dateFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'});
const selectClass='h-10 w-full rounded-md border border-input bg-background px-3 text-sm';
export function ExpenseRequestsPanel(props:Props){
 const {user,session}=useAuth();
 return <Workspace key={JSON.stringify([user?.id,sessionReadEpoch(session),props.clubId])} {...props}/>;
}
function Workspace({clubId,clubName,onOpenLedger}:Props){
 const [selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(false),[notice,setNotice]=useState<string|{recordId:string}|null>(null);
 const [busy,setBusy]=useState(false),locked=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const api=useExpenseRequests(clubId,selected),page=api.list.data?.pages[0],packet=api.detail.data?.pages[0],row=packet?.request;
 const rows=api.list.data?.pages.flatMap(p=>p.rows)??[],blocked=busy||api.isPending||!!api.pending||api.storageError;
 const unknownResult='Chưa xác minh được kết quả. Giữ nguyên thao tác và kiểm tra lại trước khi gửi mới.';
 const message=typeof notice==='string'?notice:!notice?null:
  !api.pending&&!api.storageError&&!api.detail.isError&&selected===notice.recordId&&
  row?.id===notice.recordId&&row.club_id===clubId&&row.state==='recorded'&&row.recorded_expense_id
   ?'Đề nghị này đã có chứng từ. Mở chứng từ trong sổ chi phí để kiểm tra, không chi lại.'
   :unknownResult;
 const perform=async(command?:ExpenseCommand,recover=false):Promise<boolean>=>{
  if(locked.current)return false;locked.current=true;setBusy(true);setNotice(null);
  try{
   const receipt=recover?await api.reconcile():await api.execute(command);
   if(!alive.current)return false;
   if(!receipt){setNotice('Chưa quan sát được kết quả. Giữ nguyên thao tác để kiểm tra hoặc thử lại cùng mã.');return false;}
   setNotice(`Đã xác minh: ${labels[receipt.state]}.`);setSelected(receipt.request_id);setCreating(false);return true;
  }catch{if(alive.current)setNotice(command?.kind==='record'?{recordId:command.requestId}:unknownResult);return false;}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 };
 return <section aria-label="Đề nghị chi phí" className="min-w-0 space-y-3">
  <Card className="flex flex-wrap items-start justify-between gap-3 p-4">
   <div className="min-w-0"><h2 className="font-semibold">Đề nghị chi phí</h2><p className="text-sm text-muted-foreground">{clubName}</p>
    <p className="mt-1 text-sm text-muted-foreground">Duyệt đề nghị và xác nhận đã chi là hai bước riêng.</p></div>
   <Button disabled={blocked||!page} onClick={()=>{setCreating(true);setSelected(null);setNotice(null);}}>Tạo đề nghị</Button>
  </Card>
  {message&&<p role="status" className="rounded-md border p-3 text-sm">{message}</p>}
  {api.storageError&&<Card role="alert" className="p-3 text-sm">Không đọc được thao tác đang chờ. Chưa gửi lần ghi mới; hãy kiểm tra chứng từ trước khi tiếp tục.</Card>}
  {api.pending&&<Card className="space-y-2 border-warning/50 p-4 text-sm">
   <p className="font-medium">Có thao tác đang chờ xác minh</p><p>Kiểm tra kết quả trước khi tạo thao tác khác.</p>
   <div className="flex flex-wrap gap-2">
    <Button variant="outline" disabled={busy||api.isPending} onClick={()=>void perform(undefined,true)}>Kiểm tra kết quả</Button>
    <Button variant="outline" disabled={busy||api.isPending} onClick={()=>void perform()}>Thử lại cùng mã</Button>
    <Button variant="ghost" disabled={busy} onClick={()=>{setCreating(false);setSelected(api.pending!.requestId);}}>Mở đề nghị đang chờ</Button>
   </div>
  </Card>}
  <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]">
   <Card className="min-w-0 space-y-2 p-3">
    {api.list.isError?<div role="alert" className="text-sm">Không tải được đề nghị. <Button variant="outline" onClick={()=>void api.list.refetch()}>Tải lại</Button></div>
     :!page?<p role="status" className="p-3 text-sm text-muted-foreground">Đang xác minh danh sách…</p>
     :rows.length===0?<p className="p-3 text-sm text-muted-foreground">Chưa có đề nghị chi phí.</p>
     :rows.map(item=><button key={item.id} type="button" aria-pressed={selected===item.id&&!creating} disabled={busy||api.isPending}
       className={`w-full rounded-md border p-3 text-left hover:bg-muted/50 ${selected===item.id&&!creating?'border-primary bg-primary/5':''}`}
       onClick={()=>{setSelected(item.id);setCreating(false);setNotice(null);}}>
       <span className="block break-words font-medium">{item.description}</span><span className="mt-1 block font-semibold tabular-nums">{formatVND(item.amount_vnd)}</span>
       <span className="mt-1 block text-xs text-muted-foreground">{labels[item.state]}</span>
      </button>)}
    {api.list.hasNextPage&&<Button className="w-full" variant="outline" disabled={api.list.isFetching} onClick={()=>void api.list.fetchNextPage()}>Xem thêm đề nghị</Button>}
   </Card>
   <Card className="min-w-0 space-y-4 p-4">
    {creating?<ProposalForm key="new" disabled={blocked} onSubmit={value=>perform({kind:'submit',...value})}/>
     :!selected?<p className="text-sm text-muted-foreground">Chọn đề nghị để xem nội dung và công việc tiếp theo.</p>
     :api.detail.isError?<div role="alert">Không xác minh được đề nghị. <Button variant="outline" onClick={()=>void api.detail.refetch()}>Tải lại đề nghị</Button></div>
     :!packet?<p role="status">Đang xác minh đề nghị…</p>
     :!row?<p className="text-sm text-muted-foreground">Chưa quan sát được đề nghị trong CLB này. Nếu có thao tác đang chờ, hãy giữ mã cũ để kiểm tra lại.</p>
     :<>
      <div className="space-y-2"><Badge variant="outline">{labels[row.state]}</Badge><h3 className="break-words font-semibold">{row.description}</h3>
       <p className="text-xl font-semibold tabular-nums">{formatVND(row.amount_vnd)}</p><p className="text-sm text-muted-foreground">{EXPENSE_CATEGORY_LABELS[row.category]} · {dateFormat.format(new Date(row.incurred_at))}</p>
      </div>
      {row.state==='submitted'&&packet.can_review&&<ReviewForm key={`${row.id}:${row.revision}`} disabled={blocked||api.detail.isFetching}
        onReview={(decision,reason)=>perform({kind:'review',requestId:row.id,expectedRevision:row.revision,decision,reason})}/>}
      {row.state==='needs_info'&&row.submitted_by===packet.actor_id&&<ProposalForm key={`${row.id}:${row.revision}`} initial={row} disabled={blocked}
        onSubmit={value=>perform({kind:'resubmit',requestId:row.id,expectedRevision:row.revision,...value})}/>}
      {row.state==='approved'&&<RecordForm key={`${row.id}:${row.revision}`} disabled={blocked||api.detail.isFetching}
        onRecord={paymentSource=>perform({kind:'record',requestId:row.id,expectedRevision:row.revision,paymentSource,confirmedPaid:true})}/>}
      {row.state==='recorded'&&<Button variant="outline" onClick={()=>onOpenLedger({expenseId:row.recorded_expense_id!,incurredAt:row.incurred_at})}>Mở chứng từ trong sổ chi phí</Button>}
      <div className="border-t pt-3"><h4 className="mb-2 text-sm font-semibold">Lịch sử xử lý</h4><ol className="max-h-80 space-y-3 overflow-y-auto text-sm" tabIndex={0} aria-label="Lịch sử đề nghị">
       {api.detail.data?.pages.flatMap(p=>p.events).map(event=><li key={event.revision} className="border-l-2 pl-3"><p className="font-medium">{actions[event.action]}</p>
        <p className="text-xs text-muted-foreground">{dateFormat.format(new Date(event.created_at))}</p>{event.reason&&<p className="whitespace-pre-wrap break-words">{event.reason}</p>}
       </li>)}
      </ol>{api.detail.hasNextPage&&<Button variant="outline" disabled={api.detail.isFetching} onClick={()=>void api.detail.fetchNextPage()}>Xem lịch sử trước</Button>}</div>
     </>}
   </Card>
  </div>
 </section>;
}
type Draft={category:ExpenseCategory;amountVnd:number;incurredAt:string;description:string};
function ProposalForm({initial,disabled,onSubmit}:{initial?:Request;disabled:boolean;onSubmit:(value:Draft)=>Promise<boolean>}){
 const [category,setCategory]=useState<ExpenseCategory>(initial?.category??'misc'),[amount,setAmount]=useState(initial?String(initial.amount_vnd):'');
 const initialDay=initial?financeBusinessToday(new Date(initial.incurred_at)):financeBusinessToday();
 const [day,setDay]=useState(initialDay),[description,setDescription]=useState(initial?.description??''),[error,setError]=useState(false);
 return <form className="space-y-3" onSubmit={async e=>{e.preventDefault();if(disabled)return;
  try{assertFinanceCalendarRange(day,day);}catch{setError(true);return;}
  const value=Number(amount);if(!/^\d+$/.test(amount)||!Number.isSafeInteger(value)||value<=0||!description.trim()){setError(true);return;}
  setError(false);await onSubmit({category,amountVnd:value,description:description.trim(),incurredAt:initial&&day===initialDay?initial.incurred_at:`${day}T12:00:00+07:00`});
 }}>
  <h3 className="font-semibold">{initial?'Bổ sung đề nghị':'Nội dung đề nghị'}</h3>
  <fieldset disabled={disabled} className="space-y-3">
   <div><Label htmlFor="proposal-category">Loại chi phí</Label><select id="proposal-category" className={selectClass} value={category} onChange={e=>setCategory(e.target.value as ExpenseCategory)}>
    {EXPENSE_CATEGORIES.map(c=><option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[c]}</option>)}</select></div>
   <div className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor="proposal-amount">Số tiền đề nghị (VND)</Label><Input id="proposal-amount" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)} required/></div>
    <div><Label htmlFor="proposal-day">Ngày phát sinh (UTC+7)</Label><Input id="proposal-day" type="date" value={day} onChange={e=>setDay(e.target.value)} required/></div></div>
   <div><Label htmlFor="proposal-description">Mục đích và nội dung cần duyệt</Label><Textarea id="proposal-description" maxLength={2000} value={description} onChange={e=>setDescription(e.target.value)} required/></div>
   {error&&<p role="alert" className="text-sm text-destructive">Kiểm tra ngày, số tiền nguyên dương và nội dung đề nghị.</p>}
   <Button type="submit">{initial?'Gửi lại để duyệt':'Gửi đề nghị'}</Button>
  </fieldset>
 </form>;
}
function ReviewForm({disabled,onReview}:{disabled:boolean;onReview:(decision:'approved'|'rejected'|'needs_info',reason:string)=>Promise<boolean>}){
 const [reason,setReason]=useState('');
 return <div className="space-y-3"><Label htmlFor="proposal-reason">Lý do hoặc nội dung cần bổ sung</Label>
  <Textarea id="proposal-reason" maxLength={2000} value={reason} disabled={disabled} onChange={e=>setReason(e.target.value)}/>
  <div className="flex flex-wrap gap-2"><Button disabled={disabled} onClick={()=>void onReview('approved',reason)}>Duyệt đề nghị</Button>
   <Button variant="outline" disabled={disabled||!reason.trim()} onClick={()=>void onReview('needs_info',reason)}>Yêu cầu bổ sung</Button>
   <Button variant="outline" disabled={disabled||!reason.trim()} onClick={()=>void onReview('rejected',reason)}>Từ chối đề nghị</Button></div>
 </div>;
}
function RecordForm({disabled,onRecord}:{disabled:boolean;onRecord:(source:'cash'|'bank')=>Promise<boolean>}){
 const [confirmed,setConfirmed]=useState(false),[source,setSource]=useState<'cash'|'bank'>('cash');
 return <form className="space-y-3 rounded-md border p-3" onSubmit={e=>{e.preventDefault();if(!disabled&&confirmed)void onRecord(source);}}>
  <p className="text-sm">Chỉ xác nhận sau khi đã chi thực tế. Thao tác này ghi sổ, không thực hiện chuyển khoản.</p>
  <Label htmlFor="proposal-payment">Phương thức đã chi</Label><select id="proposal-payment" className={selectClass} disabled={disabled} value={source} onChange={e=>setSource(e.target.value as 'cash'|'bank')}>
   <option value="cash">Tiền mặt</option><option value="bank">Chuyển khoản</option></select>
  <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={disabled} onChange={e=>setConfirmed(e.target.checked)}/>Tôi xác nhận đã chi thực tế khoản này</label>
  <Button type="submit" disabled={disabled||!confirmed}>Xác nhận đã chi</Button>
 </form>;
}
