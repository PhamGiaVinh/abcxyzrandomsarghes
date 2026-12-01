import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ManualBankRecordPanel,ManualBankReconciliationPanel,ManualBankPendingSummary} from './ManualBankReceiptPanel';
import {manualBankJournalKey,readManualBankJournal,type ManualBankIntent} from '@/lib/manualBankIntent';
import {cashPaymentJournalKey} from '@/lib/cashPaymentIntent';

const id=(n:number)=>`37110000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),tour=id(3),registration=id(4),account=id(5),manual=id(6),bank=id(7),movement=id(8);
const fixture=()=>({version:1,club_id:club,registration_id:null as string|null,as_of:'2026-11-30T16:00:00Z',pending_count:1,pending_amount:100000,can_record:true,can_reconcile:true,
 accounts:[{id:account,club_id:club,label:'TEST BANK A',account_number:'TEST_ACCOUNT_A'}],
 receipts:[{id:manual,club_id:club,tournament_id:tour,registration_id:registration,bank_account_id:account,account_number:'TEST_ACCOUNT_A',
 bank_reference:'FT-100K-TEST',amount:100000,note:null,created_at:'2026-11-30T16:00:00Z',bank_transaction_id:null,
 reconciliation_state:'pending',reference_code:'VINREG-TEST',tournament_name:'TEST tour'}],
 bank:null as null|{id:string;club_id:string;amount:number;account_number:string;status:string;api_verified_at:string;txn_ref:string|null;provider_txn_id:string;reference_code:string},
 matches:[] as Array<{manual_receipt_id:string;expected_token:string}>});
const target={id:registration,tournament_id:tour,remaining:100000,reference_code:'VINREG-TEST'};
const locks=Object.getOwnPropertyDescriptor(navigator,'locks');
beforeEach(()=>{localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,fn:()=>unknown)=>fn()}});});
afterEach(()=>{cleanup();vi.restoreAllMocks();localStorage.clear();Reflect.deleteProperty(document,'hidden');
 if(locks)Object.defineProperty(navigator,'locks',locks);else Reflect.deleteProperty(navigator,'locks');});
describe('manual bank operator flow',()=>{
 it('keeps one intent after an unknown reply and recovers the same receipt after reload without another payment',async()=>{
  let committed:ManualBankIntent|null=null;const resolved=vi.fn();
  const rpc=vi.fn(async(name:string,args:Record<string,unknown>)=>{
   if(name==='get_cashier_manual_bank_workspace_v1')return{data:{...fixture(),registration_id:args.p_registration_id as string|null},error:null};
   const intent=args.p_intent as ManualBankIntent;
   if(args.p_action==='record'){committed=intent;return{data:null,error:{message:'response lost'}};}
   expect(intent).toEqual(committed);
   return{data:{ok:true,intent,status:'recorded',result:{ok:true,manual_receipt_id:manual,movement_id:movement,amount:100000,
    received:100000,remaining:0,payment_state:'paid',reconciliation_state:'pending'}},error:null};
  });
  const first=render(<ManualBankRecordPanel actorId={actor} clubId={club} epoch={1} rpc={rpc} registration={target} onRecorded={resolved}/>);
  fireEvent.click(screen.getByRole('button',{name:'Đã nhận chuyển khoản, SePay chưa về'}));
  await screen.findByRole('option',{name:'TEST BANK A · TEST_ACCOUNT_A'});
  fireEvent.change(screen.getByLabelText('Số tiền chuyển khoản đã nhận (VND)'),{target:{value:'100000'}});
  fireEvent.change(screen.getByLabelText('Mã giao dịch ngân hàng'),{target:{value:' ft-100k-test '}});
  fireEvent.click(screen.getByRole('button',{name:'Ghi chuyển khoản đã nhận'}));
  await screen.findByText(/Chưa xác minh được kết quả/);
  expect(readManualBankJournal(localStorage,actor,club)?.intent).toEqual(committed);
  expect(screen.getByLabelText('Số tiền chuyển khoản đã nhận (VND)')).toBeDisabled();first.unmount();
  render(<ManualBankRecordPanel actorId={actor} clubId={club} epoch={2} rpc={rpc} registration={null} onRecorded={resolved}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Kiểm tra phiếu đang chờ'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra phiếu đang chờ'}));
  await waitFor(()=>expect(resolved).toHaveBeenCalledTimes(1));
  expect(readManualBankJournal(localStorage,actor,club)?.state).toBe('settled');
  expect(rpc.mock.calls.filter(([name,args])=>name==='resolve_cashier_manual_bank_intent_v1'&&args.p_action==='record')).toHaveLength(1);
  expect(rpc.mock.calls.filter(([name])=>name==='get_cashier_manual_bank_workspace_v1')).toHaveLength(2);
 });
 it('blocks recording a bank receipt while a cash request is unresolved',async()=>{
  localStorage.setItem(cashPaymentJournalKey(actor,club),JSON.stringify({state:'pending',intent:{actor_id:actor,club_id:club,
   tournament_id:tour,registration_id:registration,amount:100000,request_id:id(9)}}));
  const rpc=vi.fn(async(_name:string,args:Record<string,unknown>)=>({data:{...fixture(),registration_id:args.p_registration_id as string|null},error:null}));
  render(<ManualBankRecordPanel actorId={actor} clubId={club} epoch={1} rpc={rpc} registration={target} onRecorded={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Đã nhận chuyển khoản, SePay chưa về'}));
  await screen.findByRole('option',{name:'TEST BANK A · TEST_ACCOUNT_A'});
  expect(screen.getByRole('button',{name:'Ghi chuyển khoản đã nhận'})).toBeDisabled();
  expect(localStorage.getItem(manualBankJournalKey(actor,club))).toBeNull();
 });
 it('does not display a late private account response after switching clubs',async()=>{
  let release!:(value:{data:ReturnType<typeof fixture>;error:null})=>void;
  const delayed=new Promise<{data:ReturnType<typeof fixture>;error:null}>(resolve=>{release=resolve;});
  const rpc=vi.fn((_name:string,args:Record<string,unknown>)=>args.p_club_id===club?delayed:Promise.resolve({data:{...fixture(),registration_id:registration,club_id:id(20),
   pending_count:0,pending_amount:0,accounts:[{id:id(21),club_id:id(20),label:'TEST BANK B',account_number:'TEST_ACCOUNT_B'}],receipts:[]},error:null}));
  const view=render(<ManualBankRecordPanel actorId={actor} clubId={club} epoch={1} rpc={rpc} registration={target} onRecorded={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Đã nhận chuyển khoản, SePay chưa về'}));
  view.rerender(<ManualBankRecordPanel actorId={actor} clubId={id(20)} epoch={1} rpc={rpc} registration={target} onRecorded={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Đã nhận chuyển khoản, SePay chưa về'}));
  await screen.findByRole('option',{name:'TEST BANK B · TEST_ACCOUNT_B'});
  await act(async()=>release({data:{...fixture(),registration_id:registration},error:null}));
  expect(screen.queryByRole('option',{name:'TEST BANK A · TEST_ACCOUNT_A'})).not.toBeInTheDocument();
 });
 it('keeps mismatched existing receipts pending and never offers a second receipt',async()=>{
  const data=fixture();data.receipts[0].amount=50000;data.pending_amount=50000;
  data.bank={id:bank,club_id:club,amount:100000,account_number:'TEST_ACCOUNT_A',status:'unmatched',txn_ref:null,provider_txn_id:'FT-100K-TEST',api_verified_at:data.as_of,reference_code:'VINREG-TEST'};
  const rpc=vi.fn(async()=>({data,error:null}));
  render(<ManualBankReconciliationPanel actorId={actor} clubId={club} epoch={1} rpc={rpc} bankId={bank} onReconciled={vi.fn()} onNewTransfer={vi.fn()}/>);
  await screen.findByText(/Số tiền hoặc tài khoản chưa khớp/);
  expect(screen.queryByRole('button',{name:'Ghép vào phiếu đã thu'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/Chưa ghi thu/})).not.toBeInTheDocument();
  expect(rpc).toHaveBeenCalledTimes(1);
 });
 it('submits association only and confirms the exact returned bank identity',async()=>{
  const data=fixture();data.bank={id:bank,club_id:club,amount:100000,account_number:'TEST_ACCOUNT_A',status:'unmatched',txn_ref:null,provider_txn_id:'FT-100K-TEST',api_verified_at:data.as_of,reference_code:'VINREG-TEST'};
  data.matches=[{manual_receipt_id:manual,expected_token:'a'.repeat(32)}];const resolved=vi.fn();
  const rpc=vi.fn(async(name:string,args:Record<string,unknown>)=>name==='get_cashier_manual_bank_workspace_v1'?{data,error:null}
   :{data:{ok:true,intent:args.p_intent,status:'recorded',result:{ok:true,manual_receipt_id:manual,bank_transaction_id:bank,amount:100000,reconciliation_state:'reconciled'}},error:null});
  render(<ManualBankReconciliationPanel actorId={actor} clubId={club} epoch={1} rpc={rpc} bankId={bank} onReconciled={resolved}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Ghép vào phiếu đã thu'}));
  await waitFor(()=>expect(resolved).toHaveBeenCalledTimes(1));
  const intent=rpc.mock.calls.find(([name])=>name==='resolve_cashier_manual_bank_intent_v1')?.[1].p_intent as ManualBankIntent;
  expect(intent).toMatchObject({operation:'reconcile',manual_receipt_id:manual,bank_transaction_id:bank});
  expect(intent).not.toHaveProperty('amount');
 });
 it('uses server totals for all outstanding periods and keeps an unavailable read distinct from zero',async()=>{
  const data=fixture();data.pending_count=205;data.pending_amount=20500000;
  const rpc=vi.fn(async()=>({data,error:null}));const view=render(<ManualBankPendingSummary actorId={actor} clubId={club} epoch={1} rpc={rpc}/>);
  await screen.findByText(/205 phiếu/);expect(screen.getByText(/20\.500\.000/)).toBeInTheDocument();
  view.unmount();render(<ManualBankPendingSummary actorId={actor} clubId={club} epoch={2} rpc={async()=>({data:null,error:{message:'unavailable'}})}/>);
  await screen.findByRole('alert');expect(screen.queryByText(/^0 phiếu/)).not.toBeInTheDocument();
 });
});
