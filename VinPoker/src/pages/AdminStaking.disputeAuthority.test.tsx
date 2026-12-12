import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminStaking from "./AdminStaking";

const h = vi.hoisted(() => ({
  subscribe: vi.fn(), remove: vi.fn(), notify: () => {}, rpc: vi.fn(), identity: vi.fn(), read: vi.fn(), download: vi.fn(),
  auth: { user: { id: "admin" }, session: { access_token: "A" }, isCashier: true, isAdmin: false, isStaffOps: true },
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => h.auth }));
vi.mock("@/components/admin/CashierCounter", () => ({ default: () => null }));
vi.mock("@/components/admin/FeeConfigManager", () => ({ default: () => null }));
vi.mock("@/components/admin/FeeRevenueDashboard", () => ({ default: () => null }));
vi.mock("@/components/admin/TournamentRegistrationsTab", () => ({ TournamentRegistrationsTab: () => null }));
vi.mock("@/lib/exportExcel", () => ({ exportToExcel: h.download, formatExcelDate: String }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: h.identity }, rpc: h.rpc,
  channel: () => ({
    on(_event: string, _filter: unknown, cb: () => void) { h.notify = cb; return this; },
    subscribe() { h.subscribe(); return this; },
  }),
  removeChannel: h.remove,
  from(table: string) {
    const filters: unknown[] = [];
    const q: Record<string, unknown> = {};
    for (const method of ["select", "order", "limit", "range", "in", "eq", "gte", "lte"]) {
      q[method] = (...args: unknown[]) => { filters.push([method, ...args]); return q; };
    }
    q.then = (resolve: (value: unknown) => unknown) => Promise.resolve(
      h.read(table, filters),
    ).then(resolve);
    return q;
  },
} }));

function pending() {
  let resolve!: (result: unknown) => void;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
const button = () => screen.getByRole("button", { name: "Xuất Excel" });
async function open() {
  const view = render(<AdminStaking />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Tranh chấp" }), { button: 0 });
  await screen.findByText("Player A");
  return view;
}
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const deals = (amount = 1) => ({ data: [A, B].map((club_id, i) => ({
  id: club_id, club_id, player_id: club_id, backer_id: null, buy_in_amount_vnd: 10, percentage_sold: 20,
  markup: 1, status: "result_disputed", result_prize_vnd: 500, override_data: { original_prize: 600, override_prize: null, override_backer_amount: amount, override_player_amount: 0, reason: "TEST" }, backer_payout_vnd: i ? amount : null,
  player_payout_vnd: i ? 0 : null, result_proof_url: i ? null : "/test.png",
})) });
function read(table: string) {
  if (table === "staking_deals") return deals();
  if (table === "user_roles") return { data: [{ role: "club_cashier" }] };
  if (table === "profiles") return { data: [{ user_id: A, display_name: "Player A" }, { user_id: B, display_name: "Player B" }] };
  return { data: [] };
}
beforeEach(() => {
  vi.resetAllMocks();
  h.auth.session = { access_token: "A" };
  h.auth.isAdmin = false;
  h.rpc.mockResolvedValue({ data: [A, B] });
  h.identity.mockResolvedValue({ data: { user: { id: "admin" } } });
  h.read.mockImplementation(read);
});
afterEach(cleanup);

it.each(["identity", "role", "scope", "invalid", "profiles", "staking_deals", "admin"])(
  "clears old rows and blocks export on %s failure", async reason => {
    if (reason === "admin") {
      h.auth.isAdmin = true;
      h.rpc.mockResolvedValue({ data: [{ is_super_admin: true }] });
    }
    await open();
    if (reason === "identity") h.identity.mockResolvedValue({ data: { user: { id: "other" } } });
    if (reason === "admin") h.rpc.mockResolvedValue({ data: [{ is_super_admin: false }] });
    if (reason === "scope") h.rpc.mockResolvedValue({ error: { message: "denied" } });
    if (reason === "invalid") h.rpc.mockResolvedValue({ data: [null] });
    h.read.mockImplementation(table => table === reason ? { error: { message: "failed" } }
      : reason === "role" && table === "user_roles" ? { data: [{ role: "player" }] } : read(table));
    fireEvent.click(button());
    await screen.findByRole("alert");
    expect(h.download).not.toHaveBeenCalled();
    expect(screen.queryByText("Player A")).toBeNull();
    expect(button()).toBeDisabled();
  },
);

it.each(["realtime", "unmount", "session"])("retires a delayed download on %s", async reason => {
  const view = await open();
  const delayed = pending();
  h.read.mockClear().mockImplementation(t => t === "staking_deals" ? delayed.promise : read(t));
  fireEvent.click(button());
  await waitFor(() => expect(h.read).toHaveBeenCalledWith("staking_deals", expect.anything()));
  if (reason === "realtime") act(() => h.notify());
  if (reason === "unmount") view.unmount();
  if (reason === "session") { h.auth.session = { access_token: "B" }; view.rerender(<AdminStaking />); }
  await act(async () => delayed.resolve(deals()));
  expect(h.download).not.toHaveBeenCalled();
});


it("rechecks both scopes and exports fresh server amounts exactly once", async () => {
  await open();
  h.rpc.mockResolvedValueOnce({ data: [A, B] }).mockResolvedValue({ data: [B] });
  h.read.mockImplementation(t => t === "staking_deals" ? deals(44) : read(t));
  const target = button();
  fireEvent.click(target);
  fireEvent.click(target);
  await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  const [rows, , filename, sheet] = h.download.mock.calls[0];
  expect([filename, sheet]).toEqual(["disputes", "Disputes"]);
  expect(rows).toEqual([expect.objectContaining({ id: B, override_data: expect.objectContaining({ override_backer_amount: 44 }) })]);
  expect(screen.queryByText("Player A")).toBeNull();
  expect(screen.getByText("Player B")).toBeVisible();
  expect(h.read.mock.calls.filter(([t]) => t === "staking_deals").at(-1)?.[1]).toContainEqual(["in", "club_id", [A, B]]);
});

it("keeps an unknown payout distinct from a confirmed zero", async () => {
  await open();

  fireEvent.click(button());
  await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  const [rows, columns] = h.download.mock.calls[0];
  expect(columns[5].get(rows[0])).toBe(600);
  expect(columns[6].get(rows[0])).toBeNull();
  expect(columns[7].get(rows[0])).toBe(1);
  expect(columns[8].get(rows[1])).toBe(0);
});

it("closes the dispute dialog when one club is lost and retires the channel when all are lost", async () => {
  await open();
  fireEvent.click(screen.getByText("Player A"));
  await screen.findByRole("dialog");
  h.rpc.mockResolvedValue({ data: [B] });
  fireEvent.focus(window);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByText("Player A")).toBeNull();
  expect(screen.getByText("Player B")).toBeVisible();
  const stale = h.notify;
  h.rpc.mockResolvedValue({ data: [] });
  fireEvent.focus(window);
  await waitFor(() => expect(h.remove).toHaveBeenCalled());
  expect(button()).toBeDisabled();
  h.read.mockClear();
  await act(async () => stale());
  expect(h.read).not.toHaveBeenCalled();
  h.rpc.mockResolvedValue({ data: [A, B] });
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByText("Player A");
  expect(h.subscribe).toHaveBeenCalledTimes(2);
});

it("rechecks on open so a cashier cannot inspect a revoked dispute", async () => {
  await open();
  h.rpc.mockResolvedValue({ data: [B] });
  fireEvent.click(screen.getByText("Player A"));
  await act(async () => {});
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Player A")).toBeNull();
  expect(screen.getByText("Player B")).toBeVisible();
});

it("retires a pending decision when the dispute is no longer open", async () => {
  await open();
  fireEvent.click(screen.getByText("Player A"));
  await screen.findByRole("dialog");
  h.read.mockImplementation(t => t === "staking_deals" ? { data: [deals().data[1]] } : read(t));
  await act(async () => h.notify());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Player A")).toBeNull();
});

it("never treats a different deal status as a dispute in a late export", async () => {
  await open();
  h.read.mockImplementation(t => t === "staking_deals"
    ? { data: deals().data.map(d => ({ ...d, status: "result_verified" })) } : read(t));
  fireEvent.click(button());
  await act(async () => {});
  expect(h.download).not.toHaveBeenCalled();
  expect(screen.getByText("Không có tranh chấp nào")).toBeVisible();
});

it("keeps a draft through unrelated notifications and closes it on a changed deal", async () => {
  await open();
  fireEvent.click(screen.getByText("Player A"));
  const reason = await screen.findByPlaceholderText(/Mô tả chi tiết lý do/);
  fireEvent.change(reason, { target: { value: "TEST draft" } });
  await act(async () => h.notify());
  expect(screen.getByDisplayValue("TEST draft")).toBeVisible();
  h.read.mockImplementation(t => t === "staking_deals"
    ? { data: deals().data.map(d => ({ ...d, updated_at: "2026-12-13T09:00:00Z" })) } : read(t));
  await act(async () => h.notify());
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("Player A"));
  expect(await screen.findByPlaceholderText(/Mô tả chi tiết lý do/)).toHaveValue("");
  expect(h.read.mock.calls.some(([table]) => table === "staking_release_requests")).toBe(false);
});
