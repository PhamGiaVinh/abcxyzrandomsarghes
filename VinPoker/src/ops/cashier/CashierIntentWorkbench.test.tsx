import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>({rpc:vi.fn(),gate:{state:'open' as 'open'|'closed'|'unavailable',refresh:vi.fn()}}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>mock}));
import CashierIntentWorkbench from './CashierIntentWorkbench';
const club='11111111-1111-4111-8111-111111111111',tour='22222222-2222-4222-8222-222222222222';
const receipt={ok:true,workflow:'v04_funding_v2',intent_id:'33333333-3333-4333-8333-333333333333',club_id:club,tournament_id:tour,player_id:'44444444-4444-4444-8444-444444444444',
 reference_code:'VINQ123456789ABC',quote_hash:'a'.repeat(32),quote:{version:'v04-quote-v1',buy_in:500000,rake:50000,service_fee:10000,platform_fee:0,maximum_total:560000,discounted_total:510000},
 status:'funding',expires_at:'2099-01-01T00:00:00Z',accepted:true,received:100000,applied:0,unallocated:100000,returned_unallocated_amount:0,net_received:100000,
 registration_id:null,registration_status:null,free_rake_awarded:false,refund_status:null,refunded_amount:0,net_applied:0,admission_state:'not_committed'};
const result={ok:true,workflow:'v04_intent_worklist_v2',club_id:club,tournament_id:tour,updated_at:'2026-12-07T00:00:00Z',enabled:true,page:0,limit:50,
 counts:{active:1,committed:0,cancelled:0,total:1},rows:[{player_name:'TEST customer',phone:null,member_card_id:'TEST_CARD',created_at:'2026-12-07T00:00:00Z',receipt}]};
const response=(data:unknown)=>Object.assign(Promise.resolve({data,error:null}),{abortSignal:()=>response(data)});
beforeEach(()=>{vi.clearAllMocks();mock.gate.state='open';mock.rpc.mockImplementation(()=>response(result));});
it('stops on the last full page of the selected bucket and keeps other buckets reachable',async()=>{
 const counts={active:100,committed:0,cancelled:1,total:101};
 mock.rpc.mockImplementation((_,{p_page})=>response({...result,counts,page:p_page,
  rows:Array.from({length:50},(_,i)=>({...result.rows[0],receipt:{...receipt,
   intent_id:receipt.intent_id.slice(0,-3)+String(p_page*50+i).padStart(3,'0')}}))}));
 render(<CashierIntentWorkbench clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 const next=()=>screen.getByRole('button',{name:'Trang sau báo giá'});
 await screen.findByText('Trang 1');
 fireEvent.click(next());
 await screen.findByText('Trang 2');
 expect(next()).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Tất cả · 101'}));
 await screen.findByText('Trang 1');
 fireEvent.click(next());
 await screen.findByText('Trang 2');
 expect(next()).toBeEnabled();
});
it.each(['closed','unavailable'] as const)('retains held money and return controls while blocking new funding when %s',async(state)=>{
 mock.gate.state=state;const receive=vi.fn(),giveBack=vi.fn();
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} cashEnabled returnEnabled onReceiveCash={receive} onReturnCash={giveBack}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');
 expect(screen.getByLabelText('Tiền mặt thực nhận')).toBeDisabled();
 expect(screen.getByRole('button',{name:'Ghi nhận tiền mặt cho báo giá'})).toBeDisabled();
 expect(screen.getByText(state==='closed'?'Đã đóng đăng ký. Không nhận thêm tiền; chỉ đối chiếu và xử lý các khoản đã có.':'Chưa xác minh cửa đăng ký. Không nhận thêm tiền; làm mới báo giá để kiểm tra.')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Trả tiền mặt chưa phân bổ'})).toBeEnabled();
 expect(screen.queryByRole('link',{name:'Xem đăng ký và ghế'})).toBeNull();
 expect(receive).not.toHaveBeenCalled();expect(giveBack).not.toHaveBeenCalled();
});
it.each(['pending','confirmed'])('links the committed %s admission to its exact tour and registration',async status=>{
 const registration='99999999-9999-4999-8999-999999999999';
 const paid={...receipt,status:'committed',received:560000,applied:560000,unallocated:0,net_received:560000,
  registration_id:registration,registration_status:status,net_applied:560000,admission_state:'committed'};
 mock.rpc.mockImplementation(()=>response({...result,counts:{active:0,committed:1,cancelled:0,total:1},rows:[{...result.rows[0],receipt:paid}]}));
 render(<CashierIntentWorkbench clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 fireEvent.click(screen.getByRole('button',{name:/Đã tạo buy-in/}));
 const link=await screen.findByRole('link',{name:'Xem đăng ký và ghế'});
 expect(link.getAttribute('href')).toBe('/ops/cashier/tour?club='+club+'&bookingTour='+tour+'&bookingRegistration='+registration+'&from=quote');
 expect(mock.rpc.mock.calls.every(([name])=>name==='cashier_intent_worklist_v2')).toBe(true);
});
it('identifies a server-recorded full refund and cancelled registration in quote history',async()=>{
 const refunded={...receipt,status:'committed',received:560000,applied:560000,unallocated:0,
  net_received:0,registration_id:'99999999-9999-4999-8999-999999999999',registration_status:'cancelled',
  refund_status:'paid',refunded_amount:560000,net_applied:0,admission_state:'committed'};
 mock.rpc.mockImplementation(()=>response({...result,counts:{active:0,committed:1,cancelled:0,total:1},
  rows:[{...result.rows[0],receipt:refunded}]}));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 fireEvent.click(screen.getByRole('button',{name:/Đã tạo buy-in/}));
 expect(await screen.findByText(/Đã ghi nhận hoàn 560\.000\s*₫; đăng ký đã hủy\./)).toBeTruthy();
 expect(screen.queryByRole('link',{name:'Xem đăng ký và ghế'})).toBeNull();
 expect(screen.queryByText('Đã tạo đăng ký; trạng thái ghế theo phiếu của giải.')).toBeNull();
});
it.each([false,true])('separates new incoming-bank readiness from bank-return permission (%s)',async ready=>{
 const bank={bank_transaction_id:'55555555-5555-4555-8555-555555555555',provider_txn_id:'TEST incoming readiness',amount:100000,
  account_last4:'2001',content:'TEST incoming',txn_ref:null,occurred_at:null,api_verified_at:'2026-12-07T00:00:00Z'};
 mock.rpc.mockImplementation((name:string)=>response(name==='cashier_intent_bank_candidates_v2'
  ?{ok:true,workflow:'v04_bank_candidates_v2',intent_id:receipt.intent_id,club_id:club,tournament_id:tour,enabled:true,
   updated_at:'2026-12-07T00:00:00Z',query:'',page:0,limit:20,total:1,rows:[bank]}:result));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} bankEnabled bankFundingEnabled={ready} onReceiveBank={vi.fn()}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');
 fireEvent.click(screen.getByRole('button',{name:'Ghép khoản ngân hàng vào báo giá'}));fireEvent.click(await screen.findByRole('button',{name:'Chọn khoản TEST incoming readiness'}));
 fireEvent.change(screen.getByRole('textbox',{name:'Lý do ghép khoản'}),{target:{value:'TEST exact incoming reviewed'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Chứng từ đối chiếu'}),{target:{value:'TEST original provider evidence'}});fireEvent.click(screen.getByRole('checkbox'));
 expect(screen.getByRole('button',{name:'Ghi nhận khoản ngân hàng đã chọn'}).hasAttribute('disabled')).toBe(!ready);
});
it('reads only when opened and displays the real quote/deposit identity',async()=>{
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour}/>);expect(mock.rpc).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 expect(await screen.findByText('TEST customer')).toBeInTheDocument();expect(screen.getByText(receipt.reference_code)).toBeInTheDocument();
 expect(screen.getByText(/Chưa tạo đăng ký/)).toBeInTheDocument();expect(mock.rpc.mock.calls[0][0]).toBe('cashier_intent_worklist_v2');
});
it('keeps existing liabilities visible with both gates disabled',async()=>{
 mock.rpc.mockImplementation(()=>response({...result,enabled:false}));render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 expect(await screen.findByText('TEST customer')).toBeInTheDocument();expect(screen.getByText(/Đang tắt nhận buy-in mới/)).toBeInTheDocument();
});
it('rejects a cross-club receipt instead of showing private customer or zero balances',async()=>{
 mock.rpc.mockImplementation(()=>response({...result,rows:[{...result.rows[0],receipt:{...receipt,club_id:tour}}]}));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour}/>);fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 await screen.findByRole('alert');expect(screen.queryByText('TEST customer')).toBeNull();
});
it('shows unknown on read errors and removes earlier amounts',async()=>{
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour}/>);fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 await screen.findByText('TEST customer');mock.rpc.mockImplementation(()=>Object.assign(Promise.resolve({data:null,error:{message:'offline'}}),{abortSignal:()=>Promise.resolve({data:null,error:{message:'offline'}})}));
 fireEvent.click(screen.getByRole('button',{name:'Làm mới báo giá'}));await screen.findByRole('alert');expect(screen.queryByText('TEST customer')).toBeNull();
});
it('ignores a late result after closing the panel',async()=>{
 let finish!:(v:unknown)=>void;const promise=new Promise(r=>{finish=r;});mock.rpc.mockReturnValue(Object.assign(promise,{abortSignal:()=>promise}));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour}/>);fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 await waitFor(()=>expect(mock.rpc).toHaveBeenCalledOnce());fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 await act(async()=>{finish({data:result,error:null});});expect(screen.queryByText('TEST customer')).toBeNull();
});
it('submits an accepted quote to the shared cashier command handler only once while pending',async()=>{
 let finish!:()=>void;const receive=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} cashEnabled onReceiveCash={receive}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 const input=await screen.findByRole('textbox',{name:'Tiền mặt thực nhận'});fireEvent.change(input,{target:{value:'150000'}});
 const submit=screen.getByRole('button',{name:'Ghi nhận tiền mặt cho báo giá'});fireEvent.click(submit);fireEvent.click(submit);
 expect(receive).toHaveBeenCalledExactlyOnceWith(receipt.intent_id,150000);await act(async()=>finish());
});
it.each([false,true])('does not offer funding without customer acceptance or server enablement (%s)',async disabled=>{
 mock.rpc.mockImplementation(()=>response({...result,enabled:!disabled,rows:[{...result.rows[0],receipt:{...receipt,accepted:disabled}}]}));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} cashEnabled onReceiveCash={vi.fn()}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');
 expect(screen.queryByRole('button',{name:'Ghi nhận tiền mặt cho báo giá'})).toBeNull();
});

it('reads actual cash availability before offering a return and submits the exact reviewed evidence once',async()=>{
 const available={ok:true,workflow:'v04_cash_return_available_v2',intent_id:receipt.intent_id,club_id:club,tournament_id:tour,available_cash:50000,total_unallocated:100000};
 mock.rpc.mockImplementation((name:string)=>response(name==='cashier_get_unallocated_cash_return_v2'?available:result));
 let finish!:()=>void;const giveBack=vi.fn(()=>new Promise<void>(r=>{finish=r;}));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} cashEnabled onReturnCash={giveBack}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');
 fireEvent.click(screen.getByRole('button',{name:'Trả tiền mặt chưa phân bổ'}));
 const input=await screen.findByRole('textbox',{name:'Tiền mặt thực trả'});
 fireEvent.change(input,{target:{value:'50000'}});fireEvent.change(screen.getByRole('textbox',{name:'Lý do trả tiền'}),{target:{value:'TEST customer cancels cash deposit'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Chứng từ giao tiền'}),{target:{value:'TEST customer acknowledged cash'}});
 fireEvent.click(screen.getByRole('checkbox',{name:'Đã kiểm tra người nhận và thực giao tiền mặt'}));
 const submit=screen.getByRole('button',{name:'Ghi nhận đã trả tiền mặt'});fireEvent.click(submit);fireEvent.click(submit);
 expect(giveBack).toHaveBeenCalledExactlyOnceWith(receipt.intent_id,50000,{return_action:'cancel_intent',reason:'TEST customer cancels cash deposit',evidence:'TEST customer acknowledged cash'});
 await act(async()=>finish());
});

it('opens bank review, creates only a review and records the exact existing bank request',async()=>{
 let bank:unknown={ok:true,status:'none',intent_id:receipt.intent_id,club_id:club,tournament_id:tour};
 const pending={ok:true,status:'pending_review',intent_id:receipt.intent_id,club_id:club,tournament_id:tour,player_id:receipt.player_id,
  bank_return_request_id:'55555555-5555-4555-8555-555555555555',request_id:'66666666-6666-4666-8666-666666666666',amount:100000,amount_paid:0,
  action:'cancel_intent',reason:'TEST review original bank deposit',requested_at:'2026-12-07T00:00:00Z',bank_reference:null,paid_at:null,
  source_receipts:[{movement_id:'77777777-7777-4777-8777-777777777777',bank_transaction_id:'88888888-8888-4888-8888-888888888888',amount:100000,verified_at:'2026-12-07T00:00:00Z'}]};
 mock.rpc.mockImplementation((name:string)=>response(name==='cashier_get_unallocated_bank_return_v2'?bank:result));
 const request=vi.fn(async()=>{bank=pending;}),record=vi.fn(async()=>{});
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} bankEnabled onRequestBankReview={request} onRecordBankAck={record}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');
 fireEvent.click(screen.getByRole('button',{name:'Đối soát trả ngân hàng'}));
 fireEvent.change(await screen.findByRole('textbox',{name:'Lý do đối soát ngân hàng'}),{target:{value:'TEST review original bank deposit'}});
 fireEvent.click(screen.getByRole('button',{name:'Tạo yêu cầu đối soát ngân hàng'}));
 await screen.findByText('Chờ đối soát trả ngân hàng — chưa ghi nhận chi.');expect(record).not.toHaveBeenCalled();
 expect(request).toHaveBeenCalledWith(receipt.intent_id,expect.any(String),'cancel_intent','TEST review original bank deposit');
 fireEvent.change(screen.getByRole('textbox',{name:'Mã giao dịch ngân hàng đã trả'}),{target:{value:'TEST-BANK-ACK'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Chứng từ lệnh ngân hàng'}),{target:{value:'TEST completed outside-bank receipt'}});
 fireEvent.click(screen.getByRole('checkbox',{name:'Đã đối chiếu người nhận và lệnh đã thực hiện ngoài VinPoker'}));
 fireEvent.click(screen.getByRole('button',{name:'Ghi nhận lệnh ngân hàng đã thực hiện'}));
 await waitFor(()=>expect(record).toHaveBeenCalledExactlyOnceWith(receipt.intent_id,100000,{bank_return_request_id:pending.bank_return_request_id,bank_reference:'TEST-BANK-ACK',evidence:'TEST completed outside-bank receipt'}));
});

it('keeps a rejected no-bank-funds explanation after refreshing the verified empty request',async()=>{
 mock.rpc.mockImplementation((name:string)=>response(name==='cashier_get_unallocated_bank_return_v2'
  ?{ok:true,status:'none',intent_id:receipt.intent_id,club_id:club,tournament_id:tour}:result));
 render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} bankEnabled onRequestBankReview={async()=>{throw Error('no_unallocated_bank_funds');}} onRecordBankAck={vi.fn()}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');fireEvent.click(screen.getByRole('button',{name:'Đối soát trả ngân hàng'}));
 fireEvent.change(await screen.findByRole('textbox',{name:'Lý do đối soát ngân hàng'}),{target:{value:'TEST no bank deposit'}});
 fireEvent.click(screen.getByRole('button',{name:'Tạo yêu cầu đối soát ngân hàng'}));
 await waitFor(()=>expect(mock.rpc.mock.calls.filter(([name])=>name==='cashier_get_unallocated_bank_return_v2').length).toBe(2));
 expect(screen.getByText('Không có khoản ngân hàng chưa phân bổ để tạo yêu cầu.')).toBeInTheDocument();
});
it('fails closed for a cross-club bank request even when the parent worklist is authorized',async()=>{
 mock.rpc.mockImplementation((name:string)=>response(name==='cashier_get_unallocated_bank_return_v2'
  ?{ok:true,status:'none',intent_id:receipt.intent_id,club_id:tour,tournament_id:tour}:result));
 const record=vi.fn();render(<CashierIntentWorkbench registrationState={mock.gate.state} onRegistrationRefresh={mock.gate.refresh} clubId={club} tournamentId={tour} bankEnabled onRequestBankReview={vi.fn()} onRecordBankAck={record}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));await screen.findByText('TEST customer');fireEvent.click(screen.getByRole('button',{name:'Đối soát trả ngân hàng'}));
 await screen.findByText('Chưa xác minh được yêu cầu ngân hàng. Đọc lại trước khi thao tác.');
 expect(screen.queryByRole('button',{name:'Tạo yêu cầu đối soát ngân hàng'})).toBeNull();expect(record).not.toHaveBeenCalled();
});
it.each([true,false])('shows the server waiver only for a committed registration (%s)',async awarded=>{
 const paid=awarded?510000:560000;
 const committed={...receipt,status:'committed',admission_state:'committed',registration_id:tour,
  registration_status:'paid_waiting_seat',free_rake_awarded:awarded,received:paid,applied:paid,net_received:paid,net_applied:paid,unallocated:0};
 const refunded={...committed,registration_status:'cancelled',refund_status:'paid',refunded_amount:paid,net_applied:0,net_received:0};
 mock.rpc.mockImplementation((_,{p_bucket})=>response(p_bucket==='active'?result:{...result,
  counts:{active:0,committed:2,cancelled:0,total:2},rows:[{...result.rows[0],receipt:committed},
   {...result.rows[0],receipt:{...refunded,intent_id:club,reference_code:'VINQ123456789ABD'}}]}));
 render(<CashierIntentWorkbench clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Báo giá và tiền nhận trước'}));
 await screen.findByText(receipt.reference_code);
 expect(screen.queryByText('Miễn rake')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/Đã tạo buy-in/}));
 const label=await screen.findByText('Miễn rake');
 expect(label.closest('article')).toHaveTextContent(receipt.reference_code);
 expect(label.nextElementSibling).toHaveTextContent(awarded?'Đã áp dụng':'Không áp dụng');
 expect(screen.getByText('VINQ123456789ABD').closest('article')).not.toHaveTextContent('Miễn rake');
});
