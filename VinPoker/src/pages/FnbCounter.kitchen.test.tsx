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

it.each(["shipped", "line", "amount", "other club", "failed", "unmounted", "unchanged"])(
  "checks the current paid receipt before sending cancellation with a silent channel (%s)", async scenario => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    load.mockResolvedValue(scope(true));
    db.rpc.mockClear().mockResolvedValue({ data: { ok: true, order_id: "paid-order" }, error: null });
    let reply!: () => void;
    if (scenario === "unchanged") db.rpc.mockImplementationOnce(() => new Promise(resolve => {
      reply = () => resolve({ data: { ok: true, order_id: "paid-order" }, error: null });
    }));
    const paid = { id: "paid-order", club_id: "club", status: "paid", subtotal_vnd: 50000 };
    const line = { id: "tea", order_id: paid.id, qty: 1, line_status: "paid", shipped_at: null };
    const channel = { on: vi.fn().mockReturnThis(), subscribe: vi.fn() };
    db.channel.mockReturnValue(channel);
    let finish!: () => void;
    const next = scenario === "amount" ? { ...paid, subtotal_vnd: 60000 }
      : scenario === "other club" ? { ...paid, club_id: "other" } : paid;
    const pending = new Promise(resolve => {
      finish = () => resolve(scenario === "failed" ? { error: new Error("offline") }
        : { data: scenario === "shipped" ? [] : [next] });
    });
    const orders = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValueOnce({ data: [paid] })
        .mockReturnValueOnce(pending).mockResolvedValue({ data: [] }),
    };
    const items = { select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValueOnce({ data: [line] })
      .mockResolvedValue({ data: [scenario === "line" ? { ...line, line_status: "shipped" } : line] }) };
    db.from.mockImplementation(table => table === "fnb_orders" ? orders : items);
    const { unmount } = render(<QueryClientProvider client={client}><FnbCounter /></QueryClientProvider>);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Đã thu" }), { button: 0 });
    const button = await screen.findByRole("button", { name: "Huỷ toàn bộ đơn" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(db.rpc).not.toHaveBeenCalled();
    await waitFor(() => expect(button).toBeDisabled());
    expect(orders.limit).toHaveBeenCalledTimes(2);
    if (scenario === "unmounted") unmount();
    await act(async () => { finish(); await pending; });
    if (scenario === "unchanged") {
      await waitFor(() => expect(db.rpc).toHaveBeenCalledTimes(1));
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(orders.limit).toHaveBeenCalledTimes(2);
      await act(async () => { reply(); });
      expect(db.rpc).toHaveBeenCalledTimes(1);
      expect(db.rpc).toHaveBeenCalledWith("fnb_cancel_order", { p_order_id: paid.id, p_reason: "Hoàn tại quầy" });
    } else {
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(db.rpc).not.toHaveBeenCalled();
    }
    unmount();
    client.clear();
    db.rpc.mockClear();
  },
);
