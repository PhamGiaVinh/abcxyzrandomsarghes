import i18n from "@/i18n";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DealerPayrollTabV2 from "./DealerPayrollTabV2";
import DealerPtWageTab from "./DealerPtWageTab";

const testState = vi.hoisted(() => ({
  actor: '11111111-1111-4111-8111-111111111111',
  auth: { isAdmin: true, isClubAdmin: false, isClubOwner: false },
  rpc: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ ...testState.auth,
  user: { id: testState.actor }, session: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => testState.rpc(...args) },
}));

vi.mock("./DealerPayrollTab", () => ({
  default: ({ clubIds }: {clubIds: string[]}) => <div>Monthly {clubIds.join(',')}</div>,
}));

const clubs = [{ id: "club-1", name: "HSOP" }];

describe("DealerPtWageTab policy control", () => {
  afterEach(() => {cleanup();vi.useRealTimers();});
  beforeEach(() => {
    testState.auth = { isAdmin: true, isClubAdmin: false, isClubOwner: false };
    testState.rpc.mockReset();
    testState.rpc.mockImplementation((fn: string) => {
      if (fn === "get_club_pt_wages") {
        return Promise.resolve({
          data: {
            dealers: [],
            accrual_mode: "capped_24h",
            standby_accrual_enabled: false,
          },
          error: null,
        });
      }
      if (fn === "get_dealer_pt_wage_global_accrual_policy") {
        return Promise.resolve({ data: { future_club_enabled: false }, error: null });
      }
      if (fn === "set_dealer_pt_wage_accrual_policy") {
        return Promise.resolve({ data: {}, error: null });
      }
      if (fn === "set_all_approved_dealer_pt_wage_accrual") {
        return Promise.resolve({ data: {}, error: null });
      }
      return Promise.resolve({ data: {}, error: null });
    });
  });

  it('waits for selection and clears PT policy when access to B disappears', async () => {
    const both = [...clubs, { id: 'club-2', name: 'Test B' }];
    const tab = (ids: string[], rows = both) => <DealerPtWageTab clubIds={ids} clubs={rows} />;
    const view = render(tab(['club-1','club-2'], clubs));
    expect(testState.rpc).not.toHaveBeenCalled();
    view.rerender(tab(['club-1','club-2']));
    expect(testState.rpc).not.toHaveBeenCalled();
    Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
    try {
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
      fireEvent.click(await screen.findByRole('option', { name: 'Test B' }));
      await waitFor(() => expect(testState.rpc).toHaveBeenCalledWith('get_club_pt_wages', { p_club_id: 'club-2' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Bật tích lũy liên tục' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      view.rerender(tab(['club-1']));
      expect(screen.getByRole('combobox')).not.toHaveTextContent('Test B');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(testState.rpc).not.toHaveBeenCalledWith('get_club_pt_wages', { p_club_id: 'club-1' });
    } finally { Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView'); }
  });

  it('keeps B across payroll tabs and clears the selection on account change', async () => {
    const rows = [...clubs, { id: 'club-2', name: 'Test B' }];
    const tab = () => <DealerPayrollTabV2 clubs={rows} clubIds={rows.map(c => c.id)} />;
    const view = render(tab());
    expect(testState.rpc).not.toHaveBeenCalled();
    const actor = testState.actor;
    Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
    try {
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
      fireEvent.click(await screen.findByRole('option', { name: 'Test B' }));
      await screen.findByText('Chưa có dealer part-time đang hoạt động');
      fireEvent.mouseDown(screen.getByRole('tab', { name: /Full-time/ }), {button:0});
      expect(await screen.findByText('Monthly club-2')).toBeInTheDocument();
      fireEvent.mouseDown(screen.getByRole('tab', { name: /Part-time/ }), {button:0});
      await screen.findByText('Chưa có dealer part-time đang hoạt động');
      expect(testState.rpc.mock.calls.filter(([name]) => name === 'get_club_pt_wages')
        .map(([,args]) => args.p_club_id)).toEqual(['club-2','club-2']);
      testState.actor = 'another';
      view.rerender(tab());
      expect(screen.queryByRole('tab')).toBeNull();
      expect(screen.getByRole('combobox')).not.toHaveTextContent('Test B');
    } finally {
      testState.actor = actor;
      Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView');
    }
  });

  it('translates the selected club without reloading wages or losing policy input', async () => {
    const view = render(<DealerPtWageTab clubIds={['club-1']} clubs={clubs} />);
    try {
      fireEvent.click(await screen.findByRole('button', { name: 'Bật tích lũy liên tục' }));
      fireEvent.change(screen.getByLabelText('Lý do thay đổi'), {target: {value: 'TEST PT'}});
      const reads = testState.rpc.mock.calls.length;
      for (const [lang, label] of Object.entries({
        en: 'Reason for change', 'zh-CN': '变更原因', ko: '변경 사유', ja: '変更理由', th: 'เหตุผลที่เปลี่ยน', vi: 'Lý do thay đổi',
      })) {
        await act(async () => { await i18n.changeLanguage(lang); });
        expect(screen.getByLabelText(label)).toHaveValue('TEST PT');
        expect(screen.getByRole('dialog')).toHaveTextContent('HSOP');
        expect(testState.rpc).toHaveBeenCalledTimes(reads);
        const dict = i18n.getResource(lang, 'translation', 'ptWage');
        expect(Object.keys(dict).sort()).toEqual(Object.keys(i18n.getResource('vi', 'translation', 'ptWage')).sort());
      }
    } finally {
      view.unmount();
      await i18n.changeLanguage('vi');
    }
  });

  it('withholds finalization and legacy payment from users without club authority', async () => {
    testState.auth = { isAdmin: false, isClubAdmin: false, isClubOwner: false };
    testState.rpc.mockImplementation(async name => ({ data: name === 'get_club_pt_wages' ? { dealers: [{
      dealer_id: '33333333-3333-4333-8333-333333333333', full_name: 'PT TEST', hourly_rate_vnd: 60000,
      accrued_minutes: 1, balance_vnd: 1000, last_reset_at: null, current_shift_open: false,
      current_shift_start: null, last_payment: null,
    }] } : null, error: null }));
    render(<DealerPtWageTab clubIds={['club-1']} clubs={clubs} finalizeStatements />);
    await screen.findByText('Cần Owner chốt phiếu PT trước khi ghi nhận chi.');
    expect(screen.queryByRole('button', { name: 'Thanh toán' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chốt phiếu PT' })).not.toBeInTheDocument();
  });

  it('never mounts statement mutations in a read-only wage view', async () => {
    testState.rpc.mockImplementation(async name => ({ data: name === 'get_club_pt_wages' ? { dealers: [{
      dealer_id: '33333333-3333-4333-8333-333333333333', full_name: 'PT TEST', hourly_rate_vnd: 60000,
      accrued_minutes: 1, balance_vnd: 1000, last_reset_at: null, current_shift_open: false,
      current_shift_start: null, last_payment: null,
    }] } : {}, error: null }));
    render(<DealerPtWageTab clubIds={['club-1']} clubs={clubs} finalizeStatements readOnly />);
    await screen.findByText('PT TEST');
    expect(testState.rpc.mock.calls.some(([name]) => name === 'get_part_time_payroll_statement_status_v1')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Thanh toán' })).not.toBeInTheDocument();
  });

  it.each([
    { isClubAdmin: false, ownerClubIds: ['other-club'] },
    { isClubAdmin: true, ownerClubIds: ['other-club'] },
    { isClubAdmin: false, ownerClubIds: undefined },
  ])('requires ownership of the selected PT club ($isClubAdmin, $ownerClubIds)', async ({isClubAdmin, ownerClubIds}) => {
    testState.auth = { isAdmin: false, isClubAdmin, isClubOwner: true };
    testState.rpc.mockImplementation(async name => ({ data: name === 'get_club_pt_wages' ? { dealers: [{
      dealer_id: '33333333-3333-4333-8333-333333333333', full_name: 'PT TEST', hourly_rate_vnd: 60000,
      accrued_minutes: 1, balance_vnd: 1000, last_reset_at: null, current_shift_open: false,
      current_shift_start: null, last_payment: null,
    }] } : null, error: null }));
    render(<DealerPtWageTab clubIds={['club-1']} clubs={clubs} ownerClubIds={ownerClubIds} finalizeStatements />);
    await screen.findByText('Cần Owner chốt phiếu PT trước khi ghi nhận chi.');
    expect(screen.queryByRole('button', { name: 'Chốt phiếu PT' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bật tích lũy liên tục' })).not.toBeInTheDocument();
  });

  it("keeps the policy control out of the routine cashier view", async () => {
    testState.auth = { isAdmin: false, isClubAdmin: false, isClubOwner: false };
    render(<DealerPtWageTab clubIds={["club-1"]} clubs={clubs} />);

    await screen.findByText("Chưa có dealer part-time đang hoạt động");
    expect(screen.queryByRole("button", { name: "Bật tích lũy liên tục" })).not
      .toBeInTheDocument();
  });

  it("retires an open PT policy confirmation when the owner role is removed", async () => {
    testState.auth = { isAdmin: false, isClubAdmin: true, isClubOwner: true };
    const view = (ids: string[]) => <DealerPtWageTab clubIds={["club-1"]} clubs={clubs}
      ownerClubIds={ids} finalizeStatements />;
    const panel = render(view(["club-1"]));
    const open = () => screen.getByRole("button", { name: "Bật tích lũy liên tục" });
    await screen.findByText("Chưa có dealer part-time đang hoạt động");
    fireEvent.click(open());
    fireEvent.change(screen.getByLabelText("Lý do thay đổi"), { target: { value: "PT TEST" } });
    fireEvent.click(screen.getByRole("checkbox"));
    panel.rerender(view(["other-club"]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Bật tích lũy liên tục" })).toBeNull();
    panel.rerender(view(["club-1"]));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(open());
    expect(screen.getByLabelText("Lý do thay đổi")).toHaveValue("");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(testState.rpc.mock.calls.some(([name]) => name === "set_dealer_pt_wage_accrual_policy")).toBe(false);
  });

  it("sends an owner-confirmed continuous policy request without a client balance", async () => {
    render(<DealerPtWageTab clubIds={["club-1"]} clubs={clubs} />);

    await screen.findByText("Chưa có dealer part-time đang hoạt động");
    fireEvent.click(
      screen.getByRole("button", { name: "Bật tích lũy liên tục" }),
    );
    fireEvent.change(screen.getByLabelText("Lý do thay đổi"), {
      target: { value: "Owner UAT for open PT attendance" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận bật" }));

    await waitFor(() => {
      expect(testState.rpc).toHaveBeenCalledWith(
        "set_dealer_pt_wage_accrual_policy",
        {
          p_club_id: "club-1",
          p_standby_accrual_enabled: true,
          p_effective_from: null,
          p_reason: "Owner UAT for open PT attendance",
        },
      );
    });
  });

  it("shows the all-club control only after the super-admin global read succeeds", async () => {
    render(<DealerPtWageTab clubIds={["club-1"]} clubs={clubs} />);

    await screen.findByRole("button", { name: "Bật toàn bộ CLB" });
    fireEvent.click(screen.getByRole("button", { name: "Bật toàn bộ CLB" }));
    fireEvent.change(screen.getByLabelText("Lý do thay đổi"), {
      target: { value: "Activate forward-only PT accrual" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận bật toàn bộ" }));

    await waitFor(() => {
      expect(testState.rpc).toHaveBeenCalledWith(
        "set_all_approved_dealer_pt_wage_accrual",
        {
          p_standby_accrual_enabled: true,
          p_reason: "Activate forward-only PT accrual",
        },
      );
    });
  });

  it("fails closed by hiding the all-club control when the privileged read fails", async () => {
    testState.rpc.mockImplementation((fn: string) => {
      if (fn === "get_club_pt_wages") {
        return Promise.resolve({ data: { dealers: [] }, error: null });
      }
      if (fn === "get_dealer_pt_wage_global_accrual_policy") {
        return Promise.resolve({ data: null, error: { message: "missing migration" } });
      }
      return Promise.resolve({ data: {}, error: null });
    });

    render(<DealerPtWageTab clubIds={["club-1"]} clubs={clubs} />);
    await screen.findByText("Chưa có dealer part-time đang hoạt động");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bật toàn bộ CLB" })).not.toBeInTheDocument();
    });
  });

  it("keeps the customer preview read-only", async () => {
    testState.rpc.mockImplementation((fn: string) => {
      if (fn === "get_club_pt_wages") {
        return Promise.resolve({
          data: {
            dealers: [{
              dealer_id: "dealer-1",
              full_name: "Dealer Demo",
              hourly_rate_vnd: 100_000,
              accrued_minutes: 60,
              balance_vnd: 100_000,
              last_reset_at: null,
              current_shift_open: true,
              current_shift_start: new Date().toISOString(),
              live_accrual_active: true,
              last_payment: null,
            }],
            accrual_mode: "continuous_standby",
            standby_accrual_enabled: true,
          },
          error: null,
        });
      }
      if (fn === "get_dealer_pt_wage_global_accrual_policy") {
        return Promise.resolve({ data: { future_club_enabled: true }, error: null });
      }
      return Promise.resolve({ data: {}, error: null });
    });

    render(<DealerPtWageTab clubIds={["club-1"]} clubs={clubs} readOnly />);

    await screen.findByText("Dealer Demo");
    expect(screen.queryByRole("button", { name: "Thanh toán" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dừng tích lũy liên tục" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tắt toàn bộ CLB" })).not.toBeInTheDocument();
    expect(testState.rpc).not.toHaveBeenCalledWith("pay_part_time_balance", expect.anything());
  });
  it("automatically observes a wage changed by another operator within five seconds", async () => {
    vi.useFakeTimers();
    let name = 'Before remote payment';
    testState.rpc.mockImplementation(async (rpc: string) => ({data:rpc === 'get_club_pt_wages' ? {
      dealers:[{dealer_id:'dealer-1',full_name:name,hourly_rate_vnd:60000,accrued_minutes:1,balance_vnd:1000,
      last_reset_at:null,current_shift_open:false,current_shift_start:null,last_payment:null}]
    } : {future_club_enabled:false},error:null}));
    const view=render(<DealerPtWageTab clubIds={['club-1']} clubs={clubs} readOnly />);
    await act(async()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText('Before remote payment')).toBeInTheDocument();
    name='After remote payment';
    await act(async()=>vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByText('After remote payment')).toBeInTheDocument();
    view.unmount();
  });  it.each([null,{}, {dealers:[{dealer_id:'d',full_name:'TEST',balance_vnd:null}]}])("rejects malformed wage data instead of displaying zero debt: %j", async data => {
    testState.rpc.mockResolvedValue({data,error:null});
    render(<DealerPtWageTab clubIds={['club-1']} clubs={clubs} readOnly />);
    await waitFor(()=>expect(screen.getByText('Không xác minh được dữ liệu lương part-time.')).toBeInTheDocument());
    expect(screen.queryByText('Tổng tạm tính chưa chốt')).not.toBeInTheDocument();
    expect(screen.queryByText('Chưa có dealer part-time đang hoạt động')).not.toBeInTheDocument();
  });  it('preserves an open statement dialog and its reference across a background wage refresh',async()=>{
    vi.useFakeTimers();sessionStorage.clear();
    const club='22222222-2222-4222-8222-222222222222',dealer='33333333-3333-4333-8333-333333333333';
    testState.rpc.mockImplementation(async name=>({data:name==='get_club_pt_wages'?{dealers:[{
      dealer_id:dealer,full_name:'PT TEST',hourly_rate_vnd:60000,accrued_minutes:1,balance_vnd:0,
      last_reset_at:null,current_shift_open:false,current_shift_start:null,last_payment:null}]}:
      name==='get_part_time_payroll_statement_status_v1'?{statement_id:'44444444-4444-4444-8444-444444444444',
      request_id:'55555555-5555-4555-8555-555555555555',club_id:club,dealer_id:dealer,state:'finalized',net_amount_vnd:1000,
      finalized_at:'2026-10-31T10:00:00+07:00',payment_id:null,statement_hash:'a'.repeat(64)}:{},error:null}));
    render(<DealerPtWageTab clubIds={[club]} clubs={[{id:club,name:'TEST'}]} finalizeStatements/>);
    await act(async()=>vi.advanceTimersByTimeAsync(1));
    fireEvent.click(screen.getByRole('button',{name:'Phát lương và tất toán'}));
    fireEvent.change(screen.getByLabelText('Mã tham chiếu chi PT'),{target:{value:'KEEP_LOCAL_TEST'}});
    testState.rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    await act(async()=>vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Mã tham chiếu chi PT')).toHaveValue('KEEP_LOCAL_TEST');
    fireEvent(window,new Event('offline'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Phiếu đã chốt:/)).toBeNull();
    expect(screen.queryByText('Tổng tạm tính chưa chốt')).toBeNull();
    const count = testState.rpc.mock.calls.length;
    await act(async()=>vi.advanceTimersByTimeAsync(10000));
    expect(testState.rpc).toHaveBeenCalledTimes(count);
    fireEvent(window,new Event('online'));
    await act(async()=>vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText(/Phiếu đã chốt:/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(testState.rpc.mock.calls.some(([name])=>name==='pay_finalized_part_time_payroll_statement')).toBe(false);
  });});

it.each(['delegate','viewer','paid','other-club'] as const)('binds settlement to the server capability on a read-only wage policy tab (%s)', async mode => {
  const {FEATURES} = await import('@/lib/featureFlags');
  testState.rpc.mockReset();
  sessionStorage.clear();
  const saved = {...FEATURES};
  try {
    Object.assign(FEATURES,{ptStatementDelegation:true,payrollDelegation:true,ptCashSources:true});
    const club='22222222-2222-4222-8222-222222222222',dealer='33333333-3333-4333-8333-333333333333';
    testState.auth = {isAdmin:false,isClubAdmin:false,isClubOwner:false};
    testState.rpc.mockImplementation(async name=>({data:name==='get_club_pt_wages'?{dealers:[{
      dealer_id:dealer,full_name:'PT TEST',hourly_rate_vnd:60000,accrued_minutes:1,balance_vnd:0,
      last_reset_at:null,current_shift_open:false,current_shift_start:null,last_payment:null,
    }]}:name==='payroll_actions_v1'?{
      club:mode==='other-club'?dealer:club,actor:'11111111-1111-4111-8111-111111111111',period:null,owner:false,
      accounts:[],submit:true,approve:false,pay:mode!=='viewer',void:false,reconcile:false
    }:{statement_id:'44444444-4444-4444-8444-444444444444',request_id:'55555555-5555-4555-8555-555555555555',
      club_id:club,dealer_id:dealer,state:'finalized',net_amount_vnd:120000,finalized_at:'2026-10-30T10:00:00+07:00',
      payment_id:mode==='paid'?'77777777-7777-4777-8777-777777777777':null,statement_hash:'a'.repeat(64)},error:null}));
    render(<DealerPtWageTab clubIds={[club]} clubs={[{id:club,name:'TEST'}]} ownerClubIds={[]} readOnly finalizeStatements/>);
    await screen.findByText('PT TEST');
    expect(testState.rpc).toHaveBeenCalledWith('payroll_actions_v1',{p_club:club,p_period:null});
    if(mode!=='other-club') await screen.findByText(/Phiếu đã chốt:/);
    else expect(testState.rpc.mock.calls.some(([n])=>n==='get_part_time_payroll_statement_status_v1')).toBe(false);
    if (mode === 'paid') {
      expect(screen.getByText(/Đã ghi nhận chi/)).toBeInTheDocument();
      expect(screen.getByText(/Còn phải trả: 0/)).toBeInTheDocument();
      expect(screen.queryByText('Chưa có lịch sử thanh toán')).toBeNull();
      expect(screen.queryByText('Đã trả (phiên này)')).toBeNull();
    }
    expect(!!screen.queryByText('Phát lương và tất toán')).toBe(mode==='delegate');
    expect(screen.queryByText('Chốt phiếu PT')).toBeNull();
    expect(screen.queryByText('Thanh toán')).toBeNull();
  } finally {Object.assign(FEATURES,saved);cleanup();}
});
