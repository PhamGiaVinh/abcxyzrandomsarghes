import * as XLSX from 'xlsx';
import { exportToExcel } from '@/lib/exportExcel';
vi.mock('@/lib/exportExcel', {spy:true});
vi.mock('xlsx', async (original) => ({...await original<typeof import('xlsx')>(), writeFile: vi.fn()}));
import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {formatVND} from '@/lib/format';
import type {DealerPayrollRow} from '@/hooks/useDealerPayroll';
import type {PayrollSaveIntent} from '@/lib/payrollSaveIntent';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({rpc:vi.fn(),failure:vi.fn(),actor:'actor' as string|null,session:{access_token:'TEST payroll old session'},pending:null as PayrollSaveIntent|null,lookup:vi.fn(),cancel:vi.fn(),persist:vi.fn(),rows:[] as DealerPayrollRow[],save:vi.fn(),success:vi.fn(),fetch:vi.fn().mockResolvedValue(undefined),saved:vi.fn(),adjustments:vi.fn(),payment:vi.fn()}));
vi.mock('@/lib/payrollSaveIntent',()=>({
 readPayrollSaveIntent:(_storage:unknown,scope:PayrollSaveIntent)=>state.pending?.actorId===scope.actorId&&state.pending.clubId===scope.clubId&&state.pending.year===scope.year&&state.pending.month===scope.month?state.pending:null,
 persistPayrollSaveIntent:(_storage:unknown,scope:PayrollSaveIntent)=>{state.persist();state.pending={...scope,version:1,requestId:'33333333-3333-4333-8333-333333333333'};return state.pending;},
 clearPayrollSaveIntent:()=>{state.pending=null;},
}));
vi.mock('sonner',()=>({toast:{success:state.success,error:state.failure}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:state.rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:state.actor?{id:state.actor}:null,session:state.session,isAdmin:false})}));
vi.mock('@/hooks/useOperatorClubs',()=>({useOperatorClubs:()=>({scope:[]})}));
vi.mock('@/hooks/useFtPayrollStatements',()=>({useFtPayrollStatements:()=>({availability:'legacy',refresh:vi.fn()})}));
vi.mock('@/hooks/usePayrollStatementTelegramDelivery',()=>({usePayrollStatementTelegramDelivery:()=>({})}));
vi.mock('@/hooks/useDealerPayroll',async(importOriginal)=>({...await importOriginal<typeof import('@/hooks/useDealerPayroll')>(),
  useDealerPayroll:()=>({data:state.rows,period:{start:'',end:''},loading:false,error:null,fetchPayroll:state.fetch}),getSavedPayroll:state.saved,savePayrollWithIntent:state.save,getPayrollSaveReceipt:state.lookup,cancelUnresolvedPayrollSave:state.cancel,
  loadPayrollAdjustments:state.adjustments,getPaymentRecord:state.payment,addPayrollAdjustment:(...args:unknown[])=>state.rpc(...args),deletePayrollAdjustment:(...args:unknown[])=>state.rpc(...args)}));
import DealerPayrollTab from './DealerPayrollTab';
beforeEach(()=>{vi.clearAllMocks();state.actor='actor';state.session={access_token:'TEST payroll old session'};state.pending=null;state.lookup.mockResolvedValue(null);state.rows=[];state.saved.mockRejectedValue(new Error('LOCAL 503'));state.adjustments.mockResolvedValue({});state.payment.mockResolvedValue(null);});
function editablePayroll(){
  state.saved.mockResolvedValue({periodId:null,status:null,records:[]});
  state.rows=[{dealer_id:'dealer',full_name:'LOCAL TEST dealer',employment_type:'part_time',shifts:[],
    monthly_salary_vnd:0,hourly_rate_vnd:0,standard_hours_per_shift:8,ot_multiplier:1.5,standard_shifts_per_month:26,
    total_shifts:0,total_hours:0,regular_hours:0,ot_hours:0,base_salary_vnd:0,regular_pay_vnd:0,ot_pay_vnd:0,gross_pay_vnd:0,
    total_adjustments_vnd:0,tips_amount_vnd:0,bhxh_deduction_vnd:0,bhyt_deduction_vnd:0,bhtn_deduction_vnd:0,pit_deduction_vnd:0,net_pay_vnd:0,net_pay_after_tax_vnd:0}];
}
describe('payroll saved-state availability',()=>{

  it('preserves numeric hours in the exported payroll workbook', async () => {
    editablePayroll();
    Object.assign(state.rows[0], {total_shifts: 1, total_hours: 8.58, regular_hours: 8.56, ot_hours: 0.02});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]} />);
    const labels=(await import('@/i18n')).default;
    await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
    fireEvent.click(screen.getByRole('button',{name:name=>name.includes(labels.t('paySummary.export'))}));
    await waitFor(() => expect(XLSX.writeFile).toHaveBeenCalledOnce());
    const book = vi.mocked(XLSX.writeFile).mock.calls[0][0];
    const saved = XLSX.read(XLSX.write(book, {type:'array', bookType:'xlsx'}));
    const [names, cells] = XLSX.utils.sheet_to_json<(string|number)[]>(saved.Sheets['Bảng lương'], {header:1});
    expect(['Tổng giờ','Giờ chuẩn','OT'].map(name => cells[names.indexOf(name)])).toEqual([8.58, 8.56, 0.02]);
  });

  it('identifies current shift evidence without treating it as a saved payroll snapshot', async () => {
    editablePayroll();
    state.rows[0].shifts = [{ attendance_id: 'overnight-shift', check_in_time: '2026-11-18T16:00:00Z',
      check_out_time: '2026-11-18T19:00:00Z', total_worked_minutes: 180, regular_minutes: 120,
      overtime_minutes: 60, shift_hours: 3, regular_hours: 2, ot_hours: 1, is_overnight: true }];
    state.saved.mockResolvedValue({ periodId: 'period', status: 'locked',
      records: [{ ...state.rows[0], id: 'saved', club_id: 'club', period_id: 'period', status: 'pending' }] });
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]} />);
    fireEvent.click(await screen.findByText('Nguồn ca làm'));
    expect(screen.getByText(/Phiếu đã lưu chưa có bản chụp từng ca/)).toBeVisible();
    expect(screen.getByText('Mã ca overnight-shift')).toBeVisible();
    expect(screen.getByText('Qua đêm · 120 phút thường · 60 phút OT')).toBeVisible();
  });
  it.each(['full_time','part_time'] as const)('totals only visible %s rows in the section subtotal without changing period totals',async employment_type=>{
    editablePayroll();
    const base=state.rows[0];
    state.rows=[{...base,employment_type,dealer_id:'visible',full_name:'VISIBLE TEST',total_hours:2,regular_hours:2,regular_pay_vnd:100000,gross_pay_vnd:100000,net_pay_vnd:100000,net_pay_after_tax_vnd:100000},
      {...base,employment_type,dealer_id:'hidden',full_name:'HIDDEN TEST',total_hours:8,regular_hours:8,regular_pay_vnd:400000,gross_pay_vnd:400000,net_pay_vnd:400000,net_pay_after_tax_vnd:400000}];
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'VISIBLE'}});
    const subtotal=screen.getByText((await import('@/i18n')).default.t('payDetail.subtotal',{type:employment_type==='full_time'?'FT':'PT'})).closest('tr')!;
    expect(within(subtotal).getAllByText('2 giờ')).toHaveLength(2);
    expect(subtotal).not.toHaveTextContent('10 giờ');
    const cellText=within(subtotal).getAllByRole('cell').map(cell=>cell.textContent);
    expect(cellText).toContain(formatVND(100000));
    expect(cellText).not.toContain(formatVND(500000));
    expect(screen.getAllByText('10 giờ').length).toBeGreaterThan(0); // whole-period summary remains unfiltered
    expect(state.save).not.toHaveBeenCalled();
  });
  it.each([false,true])('allows a scoped adjustment after leaving an unresolved old-club dialog (return=%s)',async(returnToOriginal)=>{
    editablePayroll();state.saved.mockImplementation(async(clubId:string)=>({periodId:`period-${clubId}`,status:'draft',records:[{...state.rows[0],id:`saved-${clubId}`,club_id:clubId,period_id:`period-${clubId}`,status:'pending'}]}));
    let finish!:(value:unknown)=>void;state.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    render(<DealerPayrollTab clubIds={['club','other']} clubs={[{id:'club',name:'TEST A'},{id:'other',name:'TEST B'}]}/>);
 await choosePayrollClub("TEST A");
    fireEvent.click(await screen.findByTitle('Điều chỉnh'));
    fireEvent.change(screen.getByPlaceholderText('VD: 500000'),{target:{value:'1000'}});
    fireEvent.click(screen.getByRole('button',{name:'Thêm'}));
    fireEvent.click(screen.getByRole('button',{name:'Huỷ'}));
    Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
    try {
      fireEvent.keyDown(screen.getAllByRole('combobox')[0],{key:'ArrowDown'});
      fireEvent.click(await screen.findByRole('option',{name:'TEST B'}));
      await waitFor(()=>expect(state.fetch).toHaveBeenLastCalledWith('other',expect.any(String),expect.any(String)));
      await screen.findByTitle('Điều chỉnh');
      if(returnToOriginal){
        fireEvent.keyDown(screen.getAllByRole('combobox')[0],{key:'ArrowDown'});
        fireEvent.click(await screen.findByRole('option',{name:'TEST A'}));
        await waitFor(()=>expect(state.fetch).toHaveBeenLastCalledWith('club',expect.any(String),expect.any(String)));
      }
      fireEvent.click(await screen.findByTitle('Điều chỉnh'));
      fireEvent.change(screen.getByPlaceholderText('VD: 500000'),{target:{value:'2000'}});
      expect(screen.getByRole('button',{name:'Thêm'})).toBeEnabled();
      await act(async()=>finish({id:'old-adjustment'}));
      expect(state.success).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue('2000')).toBeInTheDocument();
    } finally {Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView');}
  });
  it.each(['success','failure'])('ignores old-account adjustment deletion %s',async(outcome)=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    state.adjustments.mockResolvedValue({dealer:[{id:'adjustment',adjustment_type:'BONUS',amount_vnd:1000,reason:'LOCAL TEST'}]});
    let finish!:(value:unknown)=>void;let fail!:(reason:Error)=>void;
    state.rpc.mockImplementationOnce(()=>new Promise((resolve,reject)=>{finish=resolve;fail=reject;}));
    const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};const view=render(<DealerPayrollTab {...props}/>);
    fireEvent.click(await screen.findByTitle('Xóa'));expect(state.rpc).toHaveBeenCalledWith('adjustment');
    state.actor='second';view.rerender(<DealerPayrollTab {...props}/>);
    await screen.findByTitle('Xóa');const reads=state.saved.mock.calls.length;
    await act(async()=>{if(outcome==='failure')fail(new Error('LOCAL old delete failure'));else finish(undefined);});
    expect(state.success).not.toHaveBeenCalled();expect(state.failure).not.toHaveBeenCalled();
    expect(state.saved).toHaveBeenCalledTimes(reads);
  });
  it('refreshes and confirms an adjustment when its account and period remain current',async()=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    state.rpc.mockResolvedValueOnce({id:'adjustment'});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    fireEvent.click(await screen.findByTitle('Điều chỉnh'));
    fireEvent.change(screen.getByPlaceholderText('VD: 500000'),{target:{value:'1000'}});
    const reads=state.saved.mock.calls.length;
    fireEvent.click(screen.getByRole('button',{name:'Thêm'}));
    await waitFor(()=>expect(state.success).toHaveBeenCalledWith('Đã thêm điều chỉnh'));
    expect(state.saved.mock.calls.length).toBeGreaterThan(reads);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it.each(['account','session','failure'])('ignores an adjustment completion from the previous %s',async(kind)=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    let finish!:(value:unknown)=>void;let fail!:(reason:Error)=>void;
    state.rpc.mockImplementationOnce(()=>new Promise((resolve,reject)=>{finish=resolve;fail=reject;}));
    const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};const view=render(<DealerPayrollTab {...props}/>);
    fireEvent.click(await screen.findByTitle('Điều chỉnh'));
    fireEvent.change(screen.getByPlaceholderText('VD: 500000'),{target:{value:'1000'}});
    fireEvent.click(screen.getByRole('button',{name:'Thêm'}));
    expect(state.rpc).toHaveBeenCalledWith('saved','BONUS',1000,'BONUS','actor');
    if(kind==='session')state.session={access_token:'TEST payroll replacement session'};else state.actor='second';
    view.rerender(<DealerPayrollTab {...props}/>);
    fireEvent.click(await screen.findByTitle('Điều chỉnh'));
    const reads=state.saved.mock.calls.length;
    await act(async()=>{if(kind==='failure')fail(new Error('LOCAL old adjustment failure'));else finish({id:'adjustment'});});
    expect(state.success).not.toHaveBeenCalled();expect(state.failure).not.toHaveBeenCalled();
    expect(state.saved).toHaveBeenCalledTimes(reads);
    expect(screen.getByRole('dialog',{name:'Thêm điều chỉnh'})).toBeInTheDocument();
  });
  it('does not truncate the payroll status and provisional-hours explanation on narrow cards',async()=>{
    editablePayroll();render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    const note=await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
    expect(note).not.toHaveClass('truncate');
    expect(screen.getByText('Trạng thái bảng lương')).not.toHaveClass('truncate');
    expect(screen.getByText('Chưa lưu')).not.toHaveClass('truncate');
  });
  it('labels an open-shift standard-hours preview as provisional rather than a running clock',async()=>{
    editablePayroll();state.rows[0].total_hours=8;state.rows[0].regular_hours=8;state.rows[0].total_shifts=1;
    state.rows[0].shifts=[{attendance_id:'attendance',check_in_time:'2026-10-20T11:59:00Z',check_out_time:null,
      shift_hours:8,regular_hours:8,ot_hours:0,is_overnight:false,total_worked_minutes:0,overtime_minutes:0,regular_minutes:0}];
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    expect(await screen.findByText(/Chưa lưu — tạm tính/)).toBeInTheDocument();
    expect(screen.getByText(/ca chưa checkout — giờ tạm tính theo ca chuẩn/)).toBeInTheDocument();
    expect(screen.queryByText(/chi phí có thể đang tăng sai/)).not.toBeInTheDocument();
  });
  it('does not replace an empty saved period with a newly calculated live dealer',async()=>{
    editablePayroll();state.rows[0].full_name='LIVE ONLY NOT IN SAVED SNAPSHOT';
    state.saved.mockResolvedValue({periodId:'period',status:'paid',records:[]});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    await waitFor(()=>expect(state.payment).toHaveBeenCalled());
    await waitFor(()=>expect(screen.queryByText(/Đang xác minh trạng thái kỳ lương/)).not.toBeInTheDocument());
    expect(screen.queryAllByText('LIVE ONLY NOT IN SAVED SNAPSHOT')).toHaveLength(0);
  });
  it.each([
    ['draft','Gửi duyệt'],['submitted','Duyệt bảng lương'],['approved','Khoá sổ'],
    ['rejected','Sửa lại và gửi duyệt'],['submitted','Từ chối'],
  ])('fences old-account %s/%s failures without leaking a stale toast',async(status,label)=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status,records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    let finish!:(value:unknown)=>void;state.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};const view=render(<DealerPayrollTab {...props}/>);
    const button=await screen.findByRole('button',{name:label});
    if(label==='Từ chối')fireEvent.change(screen.getByPlaceholderText('Nhập lý do từ chối...'),{target:{value:'LOCAL TEST'}});
    fireEvent.click(button);expect(state.rpc).toHaveBeenCalledTimes(1);
    state.actor='second';view.rerender(<DealerPayrollTab {...props}/>);
    await screen.findByRole('button',{name:label});
    await act(async()=>finish({data:null,error:new Error('LOCAL old account failure')}));
    expect(state.success).not.toHaveBeenCalled();expect(state.failure).not.toHaveBeenCalled();
  });
  it.each(['account','session'])('ignores a submit completion from the previous %s',async(kind)=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    let finish!:(value:unknown)=>void;state.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};
    const view=render(<DealerPayrollTab {...props}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Gửi duyệt'}));
    if(kind==='account')state.actor='second';else state.session={access_token:'TEST payroll new session'};
    view.rerender(<DealerPayrollTab {...props}/>);
    await screen.findByRole('button',{name:'Gửi duyệt'});
    await act(async()=>finish({data:true,error:null}));
    expect(state.success).not.toHaveBeenCalled();expect(state.failure).not.toHaveBeenCalled();
  });
  it('serializes same-tick submit requests',async()=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    let finish!:(value:unknown)=>void;state.rpc.mockImplementation(()=>new Promise(done=>{finish=done;}));
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    const button=await screen.findByRole('button',{name:'Gửi duyệt'});
    act(()=>{fireEvent.click(button);fireEvent.click(button);});
    const calls=state.rpc.mock.calls.length;
    await act(async()=>finish({data:true,error:null}));
    expect(calls).toBe(1);
  });
  it('does not show a successful submit after an actual helper receives false',async()=>{
    editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
    state.rpc.mockResolvedValue({data:false,error:null});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Gửi duyệt'}));
    await waitFor(()=>expect(state.failure).toHaveBeenCalledWith(expect.stringContaining('Trạng thái kỳ lương')));
    expect(state.success).not.toHaveBeenCalled();
    expect(screen.getByRole('button',{name:'Gửi duyệt'})).toBeInTheDocument();
  });
  it('recovers a committed save after reload through lookup without resubmitting',async()=>{
    editablePayroll();const now=new Date();
    state.pending={version:1,actorId:'actor',clubId:'club',year:now.getFullYear(),month:now.getMonth()+1,requestId:'33333333-3333-4333-8333-333333333333'};
    state.lookup.mockResolvedValue({ok:true,outcome:'saved',periodId:'2236ec97-2f12-402f-8912-025d238d5618',savedCount:1});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    await screen.findByRole('button',{name:'Lưu bảng lương'});
    expect(state.lookup).toHaveBeenCalledTimes(1);expect(state.save).not.toHaveBeenCalled();expect(state.persist).not.toHaveBeenCalled();expect(state.pending).toBeNull();
  });
  it('holds an unresolved reloaded request and explicitly cancels without another save',async()=>{
    editablePayroll();const now=new Date();
    const pending={version:1 as const,actorId:'actor',clubId:'club',year:now.getFullYear(),month:now.getMonth()+1,requestId:'33333333-3333-4333-8333-333333333333'};state.pending=pending;
    state.cancel.mockResolvedValue({ok:true,outcome:'cancelled',periodId:null,savedCount:0});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    const cancel=await screen.findByRole('button',{name:'Hủy request chưa xác minh'});await waitFor(()=>expect(cancel).toBeEnabled());
    expect(state.fetch).not.toHaveBeenCalled();expect(state.save).not.toHaveBeenCalled();
    fireEvent.click(cancel);await screen.findByRole('button',{name:'Lưu bảng lương'});
    expect(state.cancel).toHaveBeenCalledWith(pending);expect(state.save).not.toHaveBeenCalled();expect(state.persist).not.toHaveBeenCalled();
  });
  it('does not send a save when intent persistence fails',async()=>{
    editablePayroll();state.persist.mockImplementationOnce(()=>{throw new Error('LOCAL storage unavailable');});
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Lưu bảng lương'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh');expect(state.save).not.toHaveBeenCalled();
  });
  it('ignores an old-account save completion without success toast or stale refresh',async()=>{
    editablePayroll();let finish!:(value:unknown)=>void;state.save.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};const view=render(<DealerPayrollTab {...props}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Lưu bảng lương'}));
    state.actor='second';view.rerender(<DealerPayrollTab {...props}/>);
    await screen.findByRole('button',{name:'Lưu bảng lương'});
    await act(async()=>finish({periodId:'2236ec97-2f12-402f-8912-025d238d5618',savedCount:1}));
    expect(state.success).not.toHaveBeenCalled();expect(state.fetch).toHaveBeenCalledTimes(2);
  });
  it('serializes same-tick saves',async()=>{
    editablePayroll();let finish!:(value:unknown)=>void;state.save.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    const button=await screen.findByRole('button',{name:'Lưu bảng lương'});
    act(()=>{fireEvent.click(button);fireEvent.click(button);});expect(state.save).toHaveBeenCalledTimes(1);
    await act(async()=>finish({periodId:'2236ec97-2f12-402f-8912-025d238d5618',savedCount:1}));
  });
  it('blocks an unknown save result until a fresh read',async()=>{
    editablePayroll();state.save.mockRejectedValue(new Error('LOCAL lost response'));
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Lưu bảng lương'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được kết quả lưu');
    expect(state.success).not.toHaveBeenCalled();expect(state.save).toHaveBeenCalledTimes(1);
  });
  it('does not continue old-account secondary reads after an account change',async()=>{
    let resolveOld!:(value:unknown)=>void;
    state.saved.mockImplementationOnce(()=>new Promise(done=>{resolveOld=done;})).mockImplementation(()=>new Promise(()=>{}));
    const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};
    const view=render(<DealerPayrollTab {...props}/>);
    await waitFor(()=>expect(state.saved).toHaveBeenCalledTimes(1));
    state.actor='second';view.rerender(<DealerPayrollTab {...props}/>);
    await waitFor(()=>expect(state.saved).toHaveBeenCalledTimes(2));
    await act(async()=>resolveOld({periodId:'old-paid',status:'paid',records:[]}));
    expect(state.adjustments).not.toHaveBeenCalled();expect(state.payment).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Đang xác minh trạng thái kỳ lương');
  });
  it('clears private operational UI on logout and starts no new read',async()=>{
    state.actor=null;render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    expect(screen.getByRole('alert')).toHaveTextContent('Đăng nhập');expect(state.saved).not.toHaveBeenCalled();
  });
  it('requires an explicit switch when the operator club scope is replaced',async()=>{
    state.saved.mockImplementation(()=>new Promise(()=>{}));
    const view=render(<DealerPayrollTab clubIds={['a']} clubs={[{id:'a',name:'A TEST'}]}/>);
    await waitFor(()=>expect(state.saved).toHaveBeenCalledWith('a',expect.any(Number),expect.any(Number)));
    view.rerender(<DealerPayrollTab clubIds={['b']} clubs={[{id:'b',name:'B TEST'}]}/>);
    expect(state.saved).not.toHaveBeenCalledWith('b',expect.any(Number),expect.any(Number));
    await choosePayrollClub('B TEST');
    await waitFor(()=>expect(state.saved).toHaveBeenLastCalledWith('b',expect.any(Number),expect.any(Number)));
  });
  it.each(['adjustments','payment'] as const)('blocks operations when the %s read fails',async(kind)=>{
    state.saved.mockResolvedValue({periodId:'period',status:'paid',records:[]});
    state[kind].mockRejectedValue(new Error('LOCAL secondary 503'));
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không xác minh được trạng thái kỳ lương');
    expect(screen.getByRole('button',{name:'Tải lại kỳ lương'})).toBeEnabled();
  });
  it('blocks the operational screen when saved period status cannot be verified',async()=>{
    render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không xác minh được trạng thái kỳ lương');
    expect(screen.getByRole('button',{name:'Tải lại kỳ lương'})).toBeEnabled();
    expect(screen.queryByText('Lưu bảng lương')).not.toBeInTheDocument();
  });
});

it('refreshes the monthly wage preview and saved state while idle without a manual click',async()=>{
 vi.useFakeTimers();editablePayroll();
 const view=render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
 try{
  await act(async()=>vi.advanceTimersByTimeAsync(1));expect(state.fetch).toHaveBeenCalledTimes(1);
  await act(async()=>vi.advanceTimersByTimeAsync(5000));expect(state.fetch).toHaveBeenCalledTimes(2);
  expect(state.save).not.toHaveBeenCalled();
 }finally{view.unmount();vi.useRealTimers();}
});

it('keeps frozen FT money after the next automatic live preview changes',async()=>{
 vi.useFakeTimers();editablePayroll();const base=state.rows[0];
 const frozen={...base,employment_type:'full_time',gross_pay_vnd:100000,net_pay_vnd:100000,net_pay_after_tax_vnd:100000,
   id:'saved',club_id:'club',period_id:'period',status:'pending'};
 state.rows=[{...base,employment_type:'full_time'}];state.saved.mockResolvedValue({periodId:'period',status:'paid',records:[frozen]});
 const view=render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
 try{
  await act(async()=>vi.advanceTimersByTimeAsync(1));
  state.rows=[{...base,employment_type:'full_time',gross_pay_vnd:9000000,net_pay_vnd:9000000,net_pay_after_tax_vnd:9000000}];
  await act(async()=>vi.advanceTimersByTimeAsync(5000));expect(state.fetch).toHaveBeenCalledTimes(2);
  expect(screen.getAllByText(/100\.000\s*₫/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/9\.000\.000\s*₫/)).not.toBeInTheDocument();expect(state.save).not.toHaveBeenCalled();
 }finally{view.unmount();vi.useRealTimers();}
});
it('pauses monthly polling while an adjustment dialog contains operator input',async()=>{
 vi.useFakeTimers();editablePayroll();state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
 const view=render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
 try{
  await act(async()=>vi.advanceTimersByTimeAsync(1));fireEvent.click(screen.getByTitle('Điều chỉnh'));
  fireEvent.change(screen.getByPlaceholderText('VD: 500000'),{target:{value:'17000'}});
  await act(async()=>vi.advanceTimersByTimeAsync(10000));expect(state.fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('dialog',{name:'Thêm điều chỉnh'})).toBeInTheDocument();
  expect(screen.getByPlaceholderText('VD: 500000')).toHaveValue(17000);expect(state.save).not.toHaveBeenCalled();
 }finally{view.unmount();vi.useRealTimers();}
});
it.each([
 ['locked','Chuẩn bị chi trả',null],
 ['payment_prepared','Xác nhận đã chi trả','Mã/tham chiếu thanh toán...'],
 ['paid','Đối soát',null],
] as const)('resumes report verification after a stalled %s payment operation',async(status,label,placeholder)=>{
 vi.useFakeTimers();editablePayroll();state.saved.mockResolvedValue({periodId:'period',status,records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});state.rpc.mockImplementation(()=>new Promise(()=>{}));
 const view=render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
 try{
  await act(async()=>vi.advanceTimersByTimeAsync(1));
  if(placeholder)fireEvent.change(screen.getByPlaceholderText(placeholder),{target:{value:'LOCAL TEST reference'}});
  fireEvent.click(screen.getByRole('button',{name:label}));
  await act(async()=>vi.advanceTimersByTimeAsync(20001));
  await act(async()=>vi.advanceTimersByTimeAsync(5001));
  expect(state.fetch.mock.calls.length).toBeGreaterThan(1);
  expect(state.success).not.toHaveBeenCalled();expect(state.rpc).toHaveBeenCalledTimes(1);
 }finally{view.unmount();vi.useRealTimers();}
});
it.each([
 ['locked','Chuẩn bị chi trả',null,'actor'],['payment_prepared','Xác nhận đã chi trả','Mã/tham chiếu thanh toán...','actor'],['paid','Đối soát',null,'actor'],
 ['locked','Chuẩn bị chi trả',null,'session'],['payment_prepared','Xác nhận đã chi trả','Mã/tham chiếu thanh toán...','session'],['paid','Đối soát',null,'session'],
] as const)('ignores late %s payment completion after %s context replacement',async(status,label,placeholder,replacement)=>{
 editablePayroll();state.saved.mockResolvedValue({periodId:'period',status,records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
 let finish!:(value:unknown)=>void;state.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
 const props={clubIds:['club'],clubs:[{id:'club',name:'TEST'}]};const view=render(<DealerPayrollTab {...props}/>);
 const button=await screen.findByRole('button',{name:label});if(placeholder)fireEvent.change(screen.getByPlaceholderText(placeholder),{target:{value:'LOCAL TEST reference'}});fireEvent.click(button);
 if(replacement==='actor')state.actor='second';else state.session={access_token:'TEST payroll replacement session'};
 view.rerender(<DealerPayrollTab {...props}/>);await screen.findByRole('button',{name:label});
 await act(async()=>finish({data:status==='locked'?'11111111-1111-4111-8111-111111111111':true,error:null}));
 expect(state.success).not.toHaveBeenCalled();expect(state.fetch).toHaveBeenCalledTimes(2);
});
it('allows payment in a newly selected club while ignoring the old club completion',async()=>{
 editablePayroll();state.saved.mockImplementation(async(clubId:string)=>({periodId:`period-${clubId}`,status:'locked',records:[{...state.rows[0],id:`saved-${clubId}`,club_id:clubId,period_id:`period-${clubId}`,status:'pending'}]}));
 let finish!:(value:unknown)=>void;state.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
 const view=render(<DealerPayrollTab clubIds={['club','other']} clubs={[{id:'club',name:'TEST A'},{id:'other',name:'TEST B'}]}/>);
 await choosePayrollClub("TEST A");
 fireEvent.click(await screen.findByRole('button',{name:'Chuẩn bị chi trả'}));
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 try{
  fireEvent.keyDown(screen.getAllByRole('combobox')[0],{key:'ArrowDown'});fireEvent.click(await screen.findByRole('option',{name:'TEST B'}));
  await waitFor(()=>expect(state.fetch).toHaveBeenLastCalledWith('other',expect.any(String),expect.any(String)));
  expect(await screen.findByRole('button',{name:'Chuẩn bị chi trả'})).toBeEnabled();
  await act(async()=>finish({data:'11111111-1111-4111-8111-111111111111',error:null}));
  expect(state.success).not.toHaveBeenCalled();
 }finally{await act(async()=>finish({data:'11111111-1111-4111-8111-111111111111',error:null}));view.unmount();Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView');}
});

it('keeps the selected payroll period while changing the payment language',async()=>{
 const i18n=(await import('@/i18n')).default;
 editablePayroll();
 state.saved.mockResolvedValue({periodId:'period',status:'payment_prepared',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
 const view=render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
 try{
  const field=await screen.findByPlaceholderText('Mã/tham chiếu thanh toán...');
  fireEvent.change(field,{target:{value:'TEST-REF'}});
  for(const [language,label] of [['en','Confirm payment'],['zh-CN','确认已付款'],['ja','支払いを確定'],['ko','지급 확인'],['th','ยืนยันการจ่ายเงิน'],['vi','Xác nhận đã chi trả']]){
   await act(async()=>{await i18n.changeLanguage(language)});
   expect(await screen.findByRole('button',{name:label})).toBeVisible();
   expect(screen.getByDisplayValue('TEST-REF')).toBe(field);
  }
  fireEvent.change(field,{target:{value:'  '}});
  await act(async()=>{await i18n.changeLanguage('en')});
  fireEvent.click(await screen.findByRole('button',{name:'Confirm payment'}));
  expect(state.failure).toHaveBeenCalledWith('Enter the payment reference.');
  expect(state.rpc).not.toHaveBeenCalled();
 }finally{view.unmount();await i18n.changeLanguage('vi')}
});

it.each([['paid','CLB đã ghi chi'],['reconciled','Đã đối soát'],['future','Chưa xác định trạng thái']])('shows saved net pay without suggesting a new payment for %s',async(status,label)=>{
  editablePayroll();
  state.saved.mockResolvedValue({periodId:'period',status,records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending',net_pay_after_tax_vnd:10895001,net_pay_vnd:10895001}]});
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  await screen.findByText('Trạng thái bảng lương');
  expect(screen.queryByText('Cần chuẩn bị chi trả')).toBeNull();
  const summary=within(screen.getByRole('region',{name:'Tổng quan kỳ lương'}));
  expect(summary.getByRole("heading",{name:/TEST Tháng \d+\/\d{4}/})).toBeVisible();
  expect(summary.getByText(label)).toBeVisible();
  expect(summary.getByText('Tổng thực lãnh')).toBeVisible();
  expect(summary.getAllByText(formatVND(10895001),{normalizer:s=>s}).length).toBeGreaterThanOrEqual(2);
  expect(state.rpc).not.toHaveBeenCalled();
});

it('keeps offsetting dealer discrepancies visible and includes exactly 20 overtime hours',async()=>{
  editablePayroll();
  const row={...state.rows[0],net_pay_after_tax_vnd:100000};
  state.rows=[{...row,ot_hours:20,net_pay_vnd:110000},{...row,dealer_id:'other',full_name:'TEST TWO',net_pay_vnd:90000}];
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  expect(await screen.findByText('1 người từ 20 giờ OT')).toBeVisible();
  expect(screen.getByText(/2 dealer có thực lãnh khác tổng sau thuế và điều chỉnh/)).toBeVisible();
  expect(screen.queryByText('Không phát hiện chênh lệch')).toBeNull();
  expect(state.rpc).not.toHaveBeenCalled();
});

it('identifies the inclusive overtime filter and the per-section net pay order',async()=>{
  editablePayroll();
  const base=state.rows[0];
  state.rows=[{...base,ot_hours:20},{...base,dealer_id:'below',full_name:'Below threshold',ot_hours:19.99}];
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
  const labels=(await import('@/i18n')).default;
  const ot=screen.getByRole('button',{name: name=>name.startsWith(labels.t('payFilters.high_ot'))});
  fireEvent.click(ot);
  expect(ot).toHaveAttribute('aria-pressed','true');
  expect(screen.getAllByText('LOCAL TEST dealer').length).toBeGreaterThan(0);
  expect(screen.queryByText('Below threshold')).toBeNull();
  const sort=screen.getByRole('button',{name:labels.t('payFilters.sort')});
  fireEvent.click(sort);
  expect(sort).toHaveAttribute('aria-pressed','true');
  fireEvent.change(screen.getByRole('textbox',{name:labels.t('payFilters.search')}),{target:{value:'no such person'}});
  expect(screen.getByText(labels.t('payFilters.none'))).toBeVisible();
});

it.each(['full_time','part_time'] as const)('aligns each payroll subtotal with its %s header and shows the exact rate',async employment_type=>{
  editablePayroll();
  const row={...state.rows[0],employment_type,base_salary_vnd:1234567,hourly_rate_vnd:45450,
    gross_pay_vnd:600000,regular_pay_vnd:570000,ot_hours:2,ot_pay_vnd:30000,net_pay_after_tax_vnd:540000,
    total_adjustments_vnd:-17000,net_pay_vnd:523000};
  state.rows=[row];
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
  const table=screen.getByText(row.full_name).closest('table')!;
  const [head,person,subtotal]=within(table).getAllByRole('row');
  const columns=within(head).getAllByRole('columnheader');
  const cells=within(subtotal).getAllByRole('cell');
  expect(cells).toHaveLength(columns.length);
  expect(within(person).getAllByRole('cell')).toHaveLength(columns.length);
  const labels=(await import('@/i18n')).default;
  for(const [key,value] of Object.entries({net_pay:523000,gross_pay:600000,adjustments:-17000,ot_pay:30000,net_after_tax:540000})){
    const i=columns.findIndex(c=>c.textContent===labels.t('payDetail.'+key));
    expect(cells[i].textContent).toBe(formatVND(value));
    expect(within(person).getAllByRole('cell')[i].textContent).toBe(formatVND(value));
  }
  expect(person.textContent).toContain(formatVND(employment_type==='full_time'?1234567:45450));
});

it('shows every warning in a long group, preserves Vietnamese shift time and resets disclosure on close',async()=>{
  editablePayroll();
  const row=state.rows[0];
  state.rows=Array.from({length:12},(_,i)=>({...row,dealer_id:'d'+i,full_name:'Dealer '+i,
    shifts:[{attendance_id:'shift'+i,check_in_time:'2026-10-20T18:15:00Z',check_out_time:null,
      shift_hours:8,regular_hours:8,ot_hours:0,total_worked_minutes:480,regular_minutes:480,overtime_minutes:0,is_overnight:false}]}));
  const labels=(await import('@/i18n')).default;
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
  const toggle=screen.getByRole('button',{name:labels.t('payAlerts.title',{n:12,g:1})});
  fireEvent.click(toggle);
  const list=screen.getByRole('list',{name:labels.t('payAlerts.open')});
  expect(within(list).getAllByRole('listitem')).toHaveLength(10);
  expect(list).toHaveTextContent('01:15');
  fireEvent.click(screen.getByRole('button',{name:labels.t('payAlerts.more',{n:2})}));
  expect(within(list).getAllByRole('listitem')).toHaveLength(12);
  expect(within(list).getByText('Dealer 11')).toBeVisible();
  fireEvent.click(toggle);
  expect(list).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(within(screen.getByRole('list',{name:labels.t('payAlerts.open')})).getAllByRole('listitem')).toHaveLength(10);
  expect(state.rpc).not.toHaveBeenCalled();
});

it('displays one deduction consistently across the row and both alert groups', async()=>{
  editablePayroll();
  state.saved.mockResolvedValue({periodId:'period',status:'draft',records:[{...state.rows[0],id:'saved',club_id:'club',period_id:'period',status:'pending'}]});
  state.adjustments.mockResolvedValue({dealer:[{id:'adjustment',adjustment_type:'DEDUCTION',amount_vnd:550000,reason:'TEST ONLY'}]});
  const labels=(await import('@/i18n')).default;
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  await screen.findByTitle('Xóa');
  fireEvent.click(screen.getByRole('button',{name:labels.t('payAlerts.title',{n:2,g:2})}));
  for(const key of ['largeAdj','negativeAdj']){
    expect(screen.getByRole('list',{name:labels.t('payAlerts.'+key)}).textContent).toContain(formatVND(-550000));
  }
  expect(screen.getByRole('table').textContent).toContain(formatVND(-550000));
  expect(state.rpc).not.toHaveBeenCalled();
});

it('exports only visible payroll rows in the selected group and rank order',async()=>{
  const exportRows=vi.mocked(exportToExcel).mockClear();
  editablePayroll();
  const base=state.rows[0];
  state.rows=[{...base,dealer_id:'ft',full_name:'An FT',employment_type:'full_time'},
    {...base,dealer_id:'pt1',full_name:'An One',net_pay_vnd:12},
    {...base,dealer_id:'pt2',full_name:'An Two',net_pay_vnd:80},
    {...base,dealer_id:'pt3',full_name:'Other',net_pay_vnd:100}];
  const labels=(await import('@/i18n')).default;
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]}/>);
  await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
  const download=screen.getByRole('button',{name:name=>name.includes(labels.t('paySummary.export'))});
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'An'}});
  fireEvent.click(screen.getByRole('button',{name:labels.t('payFilters.sort')}));
  fireEvent.click(download);
  expect((exportRows.mock.calls[0][0] as DealerPayrollRow[]).map(row=>row.dealer_id)).toEqual(['ft','pt2','pt1']);
  fireEvent.click(screen.getByRole('button',{name:/^PT 3/}));
  expect(screen.queryByText('An FT')).toBeNull();
  fireEvent.click(download);
  expect((exportRows.mock.calls[1][0] as DealerPayrollRow[]).map(row=>row.dealer_id)).toEqual(['pt2','pt1']);
  fireEvent.click(screen.getByRole('button',{name:/^FT 1/}));
  expect(screen.queryByText('An One')).toBeNull();
  fireEvent.click(download);
  expect((exportRows.mock.calls[2][0] as DealerPayrollRow[]).map(row=>row.dealer_id)).toEqual(['ft']);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'absent'}});
  expect(download).toBeDisabled();
  fireEvent.click(download);
  expect(exportRows).toHaveBeenCalledTimes(3);
  expect(state.rpc).not.toHaveBeenCalled();
});

async function choosePayrollClub(name:string){
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 try{
  fireEvent.keyDown(screen.getByRole('combobox',{name:'Chọn CLB'}),{key:'ArrowDown'});
  fireEvent.click(await screen.findByRole('option',{name}));
 }finally{Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView')}
}
it('does not read a default payroll before explicit selection or after the selected club is removed',async()=>{
 editablePayroll();
 const list=[{id:'club',name:'TEST A'},{id:'other',name:'TEST B'},{id:'outside',name:'Outside'}];
 const view=render(<DealerPayrollTab clubIds={['club','other']} clubs={list}/>);
 expect(state.fetch).not.toHaveBeenCalled();
 expect(state.saved).not.toHaveBeenCalled();
 await choosePayrollClub('TEST B');
 await waitFor(()=>expect(state.fetch).toHaveBeenCalledWith('other',expect.any(String),expect.any(String)));
 await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
 state.fetch.mockClear();
 view.rerender(<DealerPayrollTab clubIds={['club']} clubs={list}/>);
 expect(screen.queryByText('Chưa lưu — tạm tính, chưa chốt giờ công')).toBeNull();
 expect(screen.getByRole('combobox',{name:'Chọn CLB'})).toBeVisible();
 expect(state.fetch).not.toHaveBeenCalled();
 await choosePayrollClub('TEST A');
 await waitFor(()=>expect(state.fetch).toHaveBeenCalledWith('club',expect.any(String),expect.any(String)));
});

it("localizes dealer hours and carries rounded minutes without changing payroll", async () => {
  const i18n = (await import('@/i18n')).default;
  editablePayroll();
  Object.assign(state.rows[0], { total_shifts: 1, total_hours: 7.999, regular_hours: 7.98, ot_hours: 0.019 });
  const view = render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]} />);
  try {
    await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
    const dealer = screen.getByText('LOCAL TEST dealer').closest('tr')!;
    for (const [language, total, regular, overtime] of [
      ['vi','8 giờ','7 giờ 59 phút','1 phút'],
      ['en','8 h','7 h 59 min','1 min'],
      ['zh-CN','8小时','7小时59分钟','1分钟'],
      ['ja','8時間','7時間59分','1分'],
      ['ko','8시간','7시간 59분','1분'],
      ['th','8 ชม.','7 ชม. 59 นาที','1 นาที'],
    ]) {
      await act(async () => { await i18n.changeLanguage(language); });
      const subtotal = screen.getByText(i18n.t('payDetail.subtotal',{type:'PT'})).closest('tr')!;
      for (const row of [dealer,subtotal]) {
        for (const label of [total,regular,overtime]) expect(within(row).getByText(label)).toBeVisible();
      }
      expect(screen.getAllByText(overtime).length).toBeGreaterThan(2);
      expect(screen.getAllByText(total).length).toBeGreaterThan(2);
    }
    expect(state.rows[0]).toMatchObject({ total_hours: 7.999, regular_hours: 7.98, ot_hours: 0.019 });
    expect(state.save).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    await i18n.changeLanguage('vi');
  }
});

it("separates overtime hours from overtime pay for the whole period while filtering", async () => {
  editablePayroll();
  const base = state.rows[0];
  state.rows = [
    {...base, full_name:'Dealer A', total_hours:10.25, regular_hours:8, ot_hours:2.25, ot_pay_vnd:135000},
    {...base, full_name:'Dealer B', dealer_id:'other', total_hours:8.5, regular_hours:8, ot_hours:0.5, ot_pay_vnd:30000},
  ];
  render(<DealerPayrollTab clubIds={['club']} clubs={[{id:'club',name:'TEST'}]} />);
  await screen.findByText('Chưa lưu — tạm tính, chưa chốt giờ công');
  const summary = screen.getByText('Tổng OT').parentElement!;
  expect(within(summary).getByText('2 giờ 45 phút')).toBeVisible();
  const money = screen.getAllByText('Tiền OT').find(el => el.tagName === 'DIV')!.parentElement!;
  expect(money).toHaveTextContent(formatVND(165000).replace(/\s/g,' '));
  fireEvent.change(screen.getByRole('textbox'), {target:{value:'Dealer B'}});
  expect(within(summary).getByText('2 giờ 45 phút')).toBeVisible();
  const subtotal = screen.getByText((await import('@/i18n')).default.t('payDetail.subtotal',{type:'PT'})).closest('tr')!;
  expect(within(subtotal).getByText('30 phút')).toBeVisible();
  expect(subtotal).toHaveTextContent(formatVND(30000).replace(/\s/g,' '));
  expect(state.save).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});
