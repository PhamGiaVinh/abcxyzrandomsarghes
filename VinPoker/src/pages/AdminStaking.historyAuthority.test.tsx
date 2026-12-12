import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminStaking from "./AdminStaking";

const h = vi.hoisted(() => ({
  rpc: vi.fn(), identity: vi.fn(), read: vi.fn(), download: vi.fn(),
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
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Lịch sử" }), { button: 0 });
  await screen.findByText("REF-A");
  return view;
}
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const purchases = (amount = 1) => ({ data: [A, B].map((club_id, i) => ({
  id: String(i), deal_id: "deal" + i, backer_id: "actor", amount_vnd: amount, percent: 1,
  funded_at: null, reference_code: i ? "REF-B" : "REF-A",
  staking_deals: { id: "deal" + i, club_id, tournament_id: null, custom_event_name: "event" + i },
})) });
function read(table: string) {
  if (table === "staking_purchases") return purchases();
  if (table === "staking_deals") return { data: purchases().data.map(p => p.staking_deals) };
  if (table === "user_roles") return { data: [{ role: "cashier" }] };
  if (table === "profiles") return { data: [{ user_id: "actor", display_name: "TEST" }] };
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

it("intersects both cashier scopes and downloads fresh funded rows once", async () => {
  await open();
  h.rpc.mockResolvedValueOnce({ data: [A, B] }).mockResolvedValue({ data: [B] });
  h.read.mockImplementation(table => table === "staking_purchases" ? purchases(8) : read(table));
  const target = button();
  fireEvent.click(target);
  fireEvent.click(target);
  await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  const [rows, , file, sheet] = h.download.mock.calls[0];
  expect([file, sheet]).toEqual(["confirm-history", "ConfirmHistory"]);
  expect(rows).toEqual([expect.objectContaining({ amount_vnd: 8, reference_code: "REF-B" })]);
  expect(screen.queryByText("REF-A")).toBeNull();
  expect(screen.getByText("REF-B")).toBeVisible();
  expect(h.read.mock.calls.filter(([t]) => t === "staking_purchases").at(-1)?.[1])
    .toEqual(expect.arrayContaining([["eq", "status", "funded"], ["limit", 200], ["in", "staking_deals.club_id", [A, B]]]));
});

it.each(["identity", "role", "scope", "invalid", "profiles", "staking_purchases", "clubs", "admin"])(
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
    expect(screen.queryByText("REF-A")).toBeNull();
    expect(button()).toBeDisabled();
  },
);

it.each(["filter", "unmount", "session"])("retires a delayed download on %s", async reason => {
  const view = await open();
  const delayed = pending();
  h.read.mockClear().mockImplementation(t => t === "staking_purchases" ? delayed.promise : read(t));
  fireEvent.click(button());
  await waitFor(() => expect(h.read).toHaveBeenCalledWith("staking_purchases", expect.anything()));
  if (reason === "filter") fireEvent.change(screen.getByRole("textbox"), { target: { value: "REF-B" } });
  if (reason === "unmount") view.unmount();
  if (reason === "session") { h.auth.session = { access_token: "B" }; view.rerender(<AdminStaking />); }
  await act(async () => delayed.resolve(purchases()));
  expect(h.download).not.toHaveBeenCalled();
});

it("drops a revoked club on focus and keeps the search on export", async () => {
  await open();
  h.rpc.mockResolvedValue({ data: [B] });
  fireEvent.focus(window);
  await waitFor(() => expect(screen.queryByText("REF-A")).toBeNull());
  await screen.findByText("REF-B");
  h.rpc.mockResolvedValue({ data: [A, B] });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "ref-b" } });
  fireEvent.click(button());
  await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  expect(h.download.mock.calls[0][0]).toHaveLength(1);
});
