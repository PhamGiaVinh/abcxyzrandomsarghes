import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import FnbCounter from "./FnbCounter";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/ops/auth/opsCapabilityLoader", () => ({ loadOpsCapabilities: load }));
const scope = (cashier: boolean) => ({
  scope: [{ club_id: "club", can_fnb_cashier: cashier, can_fnb_server: true }],
  global: { is_super_admin: false },
  source: "unified",
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "operator" }, session: null }) }));
vi.mock("@/hooks/useFnbClubs", () => ({ useFnbClubs: () => ({ clubs: [{ id: "club" }] }) }));
vi.mock("@/hooks/useFnbOrders", () => ({
  useFnbOrders: () => ({ data: [{ id: "paid-order", club_id: "club", status: "paid", subtotal_vnd: 50000, items: [] }] }),
}));
vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({}) }));
vi.mock("@/hooks/useFnbCreateIntent", () => ({ useFnbCreateIntent: () => ({}) }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { fnbModule: true, fnbCounter: true } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/fnb/OrderEntryPanel", () => ({ OrderEntryPanel: () => null }));
vi.mock("@/components/fnb/FnbConfirmPaymentDialog", () => ({ FnbConfirmPaymentDialog: () => null }));
vi.mock("@/components/fnb/ShiftReconciliationPanel", () => ({ ShiftReconciliationPanel: () => null }));
vi.mock("@/components/fnb/FnbReceiptDialog", () => ({
  FnbReceiptDialog: ({ orderId }: { orderId: string }) => <div role="dialog">{orderId}</div>,
}));

it("drops a receipt on resume and ignores a late cashier grant from an earlier focus", async () => {
  const client = new QueryClient();
  load.mockResolvedValueOnce(scope(true));
  const { unmount } = render(<QueryClientProvider client={client}><FnbCounter /></QueryClientProvider>);
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Đã thu" }), { button: 0 });
  const open = () => screen.getByRole("button", { name: "fnbReceipt.open" });
  fireEvent.click(open());
  expect(screen.getByRole("dialog")).toHaveTextContent("paid-order");

  let finish!: (value: ReturnType<typeof scope>) => void;
  load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(scope(false));
  fireEvent.focus(window);
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Đã thu" }), { button: 0 });
  await waitFor(() => expect(open()).toBeDisabled());
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => { finish(scope(true)); });
  expect(open()).toBeDisabled();

  load.mockResolvedValueOnce(scope(true));
  fireEvent.focus(window);
  await waitFor(() => expect(screen.queryByRole("button", {name:"fnbReceipt.open"})).toBeNull());
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Đã thu" }), { button: 0 });
  await waitFor(() => expect(open()).toBeEnabled());
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(open());
  expect(screen.getByRole("dialog")).toHaveTextContent("paid-order");

  load.mockRejectedValueOnce(new Error("offline"));
  fireEvent.focus(window);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "fnbReceipt.open" })).toBeNull();
  unmount();
  fireEvent.focus(window);
  expect(load).toHaveBeenCalledTimes(5);
});
