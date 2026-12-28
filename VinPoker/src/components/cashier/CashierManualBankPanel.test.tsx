import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import CashierManualBankPanel from './CashierManualBankPanel';
const actor='ab112000-0000-4000-8000-000000000001',club='cb112000-0000-4000-8000-000000000001',tour='dd112000-0000-4000-8000-000000000001',reg='ee112000-0000-4000-8000-000000000001',account='aa112000-0000-4000-8000-000000000001',manual='aa112000-0000-4000-8000-000000000002',bank='aa112000-0000-4000-8000-000000000003';
const packet=()=>({version:1,club_id:club,registration_id:reg,as_of:'2026-12-11T12:00:00Z',pending_count:0,pending_amount:0,can_record:true,can_reconcile:true,accounts:[{id:account,club_id:club,label:'TEST BANK',account_number:'TEST-ACCOUNT'}],receipts:[] as Record<string,unknown>[],bank:null,matches:[]});
const props=()=>({actorId:actor,clubId:club,sessionEpoch:1,registration:{id:reg,tournament_id:tour,total_pay:560000,received:0},disabled:false,rpc:vi.fn().mockResolvedValue({data:packet(),error:null}),onSubmit:vi.fn().mockResolvedValue(undefined)});
afterEach(cleanup);
it('submits captured manual-bank fields through the parent shared journal, never a direct money RPC',async()=>{
 const p=props();render(<CashierManualBankPanel {...p}/>);await screen.findByLabelText('Tài khoản đã nhận');
 fireEvent.change(screen.getByLabelText('Mã giao dịch chuyển khoản'),{target:{value:'TEST-560000'}});fireEvent.click(screen.getByLabelText('Tôi đã kiểm tra khoản chuyển và xác nhận đã nhận tiền'));
 fireEvent.submit(screen.getByLabelText('Số tiền chuyển khoản (VND)').closest('form')!);
 await waitFor(()=>expect(p.onSubmit).toHaveBeenCalledExactlyOnceWith(560000,{workflow:'manual_bank_record_v1',bank_account_id:account,bank_reference:'TEST-560000',note:null}));
 expect(p.rpc.mock.calls.every(c=>c[0]==='get_cashier_manual_bank_workspace_v1')).toBe(true);
});
it('keeps pending receipts and exact candidate reconciliation usable when new recording is heldOFF',async()=>{
 const p=props(),data=packet();data.can_record=false;data.pending_count=1;data.pending_amount=560000;data.receipts=[{id:manual,club_id:club,tournament_id:tour,registration_id:reg,bank_account_id:account,account_number:'TEST-ACCOUNT',bank_reference:'TEST-560000',amount:560000,reconciliation_state:'pending',bank_transaction_id:null}];
 p.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>Promise.resolve({error:null,data:name==='sepay_cashier_settlement_worklist'?[{bank_transaction_id:bank,club_id:club,registration_id:reg,amount:560000,txn_ref:'TEST-560000'}]:args.p_bank_transaction_id?{...data,bank:{id:bank,club_id:club,amount:560000,account_number:'TEST-ACCOUNT',api_verified_at:'2026-12-11T12:00:00Z',status:'unmatched'},matches:[{manual_receipt_id:manual,expected_token:'a'.repeat(32)}]}:data}));
 render(<CashierManualBankPanel {...p}/>);await screen.findByText(/Chờ đối soát toàn CLB/);expect(screen.queryByRole('button',{name:'Ghi nhận đã nhận chuyển khoản'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Tìm giao dịch đã xác minh'}));await screen.findByLabelText('Giao dịch ngân hàng');fireEvent.change(screen.getByLabelText('Giao dịch ngân hàng'),{target:{value:bank}});
 fireEvent.click(await screen.findByRole('button',{name:'Liên kết đối soát'}));
 await waitFor(()=>expect(p.onSubmit).toHaveBeenCalledWith(560000,{workflow:'manual_bank_reconcile_v1',manual_receipt_id:manual,bank_transaction_id:bank,expected_token:'a'.repeat(32)}));
});
it('blocks a mismatched club workspace and all money controls while another journal is pending',async()=>{
 const p=props();p.rpc.mockResolvedValue({data:{...packet(),club_id:actor},error:null});render(<CashierManualBankPanel {...p}/>);await screen.findByRole('alert');expect(screen.queryByRole('button',{name:'Ghi nhận đã nhận chuyển khoản'})).toBeNull();cleanup();
 p.rpc.mockResolvedValue({data:packet(),error:null});render(<CashierManualBankPanel {...p} disabled/>);const button=await screen.findByRole('button',{name:'Ghi nhận đã nhận chuyển khoản'});expect((button as HTMLButtonElement).disabled).toBe(true);
});
