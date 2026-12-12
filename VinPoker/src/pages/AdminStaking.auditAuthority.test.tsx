import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminStaking from "./AdminStaking";

const h = vi.hoisted(() => ({
  rpc: vi.fn(), identity: vi.fn(), audit: vi.fn(), profiles: vi.fn(), download: vi.fn(),
  auth: { user: { id: "admin" }, session: { access_token: "A" }, isAdmin: true, isStaffOps: true },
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
      table === "staking_audit_logs" ? h.audit(filters) : table === "profiles" ? h.profiles() : { data: [] },
    ).then(resolve);
    return q;
  },
} }));

const grant = (value: unknown) => ({ data: [{ is_super_admin: value }], error: null });
const response = (action: string) => ({
  data: [{ id: "log", performed_by: "actor", action, created_at: "2026-12-12T10:00:00Z", metadata: { action } }],
  count: 1, error: null,
});
function pending() {
  let resolve!: (result: unknown) => void;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
const button = () => screen.getByRole("button", { name: "Xuất Excel" });
async function open() {
  const view = render(<AdminStaking />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Lịch sử" }), { button: 0 });
  const audit = screen.getAllByRole("tab").find(el => el.dataset.state === "inactive" && /audit|nhật ký/i.test(el.textContent ?? ""));
  if (!audit) throw Error("missing admin history tab");
  fireEvent.mouseDown(audit, { button: 0 });
  await screen.findByText("old-action");
  return view;
}
beforeEach(() => {
  vi.resetAllMocks();
  h.auth.session = { access_token: "A" };
  h.rpc.mockResolvedValue(grant(true));
  h.identity.mockResolvedValue({ data: { user: { id: "admin" } }, error: null });
  h.audit.mockResolvedValue(response("old-action"));
  h.profiles.mockResolvedValue({ data: [{ user_id: "actor", display_name: "Old name" }], error: null });
});
afterEach(cleanup);

it("exports the latest filtered page and current performer once", async () => {
  await open();
  fireEvent.change(screen.getByPlaceholderText("Deal ID"), { target: { value: "deal" } });
  await waitFor(() => expect(h.audit).toHaveBeenCalledTimes(2));
  await screen.findByText("old-action");
  h.audit.mockResolvedValue(response("fresh-action"));
  h.profiles.mockResolvedValue({ data: [{ user_id: "actor", display_name: "New name" }] });
  const exportButton = button();
  fireEvent.click(exportButton);
  fireEvent.click(exportButton);
  await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  expect(h.audit.mock.calls.at(-1)?.[0]).toContainEqual(["eq", "deal_id", "deal"]);
  const [rows, columns, filename, sheet] = h.download.mock.calls[0];
  expect([filename, sheet]).toEqual(["audit-logs", "Audit"]);
  expect(columns.map((c: { get: (row: unknown) => unknown }) => c.get(rows[0]))).toContain("New name");
  expect(rows[0].action).toBe("fresh-action");
  expect(h.rpc).toHaveBeenLastCalledWith("get_my_ops_global_capability");
});

it.each(["revoked", "malformed", "identity", "late", "audit", "profiles"] as const)(
  "retires old rows and blocks XLSX on %s failure", async reason => {
    await open();
    if (reason === "revoked") h.rpc.mockResolvedValue(grant(false));
    if (reason === "malformed") h.rpc.mockResolvedValue(grant("true"));
    if (reason === "identity") h.identity.mockResolvedValue({ data: { user: { id: "other" } } });
    if (reason === "late") h.rpc.mockResolvedValueOnce(grant(true)).mockResolvedValue(grant(false));
    if (reason === "audit") h.audit.mockResolvedValue({ error: { message: "denied" } });
    if (reason === "profiles") h.profiles.mockResolvedValue({ error: { message: "denied" } });
    fireEvent.click(button());
    await act(async () => {});
    expect(h.download).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("old-action")).toBeNull();
    expect(button()).toBeDisabled();
    if (reason === "late") expect(h.audit).toHaveBeenCalledTimes(2);
  },
);

it.each(["unmount", "filter", "session"])("discards pending export on %s", async change => {
  const view = await open();
  const delayed = pending();
  h.audit.mockReturnValueOnce(delayed.promise);
  fireEvent.click(button());
  await act(async () => {});
  expect(h.audit).toHaveBeenCalledTimes(2);
  if (change === "unmount") view.unmount();
  if (change === "filter") fireEvent.change(screen.getByPlaceholderText("Deal ID"), { target: { value: "other" } });
  if (change === "session") { h.auth.session = { access_token: "B" }; view.rerender(<AdminStaking />); }
  await act(async () => delayed.resolve(response("retired")));
  expect(h.download).not.toHaveBeenCalled();
  expect(screen.queryByText("retired")).toBeNull();
});

it("rechecks authority before showing cached metadata", async () => {
  await open();
  h.rpc.mockResolvedValue(grant(false));
  fireEvent.click(screen.getByRole("button", { name: "View JSON" }));
  await act(async () => {});
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("alert")).toBeInTheDocument();
});

it("retries after a denied read without replaying the export", async () => {
  await open();
  h.rpc.mockResolvedValueOnce(grant(false));
  fireEvent.click(button());
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
  await screen.findByText("old-action");
  expect(h.download).not.toHaveBeenCalled();
  expect(button()).toBeEnabled();
});

it("opens only the current metadata of the requested log", async () => {
  await open();
  h.audit.mockResolvedValue(response("new-action"));
  fireEvent.click(screen.getByRole("button", { name: "View JSON" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("new-action");
  expect(h.download).not.toHaveBeenCalled();
});

it("retains no stale metadata if a different row now occupies the page", async () => {
  await open();
  h.audit.mockResolvedValue({ data: [{ ...response("replacement").data[0], id: "other" }] });
  fireEvent.click(screen.getByRole("button", { name: "View JSON" }));
  await screen.findByText("replacement");
  expect(screen.queryByRole("dialog")).toBeNull();
});
