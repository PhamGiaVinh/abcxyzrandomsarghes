import i18n from "@/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceCards, ReportFreshness } from "./FinanceCards";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const summary = {
  revenue: { total: 2000, rake: 1800, serviceFee: 200, stakingFees: 0, payoutFees: 0, fnb: 0 },
  cost: { payrollNet: 500, fnbCogs: 0, compCogs: 0 },
  net: 1300,
};

it("closes detail on scope changes and distinguishes missing club expenses from zero", () => {
  const cards = (scope: string) => <FinanceCards summary={summary} recordedCost={700} scope={scope}/>;
  const { rerender } = render(cards("A:1"));
  fireEvent.click(screen.getByRole("button", { name: "Chi phí ghi nhận" }));
  expect(screen.getByText("Chưa xác minh")).toBeVisible();
  rerender(cards("A:2"));
  expect(screen.queryByText("Chưa xác minh")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Còn lại sau chi phí" }));
  expect(screen.getAllByText("1.300 ₫")).toHaveLength(2);
  rerender(cards("B:2"));
  expect(screen.getAllByText("1.300 ₫")).toHaveLength(1);
});

it("distinguishes pending, stale and disconnected snapshots", () => {
  vi.useFakeTimers();
  render(<ReportFreshness loading updatedAt={Date.now()}/>);
  expect(screen.getByText(/Đang đồng bộ/)).toBeVisible();
  act(() => vi.advanceTimersByTime(15000));
  expect(screen.getByText(/Dữ liệu cũ/)).toBeVisible();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fireEvent(window, new Event("offline"));
  expect(screen.getByText(/Mất kết nối/)).toBeVisible();
});

it("keeps the three report designs on the live drill-down controls", () => {
  render(<FinanceCards summary={summary} recordedCost={700} scope="A:1"/>);
  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(3);
  ["red", "black-red", "gold"].forEach((art, index) => {
    const button = buttons[index];
    expect(button).toHaveClass("vb-report-card", "vb-panel", "bg-card", "vb-report-" + art);
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).toBeVisible();
  });
});

it.each(["vi","en","zh-CN","ja","ko","th"])("places a localized breakdown next to its control in %s", async language => {
  await i18n.changeLanguage(language);
  try {
    render(<FinanceCards summary={summary} recordedCost={700} scope="A:1"/>);
    const [income, cost, result] = screen.getAllByRole("button");
    expect(income).toHaveAccessibleDescription(/2\.000\s₫/);
    expect(cost).toHaveAccessibleDescription(/700\s₫/);
    expect(result).toHaveAccessibleDescription(/1\.300\s₫/);
    fireEvent.click(income);
    const detail = screen.getByRole("region", {name:i18n.t("liveFinance.income")});
    expect(income.nextElementSibling).toBe(detail);
    expect(detail).toHaveTextContent(i18n.t("opsReport.staking"));
    expect(detail).toHaveTextContent(i18n.t("opsReport.payout"));
    fireEvent.click(cost);
    expect(detail).not.toBeVisible();
    const next = screen.getByRole("region", {name:i18n.t("liveFinance.expense")});
    expect(cost.nextElementSibling).toBe(next);
    expect(next).toHaveTextContent(i18n.t("opsReport.food"));
    expect(next).toHaveTextContent(i18n.t("opsReport.comp"));
    fireEvent.click(cost);
    expect(screen.queryByRole("region")).toBeNull();
  } finally {
    cleanup();
    await i18n.changeLanguage("vi");
  }
});

it("does not display a margin or chart for an unverifiable balance", () => {
  render(<FinanceCards summary={{...summary,net:NaN}} recordedCost={null} scope="A"/>);
  const result=screen.getByRole("button",{name:"Còn lại sau chi phí"});
  expect(result).toHaveAccessibleDescription(/Chưa xác minh/);
  expect(result).not.toHaveTextContent(/NaN|%/);
  fireEvent.click(result);
  expect(screen.getByRole("region").querySelector("[aria-hidden]")).toBeNull();
});

const full = {...summary,cost:{payrollNet:1500,fnbCogs:300,compCogs:500,clubExpenses:-100},net:-200};
const flow = (s:typeof full & {fnbAvailable?:boolean}=full,total:number|null=2200) => {
  const view=render(<FinanceCards summary={s} recordedCost={total} scope="A:1"/>);
  fireEvent.click(screen.getByRole("button",{name:i18n.t("liveFinance.net")}));
  return view;
};

it("shows each reconciled change, including a loss and a cost reversal, on the same scale",()=>{
  flow();
  const region=screen.getByRole("region");
  expect(region.querySelectorAll("details")).toHaveLength(4);
  const steps=Array.from(region.querySelectorAll("details"));
  expect(steps[0].querySelector("summary")).toHaveTextContent(/-1\.500\s₫/);
  expect(steps[2]).toHaveTextContent(/200\s₫.*-300\s₫/);
  expect(steps[3].querySelector("summary")).toHaveTextContent(/\+100\s₫/);
  expect(steps[3]).toHaveTextContent(/-300\s₫.*-200\s₫/);
  expect(region.querySelectorAll("[data-finance-bar]")).toHaveLength(6);
  expect(region).not.toHaveTextContent("NaN");
});

it.each([
  [{...full,fnbAvailable:false},2200],
  [{...full,net:-201},2200],
  [{...full,cost:{...full.cost,clubExpenses:-99}},2200],
  [full,null],
  [{...full,net:0,revenue:{...full.revenue,total:Number.MAX_SAFE_INTEGER},cost:{payrollNet:0,fnbCogs:-1,compCogs:1,clubExpenses:Number.MAX_SAFE_INTEGER}},Number.MAX_SAFE_INTEGER],
] as const)("does not invent a cost split when it cannot reconcile %#",(data,total)=>{
  flow(data,total);
  expect(screen.getByRole("status")).toHaveTextContent(i18n.t("liveFinance.noBreakdown"));
  expect(screen.getByRole("region").querySelector("details")).toBeNull();
});

it("preserves verified zero amounts without dividing by zero",()=>{
  flow({...full,revenue:{...full.revenue,total:0},cost:{payrollNet:0,fnbCogs:0,compCogs:0,clubExpenses:0},net:0},0);
  expect(screen.getByRole("region").querySelectorAll("details")).toHaveLength(4);
  expect(screen.getByRole("region").innerHTML).not.toMatch(/NaN|Infinity/);
});

it.each(["offline","hidden","stale"])("resumes live feedback only after a new baseline following %s", reason => {
  vi.useFakeTimers();
  const online = vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
  const hidden = vi.spyOn(document,"hidden","get").mockReturnValue(false);
  const cards = (n:number, scope="club-a:dec") => <FinanceCards scope={scope} updatedAt={Date.now()}
    summary={{...summary, revenue:{...summary.revenue,total:2000+n*100}, net:1300+n*60}}
    recordedCost={700+n*40}/>;
  const {container,rerender} = render(cards(0));
  const badges=()=>Array.from(container.querySelectorAll("button small"),node=>node.textContent?.replace(/\s/g,' '));
  const income=screen.getAllByRole("button")[0];
  fireEvent.click(income);
  if(reason==="offline"){
    online.mockReturnValue(false);
    fireEvent(window,new Event("offline"));
    online.mockReturnValue(true);
    fireEvent(window,new Event("online"));
  } else if(reason==="hidden"){
    hidden.mockReturnValue(true);
    fireEvent(document,new Event("visibilitychange"));
    hidden.mockReturnValue(false);
    fireEvent(document,new Event("visibilitychange"));
  } else act(()=>vi.advanceTimersByTime(15000));
  act(()=>vi.advanceTimersByTime(1000));
  rerender(cards(1));
  expect(income).toHaveTextContent("2.100 ₫");
  expect(income).toHaveAttribute("aria-expanded","true");
  act(()=>vi.advanceTimersByTime(300));
  expect(badges()).toEqual([]);
  rerender(cards(2));
  act(()=>vi.advanceTimersByTime(300));
  expect(badges()).toEqual(["+100 ₫","+40 ₫","+60 ₫"]);
  rerender(cards(3,"club-a:jan"));
  act(()=>vi.advanceTimersByTime(300));
  expect(badges()).toEqual([]);
  expect(screen.getAllByRole("button")[0]).toHaveAttribute("aria-expanded","false");
});

it("expires exactly fifteen seconds after a refresh between clock ticks",()=>{
  vi.useFakeTimers();
  const view=()=> <ReportFreshness loading={false} updatedAt={Date.now()} />;
  const {rerender}=render(view());
  act(()=>vi.advanceTimersByTime(2300));
  rerender(view());
  act(()=>vi.advanceTimersByTime(14999));
  expect(screen.queryByText(/Dữ liệu cũ/)).toBeNull();
  act(()=>vi.advanceTimersByTime(1));
  expect(screen.getByText(/Dữ liệu cũ/)).toBeVisible();
});
