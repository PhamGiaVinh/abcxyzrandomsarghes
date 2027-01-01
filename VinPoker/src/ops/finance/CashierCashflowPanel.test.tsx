import i18n from "@/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

it("finishes a slow monthly read before advancing the cutoff and isolates club changes",async()=>{
  vi.useFakeTimers();
  try{
    rpc.mockReset();
    let finish!:(result:unknown)=>void;
    let late!:(result:unknown)=>void;
    rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
      .mockImplementationOnce(()=>new Promise(resolve=>{late=resolve}))
      .mockResolvedValueOnce({data:{...response,club_id:"B",cash_flow:{...response.cash_flow,cash_in:250000}}});
    const view=render(<CashierCashflowPanel rolling clubId="club-test" range={range}/>);
    const next={...range,to:"2026-11-02T00:00:05+07:00"};
    view.rerender(<CashierCashflowPanel rolling clubId="club-test" range={next}/>);
    await act(async()=>vi.advanceTimersByTimeAsync(6000));
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async()=>finish({data:response}));
    expect(screen.getByText("150.000 VND")).toBeVisible();
    expect(document.querySelector("time")).toHaveAttribute("datetime",range.to);
    await act(async()=>vi.advanceTimersByTimeAsync(4000));
    expect(rpc).toHaveBeenLastCalledWith("cashier_cashflow_range_v1",expect.objectContaining({p_to:next.to}));
    view.rerender(<CashierCashflowPanel rolling clubId="B" range={range}/>);
    expect(screen.queryByText("150.000 VND")).toBeNull();
    await act(async()=>late({data:{...response,...next}}));
    expect(screen.getByText("250.000 VND")).toBeVisible();
    expect(screen.queryByText("150.000 VND")).toBeNull();
  }finally{vi.useRealTimers()}
});

it.each(["vi","en","ko","ja","zh-CN","th"])("labels actual flows and missing price snapshots in %s",async language=>{
  await i18n.changeLanguage(language);
  try{
    rpc.mockResolvedValue({data:{...response,entry_allocation:{...response.entry_allocation,unclassified_entries:2}}});
    render(<CashierCashflowPanel clubId="club-test" range={range}/>);
    for(const key of ["cash","bank","allocation","reconcile","note","missing"]){
      const id="cashflowReport."+key;
      expect(i18n.getResource(language,"translation",id)).toBeTruthy();
      expect(await screen.findByText(i18n.t(id,{n:2}))).toBeVisible();
    }
    expect(screen.getByText(new Intl.NumberFormat(language).format(150000)+" VND")).toBeVisible();
  }finally{cleanup();await i18n.changeLanguage("vi")}
});

it("hides the old snapshot offline and verifies the club again on reconnect",async()=>{
  const online=vi.spyOn(navigator,"onLine","get");
  try{
    rpc.mockReset().mockResolvedValueOnce({data:response}).mockResolvedValueOnce({data:{...response,club_id:"other"}});
    render(<CashierCashflowPanel clubId="club-test" range={range}/>);
    await screen.findByText("150.000 VND");
    online.mockReturnValue(false);
    fireEvent(window,new Event("offline"));
    expect(screen.queryByText("150.000 VND")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Mất kết nối");
    online.mockReturnValue(true);
    fireEvent(window,new Event("online"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(rpc).toHaveBeenCalledTimes(2);
  }finally{online.mockRestore()}
});
