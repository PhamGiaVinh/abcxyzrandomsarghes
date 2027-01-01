import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DealerSalaryScreen } from "./DealerSalaryScreen";

const testState = vi.hoisted(() => ({
  rpc: vi.fn(),
  dealerId: 'dealer-1' as string|null,
  actor: 'actor-1' as string|null,
  session:{access_token:'salary-test-A'} as {access_token:string}|null,
}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:testState.actor?{id:testState.actor}:null,session:testState.session,loading:false})}));

vi.mock("@/hooks/dealer/useDealerLink", () => ({
  useDealerLink: () => ({
    dealer: testState.dealerId?{
      dealerId: testState.dealerId,
      userId: "actor-1",
      clubId: 'club',
      clubName: "HSOP",
      fullName: "Dealer Demo",
    }:null,
    isDealer: !!testState.dealerId,
    loading: false,
    source: "live",
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => testState.rpc(...args) },
}));
const closedPt={dealer_id:'dealer-1',club_id:'club',employment_type:'part_time',hourly_rate_vnd:50000,
  accrued_minutes:0,balance_vnd:0,current_shift_open:false,current_shift_start:null,recent_payments:[]};

describe("DealerSalaryScreen live PT balance", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-10T08:00:00.000Z"));
    testState.rpc.mockReset();
    testState.dealerId='dealer-1';testState.actor='actor-1';
    testState.session={access_token:'salary-test-A'};
    testState.rpc.mockImplementation(async()=>({
      data: {
        dealer_id: testState.dealerId,club_id:'club',
        employment_type: "part_time",
        hourly_rate_vnd: 100_000,
        accrued_minutes: 60,
        balance_vnd: 100_000,
        current_shift_open: true,
        current_shift_start: "2026-08-10T07:00:00.000Z",
        accrual_mode: "continuous_standby",
        standby_accrual_enabled: true,
        live_accrual_active: true,
        recent_payments: [],
      },
      error: null,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('waits for payroll evidence when a background read changes PT to FT',async()=>{
    let finish!:(value:unknown)=>void;
    const view=render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId('dealer-live-wage-balance')).toBeInTheDocument();
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'}})
      .mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    await act(()=>vi.advanceTimersByTimeAsync(5000));
    expect(testState.rpc).toHaveBeenLastCalledWith('get_my_dealer_payroll',{p_dealer_id:'dealer-1'});
    expect(screen.queryByTestId('dealer-live-wage-balance')).not.toBeInTheDocument();
    expect(screen.queryByText(/Chưa chốt bảng lương/)).not.toBeInTheDocument();
    await act(async()=>finish({data:{dealer_id:'dealer-1',has_data:false}}));
    expect(screen.getByText(/Chưa chốt bảng lương/)).toBeInTheDocument();
    view.unmount();
  });
  it('masks payroll offline, rejects an older refresh and resumes only after a new read',async()=>{
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    let finish!:(value:unknown)=>void;
    testState.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done}));
    await act(()=>vi.advanceTimersByTimeAsync(5000));
    const network=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
    fireEvent(window,new Event('offline'));
    expect(screen.queryByTestId('dealer-live-wage-balance')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Mất kết nối');
    await act(()=>vi.advanceTimersByTimeAsync(60000));
    expect(testState.rpc).toHaveBeenCalledTimes(2);
    network.mockReturnValue(true);
    testState.rpc.mockResolvedValueOnce({data:{...closedPt,balance_vnd:73700}});
    await act(async()=>{fireEvent(window,new Event('online'))});
    await act(async()=>finish({data:{...closedPt,balance_vnd:500}}));
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('73.700');
    expect(testState.rpc).toHaveBeenCalledTimes(3);
  });
  it('requires a session before reading salary for a cached user',async()=>{
    testState.session=null;
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(testState.rpc).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeVisible();
  });
  it('does not request a previous dealer profile during an account change',async()=>{
    const view=render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId('dealer-live-wage-balance')).toBeVisible();
    testState.actor='actor-2';
    view.rerender(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(testState.rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('dealer-live-wage-balance')).toBeNull();
    expect(screen.queryByText(/HSOP/)).toBeNull();
    expect(screen.getByRole('alert')).toBeVisible();
  });
  it('masks the payslip during page freeze and accepts only a fresh read on restore',async()=>{
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId('dealer-live-wage-balance')).toBeVisible();
    fireEvent(window,new PageTransitionEvent('pagehide',{persisted:true}));
    try {
      expect(screen.queryByTestId('dealer-live-wage-balance')).toBeNull();
      fireEvent(document,new Event('visibilitychange'));
      await act(()=>vi.advanceTimersByTimeAsync(15000));
      expect(testState.rpc).toHaveBeenCalledTimes(1);
    }finally{
      testState.rpc.mockResolvedValueOnce({data:{...closedPt,balance_vnd:25000}});
      fireEvent(window,new PageTransitionEvent('pageshow',{persisted:true}));
    }
    expect(screen.queryByTestId('dealer-live-wage-balance')).toBeNull();
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('25.000');
    expect(testState.rpc).toHaveBeenCalledTimes(2);
  });
  it('does not read when offline on arrival',async()=>{
    vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1000));
    expect(testState.rpc).not.toHaveBeenCalled();
  });
  it('removes saved salary on hide and waits for fresh evidence before showing it again',async()=>{
    const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'}})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:432123}});
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(document.body).toHaveTextContent('432.123');
    visibility.mockReturnValue('hidden');
    fireEvent(document,new Event('visibilitychange'));
    expect(document.body).not.toHaveTextContent('432.123');
    visibility.mockReturnValue('visible');
    fireEvent(document,new Event('visibilitychange'));
    expect(document.body).not.toHaveTextContent('432.123');
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(testState.rpc).toHaveBeenCalledTimes(3);
  });
  it('shows exact hourly VND, identifies the estimate and masks raw server errors',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{...closedPt,hourly_rate_vnd:77555}});
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(document.body).toHaveTextContent('77.555');
    expect(document.body).toHaveTextContent(/tạm tính/i);
    testState.rpc.mockResolvedValueOnce({error:{message:'sensitive context'}});
    await act(async()=>fireEvent(window,new Event('focus')));
    expect(screen.getByRole('alert')).not.toHaveTextContent('sensitive context');
  });
  it('stops projecting PT pay after checkout on the next visible five-second read',async()=>{
    const view=render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(testState.rpc).toHaveBeenCalledTimes(1);
    testState.rpc.mockResolvedValue({data:{
      dealer_id:'dealer-1',club_id:'club',employment_type:'part_time',hourly_rate_vnd:100000,
      accrued_minutes:60,balance_vnd:100055,current_shift_open:false,current_shift_start:null,
      accrual_mode:'capped_24h',standby_accrual_enabled:false,live_accrual_active:false,recent_payments:[],
    },error:null});
    await act(()=>vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('100.055');
    await act(()=>vi.advanceTimersByTimeAsync(12000));
    expect(testState.rpc).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('100.055');
    view.unmount();
    await act(()=>vi.advanceTimersByTimeAsync(60000));
    expect(testState.rpc).toHaveBeenCalledTimes(2);
  });
  it('hides stale PT pay after a failed background read and recovers on focus',async()=>{
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    testState.rpc.mockRejectedValueOnce(new Error('offline'));
    await act(()=>vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByTestId('dealer-live-wage-balance')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');
    await act(()=>vi.advanceTimersByTimeAsync(5000));
    expect(testState.rpc).toHaveBeenCalledTimes(2);
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('100.000');
  });
  it("re-renders the server-backed wage after one second", async () => {
    render(<DealerSalaryScreen />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("dealer-live-wage-balance")).toHaveTextContent("100.000");

    act(() => {
      vi.advanceTimersByTime(1_000);
    });

    expect(screen.getByTestId("dealer-live-wage-balance")).toHaveTextContent("100.027");
    expect(screen.getByText(/Đang tăng khoảng/)).toHaveTextContent("28");
  });
  it('removes salary from the previous session before verifying a replacement session for the same actor',async()=>{
    const view=render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByTestId('dealer-live-wage-balance')).toBeInTheDocument();
    testState.rpc.mockReturnValue(new Promise(()=>{}));testState.session={access_token:'salary-test-B'};
    view.rerender(<DealerSalaryScreen/>);
    expect(screen.queryByTestId('dealer-live-wage-balance')).toBeNull();
  });
  it('shows an unlinked state rather than an endless salary skeleton',async()=>{
    testState.dealerId=null;render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();});
    expect(screen.getByText('Tài khoản chưa liên kết với hồ sơ dealer nào.')).toBeInTheDocument();
    expect(testState.rpc).not.toHaveBeenCalled();
  });
  it.each([
    {dealer_id:'dealer-1',club_id:'club',employment_type:'part_time',hourly_rate_vnd:50000,accrued_minutes:0,balance_vnd:null,current_shift_open:false,recent_payments:[]},
    {error:'dealer not found or inactive'},
  ])('does not display malformed salary evidence as zero or infer Full-time',async(data)=>{
    testState.rpc.mockResolvedValueOnce({data,error:null});render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');
    expect(screen.queryByTestId('dealer-live-wage-balance')).not.toBeInTheDocument();
    expect(testState.rpc).toHaveBeenCalledTimes(1);
  });
  it.each([{dealer_id:'other'},{club_id:'other'},{balance_vnd:'0'},{balance_vnd:NaN},
    {current_shift_open:'false'},{recent_payments:[{amount_vnd:null,paid_at:'2026-08-10T07:00:00Z'}]}])('rejects wrong-scope or malformed PT financial fields',async(overrides)=>{
    testState.rpc.mockResolvedValueOnce({data:{...closedPt,...overrides},error:null});render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');expect(testState.rpc).toHaveBeenCalledTimes(1);
  });
  it('preserves a genuine server-confirmed zero PT balance',async()=>{
    testState.rpc.mockResolvedValueOnce({data:closedPt,error:null});render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('0 ₫');expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('shows only server receipt IDs on the corresponding PT payment', async () => {
    const id = 'dce1beba-07b7-4653-be91-a510129f3473';
    const payment = { amount_vnd: 50000, paid_at: '2026-08-10T07:00:00Z' };
    testState.rpc.mockResolvedValueOnce({ data: { ...closedPt, recent_payments: [
      { ...payment, payment_method: 'cash', id },
      { ...payment, payment_method: 'bank', id: 'invalid' },
      { ...payment, payment_method: 'bank_transfer' },
    ] }, error: null });
    render(<DealerSalaryScreen />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const receipt = screen.getByText(id);
    expect(receipt.closest('li')).toHaveTextContent('Tiền mặt');
    expect(screen.getAllByText(/Mã chứng từ/)).toHaveLength(1);
    expect(screen.queryByText('invalid')).not.toBeInTheDocument();
  });
  it.each([
    ['bank', 'Chuyển khoản'],
    ['bank_transfer', 'Chuyển khoản'],
    ['cash', 'Tiền mặt'],
    ['LOCAL_TEST', 'LOCAL_TEST'],
  ])('shows the server payment method %s without inferring cash',async(payment_method,label)=>{
    testState.rpc.mockResolvedValueOnce({data:{...closedPt,recent_payments:[{
      amount_vnd:300000,paid_at:'2026-08-10T07:00:00Z',payment_method,
    }]},error:null});
    render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByText(new RegExp(`· ${label}$`))).toBeInTheDocument();
    if(payment_method!=='cash') expect(screen.queryByText(/· Tiền mặt$/)).not.toBeInTheDocument();
  });
  it.each([{net_pay_vnd:null},{dealer_id:'other'},{has_data:undefined}])('does not invent a saved FT amount or identity',async(overrides)=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:400000,...overrides},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');expect(testState.rpc).toHaveBeenCalledTimes(2);
  });
  it('preserves an explicit no-saved-payslip response',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:false},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByText('Chưa chốt bảng lương tháng này')).toBeInTheDocument();
  });
  it('ignores an old membership response after switching dealer clubs',async()=>{
    let finish!:(value:unknown)=>void;
    testState.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    const view=render(<DealerSalaryScreen/>);
    testState.dealerId='dealer-2';view.rerender(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('100.000');
    await act(async()=>finish({data:{employment_type:'part_time',balance_vnd:999000,hourly_rate_vnd:0,recent_payments:[]},error:null}));
    expect(screen.getByTestId('dealer-live-wage-balance')).not.toHaveTextContent('999.000');
  });
  it('clears private salary immediately on logout',async()=>{
    const view=render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByTestId('dealer-live-wage-balance')).toBeInTheDocument();
    testState.actor=null;view.rerender(<DealerSalaryScreen/>);
    expect(screen.queryByTestId('dealer-live-wage-balance')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Đăng nhập');
  });
  it('does not label a saved draft as a finalized FT payslip',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,employment_type:'full_time',period_status:'draft',period_year:2026,period_month:8,net_pay_vnd:400000},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.queryByText('Full-time · đã chốt')).not.toBeInTheDocument();
    expect(screen.getByText('Full-time · chưa chốt')).toBeInTheDocument();
  });
  it.each([
    [undefined,'Chưa xác minh'], [null,'Chưa xác minh'], ['unknown','Chưa xác minh'],
    ['paid','Đã trả'], ['reconciled','Đã trả'], ['unpaid','Chưa trả'],
  ])('FT payment evidence %s shows only the supported status',async(payment_status,label)=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'}})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:400000,payment_status}});
    render(<DealerSalaryScreen/>);
    await act(()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText(label as string)).toBeInTheDocument();
    expect(screen.queryByText(/Số liệu do CLB chốt/)).not.toBeInTheDocument();
  });
  it('keeps missing FT salary and hours distinct from verified zero',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:400000,monthly_salary_vnd:null,total_hours:null},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByText('Lương tháng').parentElement).toHaveTextContent('Chưa có dữ liệu');
    expect(screen.getByText('Giờ làm').parentElement).toHaveTextContent('Chưa có dữ liệu');
  });
  it.each([{monthly_salary_vnd:'bad'},{total_hours:Infinity}])('rejects malformed optional FT display fields: %j',async(overrides)=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:400000,monthly_salary_vnd:400000,total_hours:8,...overrides},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');
  });
  it.each([0.25, 8.58])('shows the saved FT hours without rounding %s to tenths', async (hours) => {
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,period_status:'locked',net_pay_vnd:413077,total_hours:hours},error:null});
    render(<DealerSalaryScreen/>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByText('Giờ làm').parentElement).toHaveTextContent(hours + 'h');
  });
  it('preserves explicit zero FT salary and hours',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:0,monthly_salary_vnd:0,total_hours:0},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByText('Lương tháng').parentElement).toHaveTextContent('0 ₫');
    expect(screen.getByText('Giờ làm').parentElement).toHaveTextContent('0.0h');
  });
  it('shows saved final net including adjustments rather than the separate after-tax subtotal',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,period_status:'locked',net_pay_vnd:400000,
        net_pay_after_tax_vnd:350000,total_adjustments_vnd:50000,monthly_salary_vnd:400000,total_hours:8},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    for(const label of screen.getAllByText('Thực lãnh'))expect(label.parentElement).toHaveTextContent('400.000');
    expect(screen.getByText('Điều chỉnh').parentElement).toHaveTextContent('+50.000');
  });
  it.each(['locked','payment_prepared','paid','reconciled'])('preserves the finalized label for %s',async(status)=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,period_status:status,net_pay_vnd:400000},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByText('Full-time · đã chốt')).toBeInTheDocument();
  });
  it('does not infer finalization from a missing status',async()=>{
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockResolvedValueOnce({data:{dealer_id:'dealer-1',has_data:true,net_pay_vnd:400000},error:null});
    render(<DealerSalaryScreen/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByText('Full-time · chưa xác minh trạng thái chốt')).toBeInTheDocument();
  });
  it('bounds a hanging read, ignores late success, and supports explicit retry',async()=>{
    let finish!:(value:unknown)=>void;testState.rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    render(<DealerSalaryScreen/>);
    await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
    expect(screen.getByRole('alert')).toHaveTextContent('Quá thời gian tải lương');
    await act(async()=>finish({data:{employment_type:'part_time',balance_vnd:999000},error:null}));
    expect(screen.queryByTestId('dealer-live-wage-balance')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('100.000');expect(testState.rpc).toHaveBeenCalledTimes(2);
  });
  it('does not publish an old FT second-stage read into a new PT membership',async()=>{
    let finish!:(value:unknown)=>void;
    testState.rpc.mockResolvedValueOnce({data:{dealer_id:'dealer-1',club_id:'club',employment_type:'full_time'},error:null})
      .mockImplementationOnce(()=>new Promise(done=>{finish=done;}));
    const view=render(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    expect(testState.rpc).toHaveBeenCalledTimes(2);
    testState.dealerId='dealer-2';view.rerender(<DealerSalaryScreen/>);
    await act(async()=>{await Promise.resolve();await Promise.resolve();});
    await act(async()=>finish({data:{has_data:true,net_pay_vnd:999000},error:null}));
    expect(screen.getByTestId('dealer-live-wage-balance')).toHaveTextContent('100.000');
  });
});
