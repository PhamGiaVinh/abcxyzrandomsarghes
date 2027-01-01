import "@/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import OpsFinanceWorkspace from "./OpsFinanceWorkspace";

const h = vi.hoisted(() => ({
  club: "a", month: "2027-01", total: 1000, read: vi.fn(), live: vi.fn(),
  client: { channel: () => ({on() {return this;}, subscribe() {return this;}}), removeChannel: vi.fn() },
}));
vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({useSupabaseClient: () => h.client}));
vi.mock("@/ops/auth/OpsCapabilityProvider", () => ({useOpsCapabilities: () => ({
  clubs: ["a","b"].map(id => ({id,name:"Same name"})), moduleClubIds: () => ["a","b"],
})}));
vi.mock("@/ops/workspace/OpsWorkspaceProvider", () => ({useOpsWorkspace: () => ({selectedClubId:h.club})}));
vi.mock("./CashierCashflowPanel", () => ({default: () => null}));
vi.mock("./financeReadAdapter", () => ({
  currentMonthFinanceRange: () => ({from:h.month+"-01T00:00:00+07:00", to:new Date().toISOString()}),
  loadFinanceSummary:h.read,
}));
vi.mock("./tourRevenueRead", () => ({ loadLiveTourRevenue:h.live }));

afterEach(() => {cleanup(); vi.useRealTimers(); vi.clearAllMocks();});
async function start() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-31T16:59:50Z"));
  h.club="a"; h.month="2027-01"; h.total=1000;
  h.read.mockImplementation(async () => ({
    revenue:{total:h.total,rake:h.total,serviceFee:0,stakingFees:0,payoutFees:0,fnb:0},
    cost:{payrollNet:0,ptWagePaid:0,fnbCogs:0,compCogs:0,clubExpenses:0},net:h.total,
  }));
  h.live.mockImplementation(async (_client,clubId) => ({clubId,asOf:new Date().toISOString(),tours:[]}));
  const view=render(<OpsFinanceWorkspace/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  return view;
}
const card=()=>screen.getByRole("button",{name:"Doanh thu ghi nhận"});
it("keeps a monthly drill and shows the confirmed delta through a moving cutoff, resetting at month rollover",async()=>{
  await start();
  fireEvent.click(card());
  h.total=1200;
  await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
  expect(card()).toHaveAttribute("aria-expanded","true");
  expect(card()).toHaveTextContent("1.200");
  await act(async()=>{await vi.advanceTimersByTimeAsync(300);});
  expect(card()).toHaveTextContent("+200");
  h.month="2027-02";h.total=300;
  await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
  expect(card()).toHaveAttribute("aria-expanded","false");
  expect(card().querySelector("small")).toBeNull();
});
it("moves focus from revenue to the club's tournament report without another read and resets for a namesake club",async()=>{
  const view=await start();
  fireEvent.click(card());
  fireEvent.click(screen.getByRole("button",{name:"Rake theo giải"}));
  expect(screen.getByRole("heading",{name:"Rake theo giải"})).toHaveFocus();
  expect(h.read).toHaveBeenCalledTimes(1);
  expect(h.live).toHaveBeenCalledTimes(1);
  h.club="b";
  await act(async()=>view.rerender(<OpsFinanceWorkspace/>));
  expect(card()).toHaveAttribute("aria-expanded","false");
  expect(screen.queryByRole("button",{name:"Rake theo giải"})).toBeNull();
});
