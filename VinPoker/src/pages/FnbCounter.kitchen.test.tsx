import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({}) }));
vi.mock("@/hooks/useFnbCreateIntent", () => ({ useFnbCreateIntent: () => ({}) }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { fnbModule: true, fnbCounter: true } }));
const db = vi.hoisted(() => ({
  from: vi.fn(), channel: vi.fn(), removeChannel: vi.fn(), rpc: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/fnb/OrderEntryPanel", () => ({ OrderEntryPanel: () => null }));
vi.mock("@/components/fnb/FnbConfirmPaymentDialog", () => ({ FnbConfirmPaymentDialog: () => null }));
vi.mock("@/components/fnb/ShiftReconciliationPanel", () => ({ ShiftReconciliationPanel: () => null }));
vi.mock("@/components/fnb/FnbReceiptDialog", () => ({
  FnbReceiptDialog: ({ orderId }: { orderId: string }) => <div role="dialog">{orderId}</div>,
}));

it.each(["paid", "shipped", "paused", "late", "rejoin", "fallback", "closed", "inflight"])("waits for the kitchen refresh before allowing whole-order cancellation (%s)", async status => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  load.mockResolvedValue(scope(true));
  const paid = { id: "paid-order", club_id: "club", status: "paid", subtotal_vnd: 50000 };
  let notify!: (state: string) => void;
  let update!: () => void;
  const channel = {
    on: vi.fn((_, filter, callback) => {
      if (filter.table === "fnb_orders") update = callback;
      return channel;
    }),
    subscribe: vi.fn(callback => { notify = callback; }),
  };
  db.channel.mockReturnValue(channel);
  let finish!: () => void;
  const held = new Promise(resolve => {
    finish = () => resolve({ data: status === "paid" || status === "late" || status === "inflight" || status === "fallback" ? [paid] : [] });
  });
  const orders = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValueOnce({ data: [paid] })
      .mockReturnValueOnce(held).mockResolvedValue({ data: [{ ...paid, status: "shipped" }] }),
  };
  if (status === "late" || status === "inflight") orders.limit.mockResolvedValueOnce({ data: [] });
  const items = { select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: [] }) };
  db.from.mockImplementation(table => table === "fnb_orders" ? orders : items);
  const { unmount } = render(<QueryClientProvider client={client}><FnbCounter /></QueryClientProvider>);
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Đã thu" }), { button: 0 });
  const cancel = await screen.findByRole("button", { name: "Huỷ toàn bộ đơn" });
  expect(cancel).toBeEnabled();
  if (["rejoin", "fallback", "closed"].includes(status)) {
    await act(async () => { notify(status === "closed" ? "CLOSED" : status === "fallback" ? "TIMED_OUT" : "CHANNEL_ERROR"); });
    await waitFor(() => expect(cancel).toBeDisabled());
    fireEvent.click(cancel);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(orders.limit).toHaveBeenCalledTimes(1);
    await act(async () => {
      if (status === "fallback") void client.refetchQueries({ queryKey: ["fnb", "orders"] });
      else notify("SUBSCRIBED");
    });
  } else if (status === "paused") {
    try {
      onlineManager.setOnline(false);
      await act(async () => { update(); });
      await waitFor(() => expect(cancel).toBeDisabled());
      expect(orders.limit).toHaveBeenCalledTimes(1);
      fireEvent.click(cancel);
      expect(db.rpc).not.toHaveBeenCalled();
    } finally {
      await act(async () => { onlineManager.setOnline(true); });
    }
  } else {
    await act(async () => { update(); });
  }
  await waitFor(() => expect(orders.limit).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(cancel).toBeDisabled());
  fireEvent.click(cancel);
  expect(db.rpc).not.toHaveBeenCalled();
  if (status === "inflight") {
    await act(async () => { notify("CHANNEL_ERROR"); });
    await act(async () => { finish(); });
    expect(cancel).toBeDisabled();
    await act(async () => { notify("SUBSCRIBED"); });
  }
  if (status === "late") {
    await act(async () => { update(); });
    expect(await screen.findByText("Chưa có đơn đã thu.")).toBeVisible();
  }
  await act(async () => { finish(); });
  if (status === "late") {
    expect(screen.queryByRole("button", { name: "Huỷ toàn bộ đơn" })).toBeNull();
  }
  if (status === "paid" || status === "fallback") {
    await waitFor(() => expect(cancel).toBeEnabled());
  } else {
    expect(await screen.findByText("Chưa có đơn đã thu.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Xem đơn đã bưng" }));
    expect(await screen.findByText(paid.id)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Huỷ toàn bộ đơn" })).toBeNull();
  }
  expect(db.rpc).not.toHaveBeenCalled();
  unmount();
  client.clear();
});
