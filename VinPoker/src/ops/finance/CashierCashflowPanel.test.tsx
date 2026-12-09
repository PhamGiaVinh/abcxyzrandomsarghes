import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import CashierCashflowPanel from "./CashierCashflowPanel";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/SupabaseClientContext", () => {
  const client = { rpc };
  return { useSupabaseClient: () => client };
});

const range = { from: "2026-11-01T00:00:00+07:00", to: "2026-11-02T00:00:00+07:00" };
const response = {
  ok: true, club_id: "club-test", ...range,
  cash_flow: { cash_in: 150000, cash_out: 0, bank_in: 0, bank_out: 0, unallocated_bank: 0 },
  unmatched_verified_bank: 0, closed_shift_variance: -1000, drawer_adjustments: 0,
  entry_allocation: { prize_delta: 0, fees_delta: 0, unclassified_entries: 0 },
};

it.each(["confirmed", "wrong club", "wrong cutoff", "missing numbers"])("handles a %s cashflow response", async kind => {
  const data = { ...response };
  if (kind === "wrong club") data.club_id = "other-club";
  if (kind === "wrong cutoff") data.to = "2026-11-03T00:00:00+07:00";
  if (kind === "missing numbers") Object.assign(data, { cash_flow: null });
  rpc.mockResolvedValue({ data, error: null });
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  if (kind === "confirmed") {
    expect(await screen.findByText("150.000 VND")).toBeVisible();
    expect(screen.queryByText("Thưởng đã chi từ két")).not.toBeInTheDocument();
    expect(screen.queryByText("Lương dealer PT đã chi từ két")).not.toBeInTheDocument();
    expect(screen.queryByText("Chi phí CLB đã chi từ két")).not.toBeInTheDocument();
  } else {
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tải được");
    expect(screen.queryByText("150.000 VND")).not.toBeInTheDocument();
  }
});

it("displays the drawer prize outflow from the server", async () => {
  rpc.mockResolvedValue({ data: { ...response, cash_flow: { ...response.cash_flow, prize_cash_out: 125000 } }, error: null });
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  expect(await screen.findByText("Thưởng đã chi từ két")).toBeVisible();
  expect(screen.getByText("125.000 VND")).toBeVisible();
});

const funding = {
  flow_scope: 'club_range', balance_scope: 'club', as_of: range.to,
  received_cash_in_period: 200000, received_bank_in_period: 100000, applied_in_period: 0,
  refunded_cash_in_period: 0, refunded_bank_in_period: 0,
  unapplied_cash_at_end: 200000, unapplied_bank_at_end: 100000,
  applied_at_end: 560000, refunded_at_end: 0, net_applied_at_end: 560000, paid_waiting_at_end: 560000,
};
it('keeps server cash disbursement breakdown separate from refunds and customer funding', async () => {
  rpc.mockResolvedValue({data:{...response,cash_flow:{...response.cash_flow,
    dealer_pt_cash_out:180000,club_expense_cash_out:10000},v04_funding:funding},error:null});
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  expect(await screen.findByText('Lương dealer PT đã chi từ két')).toBeVisible();
  expect(screen.getByText('180.000 VND')).toBeVisible();
  expect(screen.getByText('Chi phí CLB đã chi từ két')).toBeVisible();
  expect(screen.getByText('10.000 VND')).toBeVisible();
  expect(screen.getByText('Tiền mặt hoàn').parentElement).toHaveTextContent('0 VND');
  expect(screen.getByRole('region',{name:'Tiền nhận trước của khách'})).toBeVisible();
});
it('shows explicit server zero disbursements without inventing absent fields', async () => {
  rpc.mockResolvedValue({data:{...response,cash_flow:{...response.cash_flow,
    dealer_pt_cash_out:0,club_expense_cash_out:0}},error:null});
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  expect((await screen.findByText('Lương dealer PT đã chi từ két')).parentElement).toHaveTextContent('0 VND');
  expect(screen.getByText('Chi phí CLB đã chi từ két').parentElement).toHaveTextContent('0 VND');
});
it.each(['dealer_pt_cash_out','club_expense_cash_out'])('rejects malformed server %s',async field=>{
  rpc.mockResolvedValue({data:{...response,cash_flow:{...response.cash_flow,[field]:'180000'}},error:null});
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được');
  expect(screen.queryByText('150.000 VND')).not.toBeInTheDocument();
});
it('shows club-wide customer balances separately from period cashflow', async () => {
  rpc.mockResolvedValue({data:{...response,v04_funding:funding},error:null});
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  expect(await screen.findByRole('region',{name:'Tiền nhận trước của khách'})).toBeVisible();
  expect(screen.getByText('200.000 VND')).toBeVisible();
  expect(screen.getByText('100.000 VND')).toBeVisible();
  expect(screen.getByText('560.000 VND')).toBeVisible();
  expect(screen.getByText(/Số dư toàn CLB/)).toBeVisible();
  expect(screen.getByText(/chưa phải doanh thu/)).toBeVisible();
  expect(screen.getByText(/Chỉ gồm các khoản qua luồng đăng ký mới/)).toBeVisible();
});
it.each(['invalid money','wrong end','wrong scope'])('rejects %s in a supplied funding block',async kind=>{
  const value={...funding};
  if(kind==='invalid money')value.unapplied_cash_at_end=-1;
  if(kind==='wrong end')value.as_of='2026-11-03T00:00:00+07:00';
  if(kind==='wrong scope')value.flow_scope='shift';
  rpc.mockResolvedValue({data:{...response,v04_funding:value},error:null});
  render(<CashierCashflowPanel clubId="club-test" range={range} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được');
  expect(screen.queryByText('150.000 VND')).not.toBeInTheDocument();
});
