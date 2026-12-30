import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TableArrivalCard } from "./TableArrivalCard";

const state = vi.hoisted(() => ({ rpc: vi.fn(), actor: "", loading: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { dealerDutyTime: true } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: state.actor }, loading: state.loading }) }));
vi.mock("@/lib/dealerApp/dataSource", () => ({ dealerDataSource: () => "live" }));
const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const arrival = {
  assignment_id: id(4), table_session_id: id(5), table_name: "Bàn 12", attendance_id: id(6),
  dispatch_at: "2026-12-30T05:00:00Z", acknowledged_at: "2026-12-30T05:02:00Z", incoming: false,
};
const duty = { kind: "table", started: arrival.acknowledged_at, assignment: id(4), attendance: id(6), minutes: 17 };
const snapshot = {
  actor: id(1), club: id(2), dealer: id(3), observed: "2026-12-30T05:19:03Z", rows: [arrival], duty,
};
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (club = id(2)) => <QueryClientProvider client={client}>
    <TableArrivalCard dealerId={id(3)} clubId={club} />
  </QueryClientProvider>;
  const view = render(ui());
  return (club?: string) => view.rerender(ui(club));
}
beforeEach(() => {
  state.actor = id(1);
  state.loading = false;
  state.rpc.mockReset().mockResolvedValue({ data: snapshot, error: null });
});
it("reads one scoped server snapshot and never writes", async () => {
  mount();
  expect(await screen.findByText("17 phút")).toBeVisible();
  expect(screen.getByText("Bàn 12")).toBeVisible();
  expect(state.rpc).toHaveBeenCalledOnce();
  expect(state.rpc).toHaveBeenCalledWith("dealer_duty_time_v1", { p_club: id(2), p_dealer: id(3) });
});
it.each(["rest", "meal"])("shows only the open %s marker without a table", async kind => {
  state.rpc.mockResolvedValue({ data: { ...snapshot, rows: [], duty: { ...duty, assignment: null, kind } } });
  mount();
  expect(await screen.findByText("17 phút")).toBeVisible();
  expect(screen.getByText("12:02")).toHaveAttribute("datetime", duty.started);
  expect(screen.queryByRole("button")).toBeNull();
});
it.each([{ actor: id(8) }, { club: id(8) }, { dealer: id(8) }, { duty: { ...duty, assignment: id(8) } },
  { rows: [{ ...arrival, incoming: true }] }, { rows: [{ ...arrival, acknowledged_at: null }] },
  { duty: { ...duty, minutes: -1 } }, { duty: { ...duty, kind: "rest" } }])("rejects a mismatched snapshot %j", async patch => {
  state.rpc.mockResolvedValue({ data: { ...snapshot, ...patch } });
  mount();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Bàn 12")).toBeNull();
});
it("does not expose a stale time on club or actor transition", async () => {
  const refresh = mount();
  await screen.findByText("17 phút");
  state.rpc.mockImplementation(() => new Promise(() => {}));
  refresh(id(9));
  expect(screen.queryByText("17 phút")).toBeNull();
  state.loading = true;
  refresh();
  expect(screen.queryByText("Bàn 12")).toBeNull();
});
it("preserves existing confirmation intent without assuming a timer", async () => {
  state.rpc.mockResolvedValueOnce({ data: { ...snapshot, duty: null, rows: [{ ...arrival, acknowledged_at: null }] } })
    .mockResolvedValueOnce({ data: arrival });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: /Sẵn sàng/ }));
  await screen.findByText("17 phút");
  expect(state.rpc).toHaveBeenNthCalledWith(2, "dealer_ack_table_arrival_v1", {
    p_assignment_id: id(4), p_table_session_id: id(5), p_attendance_id: id(6), p_dispatch_at: arrival.dispatch_at,
  });
});
