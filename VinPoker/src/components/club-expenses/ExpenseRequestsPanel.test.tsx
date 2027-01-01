import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({execute:vi.fn(),reconcile:vi.fn(),pending:null as any,owner:false,error:false,
 user:'11e8da2a-350c-4628-b0f9-999a20b81817',row:{id:'a1960000-0000-4000-8000-000000000001',club_id:'e1960000-0000-4000-8000-000000000010',submitted_by:'11e8da2a-350c-4628-b0f9-999a20b81817',category:'supplies',amount_vnd:50000,incurred_at:'2026-12-05T12:00:00+07:00',created_at:'2026-12-05T12:00:00+07:00',description:'LOCAL TEST vật tư',state:'approved',revision:2,recorded_expense_id:null}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.user},session:null})}));
vi.mock('@/hooks/clubExpenses/useExpenseRequests',()=>({useExpenseRequests:(_club:string,id:string|null)=>({contextKey:'scope',pending:f.pending,storageError:false,isPending:false,
 list:{data:f.error?undefined:{pages:[{rows:[f.row]}]},isError:f.error,isLoading:false,isFetching:false,hasNextPage:false,refetch:vi.fn()},
 detail:{data:id?{pages:[{request:f.row,actor_id:f.user,can_review:f.owner,events:[]}]}:undefined,isError:false,isLoading:false,isFetching:false,hasNextPage:false,refetch:vi.fn()},
 execute:f.execute,reconcile:f.reconcile,refresh:vi.fn()})}));
import {ExpenseRequestsPanel} from './ExpenseRequestsPanel';
const mount=()=>render(<ExpenseRequestsPanel clubId={f.row.club_id} clubName="CLB TEST" onOpenLedger={vi.fn()}/>);
beforeEach(()=>{f.owner=false;f.error=false;f.pending=null;f.row={...f.row,submitted_by:f.user,incurred_at:'2026-12-05T12:00:00+07:00',description:'LOCAL TEST vật tư',state:'approved',revision:2,recorded_expense_id:null};f.execute.mockReset();f.reconcile.mockReset();f.execute.mockResolvedValue({status:'ok',state:'recorded',request_id:f.row.id});});
afterEach(cleanup);
it('requires an explicit already-paid confirmation and prevents duplicate submissions',async()=>{
 let finish!:(x:unknown)=>void;f.execute.mockReturnValue(new Promise(r=>finish=r));mount();fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));
 const button=screen.getByRole('button',{name:'Xác nhận đã chi'});expect(button).toBeDisabled();
 fireEvent.click(screen.getByLabelText('Tôi xác nhận đã chi thực tế khoản này'));
 fireEvent.click(button);fireEvent.click(button);expect(f.execute).toHaveBeenCalledTimes(1);
 expect(f.execute).toHaveBeenCalledWith(expect.objectContaining({kind:'record',confirmedPaid:true,requestId:f.row.id,expectedRevision:2}));
 await act(async()=>{finish({status:'ok',state:'recorded',request_id:f.row.id});});
});
it('offers owner decisions only from the verified server capability',()=>{
 f.row.state='submitted';mount();fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));expect(screen.queryByRole('button',{name:'Duyệt đề nghị'})).toBeNull();
 cleanup();f.owner=true;mount();fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));expect(screen.getByRole('button',{name:'Duyệt đề nghị'})).toBeEnabled();
 expect(screen.getByRole('button',{name:'Yêu cầu bổ sung'})).toBeDisabled();
});
it('keeps an unobserved outcome pending and never automatically resends it',async()=>{
 f.pending={requestId:f.row.id,command:{kind:'record'}};f.reconcile.mockResolvedValue(null);mount();
 expect(screen.getByRole('button',{name:'Tạo đề nghị'})).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'}));
 await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('Chưa quan sát được kết quả'));expect(f.execute).not.toHaveBeenCalled();
});
it('does not present an unavailable queue as an empty verified list',()=>{
 f.error=true;mount();expect(screen.getByRole('alert')).toHaveTextContent('Không tải được đề nghị');expect(screen.queryByText('Chưa có đề nghị chi phí.')).toBeNull();
});
it('preserves the original timestamp when the requester supplements the same calendar day',async()=>{
 f.row.state='needs_info';f.row.incurred_at='2026-12-04T18:42:11Z';mount();fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));
 expect((screen.getByLabelText('Ngày phát sinh (UTC+7)') as HTMLInputElement).value).toBe('2026-12-05');
 fireEvent.change(screen.getByLabelText('Mục đích và nội dung cần duyệt'),{target:{value:'LOCAL TEST bổ sung'}});
 fireEvent.click(screen.getByRole('button',{name:'Gửi lại để duyệt'}));
 await waitFor(()=>expect(f.execute).toHaveBeenCalledWith(expect.objectContaining({kind:'resubmit',expectedRevision:2,incurredAt:'2026-12-04T18:42:11Z',description:'LOCAL TEST bổ sung'})));
});
it('does not offer requester edits to another actor',()=>{
 f.row.state='needs_info';f.row.submitted_by='another-actor';mount();fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));
 expect(screen.queryByRole('button',{name:'Gửi lại để duyệt'})).toBeNull();
});
it('requires a reason for requesting information and submits the selected server revision',async()=>{
 f.owner=true;f.row.state='submitted';mount();fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));
 const request=screen.getByRole('button',{name:'Yêu cầu bổ sung'});fireEvent.click(request);expect(f.execute).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText('Lý do hoặc nội dung cần bổ sung'),{target:{value:'LOCAL TEST thiếu hóa đơn'}});fireEvent.click(request);
 await waitFor(()=>expect(f.execute).toHaveBeenCalledWith({kind:'review',requestId:f.row.id,expectedRevision:2,decision:'needs_info',reason:'LOCAL TEST thiếu hóa đơn'}));
});
it('rejects ambiguous amounts and creates a positive integer proposal on the Vietnam calendar',async()=>{
 mount();fireEvent.click(screen.getByRole('button',{name:'Tạo đề nghị'}));
 fireEvent.change(screen.getByLabelText('Số tiền đề nghị (VND)'),{target:{value:'1e5'}});
 fireEvent.change(screen.getByLabelText('Ngày phát sinh (UTC+7)'),{target:{value:'2026-12-05'}});
 fireEvent.change(screen.getByLabelText('Mục đích và nội dung cần duyệt'),{target:{value:'LOCAL TEST đề nghị'}});
 fireEvent.click(screen.getByRole('button',{name:'Gửi đề nghị'}));expect(f.execute).not.toHaveBeenCalled();
 expect(screen.getByRole('alert')).toHaveTextContent('số tiền nguyên dương');
 fireEvent.change(screen.getByLabelText('Số tiền đề nghị (VND)'),{target:{value:'100000'}});fireEvent.click(screen.getByRole('button',{name:'Gửi đề nghị'}));
 await waitFor(()=>expect(f.execute).toHaveBeenCalledWith({kind:'submit',category:'misc',amountVnd:100000,incurredAt:'2026-12-05T12:00:00+07:00',description:'LOCAL TEST đề nghị'}));
});

it('shows the saved receipt after a conflicting record only when the refreshed detail confirms it',async()=>{
 f.execute.mockRejectedValueOnce(new Error('expense_record_stale'));
 const panel=()=> <ExpenseRequestsPanel clubId={f.row.club_id} clubName="CLB TEST" onOpenLedger={vi.fn()}/>;
 const view=render(panel());
 fireEvent.click(screen.getByRole('button',{name:/LOCAL TEST vật tư/}));
 fireEvent.click(screen.getByLabelText('Tôi xác nhận đã chi thực tế khoản này'));
 fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));
 const unknown=/Chưa xác minh được kết quả/;
 await screen.findByText(unknown);
 Object.assign(f.row,{state:'recorded',revision:3,recorded_expense_id:'a1960000-0000-4000-8000-000000000004'});
 f.pending={requestId:f.row.id};
 view.rerender(panel());
 expect(screen.getByText(unknown)).toBeInTheDocument();
 f.pending=null;
 view.rerender(panel());
 expect(screen.queryByText(unknown)).toBeNull();
 expect(screen.getByText(/Đề nghị này đã có chứng từ/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Mở chứng từ trong sổ chi phí'})).toBeEnabled();
 expect(screen.queryByRole('button',{name:'Xác nhận đã chi'})).toBeNull();
 expect(f.execute).toHaveBeenCalledTimes(1);
});
