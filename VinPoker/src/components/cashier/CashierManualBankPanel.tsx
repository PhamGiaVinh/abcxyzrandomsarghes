import {useCallback,useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {formatVND} from '@/lib/format';
import type {ManualBankDetails} from '@/lib/cashPaymentIntent';

const uuid=z.string().uuid(),money=z.number().int().safe().nonnegative();
const receipt=z.object({id:uuid,club_id:uuid,tournament_id:uuid,registration_id:uuid,bank_account_id:uuid,
  account_number:z.string(),bank_reference:z.string(),amount:money.positive(),bank_transaction_id:uuid.nullable(),
  reconciliation_state:z.enum(['pending','reconciled'])}).refine(r=>(r.reconciliation_state==='pending')===(r.bank_transaction_id===null));
const workspace=z.object({version:z.literal(1),club_id:uuid,registration_id:uuid,as_of:z.string(),pending_count:money,pending_amount:money,
  can_record:z.boolean(),can_reconcile:z.boolean(),accounts:z.array(z.object({id:uuid,club_id:uuid,label:z.string(),account_number:z.string()})),
  receipts:z.array(receipt).max(200),bank:z.object({id:uuid,club_id:uuid,amount:money.positive(),account_number:z.string(),api_verified_at:z.string().datetime({offset:true}),status:z.string()}).nullable(),
  matches:z.array(z.object({manual_receipt_id:uuid,expected_token:z.string().regex(/^[a-f0-9]{32}$/)}))});
const bankRows=z.array(z.object({bank_transaction_id:uuid,club_id:uuid.nullable(),registration_id:uuid.nullable(),amount:money.nullable(),txn_ref:z.string().nullable()})).max(200);
type Props={actorId:string;clubId:string;sessionEpoch:number;registration:{id:string;tournament_id:string;total_pay:number;received:number};
  disabled:boolean;recordAllowed?:boolean;rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>;
  onSubmit:(amount:number,details:ManualBankDetails)=>Promise<void>};
export default function CashierManualBankPanel(props:Props){
  return <Workspace key={JSON.stringify([props.actorId,props.clubId,props.sessionEpoch,props.registration.id])} {...props}/>;
}
function Workspace(props:Props){
  const {clubId,registration,disabled,onSubmit}=props,rpc=useRef(props.rpc);rpc.current=props.rpc;
  const alive=useRef(true),generation=useRef(0),locked=useRef(false);
  const [data,setData]=useState<z.infer<typeof workspace>|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false);
  const [accountId,setAccount]=useState(''),[reference,setReference]=useState(''),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false);
  const [amount,setAmount]=useState(String(Math.max(0,registration.total_pay-registration.received)));
  const [formError,setFormError]=useState(false);
  const [banks,setBanks]=useState<z.infer<typeof bankRows>|null>(null),[bankId,setBank]=useState(''),[bankError,setBankError]=useState(false),[bankLoading,setBankLoading]=useState(false);
  const load=useCallback(async(bank:string)=>{
    if(!alive.current)return;const request=++generation.current;setData(null);setError(false);
    try{const response=await observeTrackerContextRead(rpc.current('get_cashier_manual_bank_workspace_v1',{
      p_club_id:clubId,p_registration_id:registration.id,p_bank_transaction_id:bank||null}));
      if(!alive.current||request!==generation.current)return;if(response.error)throw Error('read_failed');const value=workspace.parse(response.data);
      if(value.club_id!==clubId||value.registration_id!==registration.id
        ||value.accounts.some(a=>a.club_id!==clubId)||new Set(value.accounts.map(a=>a.id)).size!==value.accounts.length
        ||value.receipts.some(r=>r.club_id!==clubId||r.registration_id!==registration.id||r.tournament_id!==registration.tournament_id)
        ||new Set(value.receipts.map(r=>r.id)).size!==value.receipts.length
        ||value.matches.some(m=>!value.receipts.some(r=>r.id===m.manual_receipt_id&&r.reconciliation_state==='pending'))
        ||(!value.bank&&value.matches.length>0)||(value.bank&&(value.bank.id!==bank||value.bank.club_id!==clubId)))throw Error('scope_mismatch');
      setData(value);
    }catch{if(alive.current&&request===generation.current)setError(true);}
  },[clubId,registration.id,registration.tournament_id]);
  useEffect(()=>{alive.current=true;void load('');return()=>{alive.current=false;};},[load]);
  const perform=async(value:number,details:ManualBankDetails)=>{
    if(disabled||locked.current)return;locked.current=true;setBusy(true);
    try{await onSubmit(value,details);if(alive.current)void load(bankId);}catch{if(alive.current)setError(true);}finally{locked.current=false;if(alive.current)setBusy(false);}
  };
  const findBanks=async()=>{
    setBankError(false);setBankLoading(true);
    try{const response=await observeTrackerContextRead(rpc.current('sepay_cashier_settlement_worklist',{p_scope:'actionable',p_limit:200}));
      if(!alive.current)return;if(response.error)throw Error('bank_read_failed');const rows=bankRows.parse(response.data);
      if(new Set(rows.map(r=>r.bank_transaction_id)).size!==rows.length)throw Error('duplicate_bank');
      setBanks(rows.filter(r=>r.club_id===clubId&&r.registration_id===registration.id&&r.amount!==null&&r.amount>0));
    }catch{if(alive.current){setBanks(null);setBankError(true);}}finally{if(alive.current)setBankLoading(false);}
  };
  const blocked=disabled||busy,canRecord=!!data?.can_record&&props.recordAllowed!==false&&registration.total_pay>registration.received;
  const selectClass='min-h-11 w-full rounded-lg border border-white/15 bg-background p-2';
  return <section aria-label="Chuyển khoản đã nhận" className="mt-4 space-y-3 rounded-xl border border-white/15 p-3 text-sm">
    <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">Chuyển khoản đã nhận</h3><button type="button" className="min-h-11 underline" onClick={()=>void load(bankId)}>Đọc lại chuyển khoản</button></div>
    <p>Ghi nhận đã nhận tiền và đối soát ngân hàng là hai bước riêng. Không chuyển tiền từ màn này.</p>
    {error?<p role="alert">Chưa xác minh được chuyển khoản. Không ghi nhận thêm; hãy đọc lại.</p>:!data?<p role="status">Đang đọc phiếu chuyển khoản…</p>:<>
      <p>Chờ đối soát toàn CLB: {data.pending_count} phiếu · <strong>{formatVND(data.pending_amount)}</strong></p>
      {data.receipts.map(r=><div key={r.id} className="rounded-lg border border-white/10 p-2"><p className="break-words">{r.bank_reference} · {formatVND(r.amount)}</p><p>{r.reconciliation_state==='pending'?'Đã ghi nhận · chờ đối soát ngân hàng':'Đã đối soát ngân hàng'}</p></div>)}
      {canRecord&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();if(blocked||!confirmed)return;
        const value=Number(amount),account=data.accounts.find(a=>a.id===(accountId||data.accounts[0]?.id)),ref=reference.trim().toUpperCase();
        if(!account||!/^\d+$/.test(amount)||!Number.isSafeInteger(value)||value<=0||!/^[A-Z0-9][A-Z0-9._/-]{3,119}$/.test(ref)){setFormError(true);return;}setFormError(false);
        void perform(value,{workflow:'manual_bank_record_v1',bank_account_id:account.id,bank_reference:ref,note:note.trim()||null});
      }}><label className="block">Tài khoản đã nhận<select className={selectClass} value={accountId||data.accounts[0]?.id||''} onChange={e=>setAccount(e.target.value)} disabled={blocked}>{data.accounts.map(a=><option key={a.id} value={a.id}>{a.label} · {a.account_number}</option>)}</select></label>
        <label className="block">Mã giao dịch chuyển khoản<input className={selectClass} value={reference} maxLength={120} required onChange={e=>setReference(e.target.value)} disabled={blocked}/></label>
        <label className="block">Số tiền chuyển khoản (VND)<input className={selectClass} inputMode="numeric" pattern="[0-9]+" value={amount} onChange={e=>setAmount(e.target.value)} disabled={blocked} required/></label>
        <label className="block">Ghi chú chuyển khoản<textarea className={selectClass} maxLength={500} value={note} onChange={e=>setNote(e.target.value)} disabled={blocked}/></label>
        <label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={blocked}/>Tôi đã kiểm tra khoản chuyển và xác nhận đã nhận tiền</label>
        {formError&&<p role="alert">Kiểm tra tài khoản, mã giao dịch và số tiền nguyên dương.</p>}
        <button type="submit" className="min-h-11 rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-40" disabled={blocked||!confirmed||!data.accounts.length}>Ghi nhận đã nhận chuyển khoản</button>
      </form>}
      {data.can_reconcile&&data.receipts.some(r=>r.reconciliation_state==='pending')&&<div className="space-y-2">
        <button type="button" className="min-h-11 rounded-lg border px-3 disabled:opacity-40" disabled={blocked||bankLoading} onClick={()=>void findBanks()}>Tìm giao dịch đã xác minh</button>
        {bankError&&<p role="alert">Chưa đọc được giao dịch ngân hàng. Không thể kết luận là không có giao dịch.</p>}
        {banks&&<><label className="block">Giao dịch ngân hàng<select className={selectClass} value={bankId} disabled={blocked} onChange={e=>{setBank(e.target.value);void load(e.target.value);}}><option value="">Chọn giao dịch để đối chiếu</option>{banks.map(b=><option key={b.bank_transaction_id} value={b.bank_transaction_id}>{formatVND(b.amount!)} · {b.txn_ref||'Chuyển khoản đã xác minh'}</option>)}</select></label>{banks.length===0&&<p>Chưa thấy giao dịch phù hợp trong danh sách đã xác minh. Không ghi khoản thu lần nữa.</p>}<p className="text-xs">Tra tối đa 200 giao dịch cần xử lý. Có thể mở Đối soát SePay để kiểm tra thêm.</p></>}
        {data.matches.map(m=>{const r=data.receipts.find(r=>r.id===m.manual_receipt_id)!;return <button key={r.id} type="button" className="min-h-11 rounded-lg border px-3 disabled:opacity-40" disabled={blocked||!data.bank} onClick={()=>void perform(r.amount,{workflow:'manual_bank_reconcile_v1',manual_receipt_id:r.id,bank_transaction_id:data.bank!.id,expected_token:m.expected_token})}>Liên kết đối soát</button>;})}
      </div>}
    </>}
  </section>;
}
