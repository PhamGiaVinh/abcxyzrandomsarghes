import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { useFnbOrders } from "./useFnbOrders";

const db = vi.hoisted(() => ({
  from: vi.fn(), channel: vi.fn(), removeChannel: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("./useAuth", () => ({ useAuth: () => ({ user: { id: "counter" }, session: null }) }));

it.each(["cached", "first read", "line"])("refreshes paid orders on a kitchen update during %s", async kind => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const events = new Map<string, () => void>();
  const channel = {
    on: vi.fn((_, filter, callback) => {
      expect(filter).toMatchObject({ event: "UPDATE", schema: "public", filter: "club_id=eq.club" });
      events.set(filter.table, callback);
      return channel;
    }),
    subscribe: vi.fn(),
  };
  db.channel.mockReturnValue(channel);
  const paid = { id: "order", club_id: "club", status: "paid" };
  const item = { order_id: paid.id, line_status: "paid" };
  const shipped = { ...item, line_status: "shipped" };
  let finish!: () => void;
  const pending = new Promise(resolve => { finish = () => resolve({ data: [item] }); });
  const orders = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValueOnce({ data: [paid] })
      .mockResolvedValue({ data: kind === "line" ? [paid] : [] }),
  };
  const items = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnValueOnce(pending).mockResolvedValue({ data: [shipped] }),
  };
  db.from.mockImplementation(table => table === "fnb_orders" ? orders : items);
  const { result, unmount } = renderHook(() => useFnbOrders("club", ["paid"]), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(items.in).toHaveBeenCalledWith("order_id", [paid.id]));
  if (kind !== "first read") {
    finish();
    await waitFor(() => expect(result.current.data?.[0]?.items).toEqual([item]));
  }
  expect(channel.subscribe).toHaveBeenCalledTimes(1);
  await act(async () => {
    events.get(kind === "line" ? "fnb_order_items" : "fnb_orders")!();
    finish();
  });
  await waitFor(() => expect(result.current.data).toEqual(kind === "line" ? [{ ...paid, items: [shipped] }] : []));
  expect(orders.limit).toHaveBeenCalledTimes(2);
  expect(channel.subscribe).toHaveBeenCalledTimes(1);
  unmount();
  expect(db.removeChannel).toHaveBeenCalledWith(channel);
  client.clear();
});

it("removes the paid subscription on club and tab changes without refreshing the next club", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const orders = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [] }),
  };
  db.from.mockReturnValue(orders);
  const channels = ["a", "b"].map(club => {
    const channel = {
      on: vi.fn((_, filter, _callback: () => void) => {
        expect(filter.filter).toBe("club_id=eq." + club);
        return channel;
      }),
      subscribe: vi.fn(),
    };
    return channel;
  });
  db.channel.mockClear().mockReturnValueOnce(channels[0]).mockReturnValueOnce(channels[1]);
  const { rerender, result, unmount } = renderHook(
    ({ club, paid }) => useFnbOrders(club, [paid ? "paid" : "pending"]),
    { initialProps: { club: "a", paid: true },
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> },
  );
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  rerender({ club: "b", paid: true });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(db.removeChannel).toHaveBeenCalledWith(channels[0]);
  await act(async () => { channels[0].on.mock.calls[0][2](); });
  expect(orders.limit).toHaveBeenCalledTimes(2);
  rerender({ club: "b", paid: false });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(db.removeChannel).toHaveBeenCalledWith(channels[1]);
  expect(db.channel).toHaveBeenCalledTimes(2);
  unmount();
  client.clear();
});

it("rechecks paid orders when the channel first joins and rejoins after a missed update", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const paid = { id: "order", club_id: "club", status: "paid" };
  const orders = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [paid] }).mockResolvedValue({ data: [] }),
  };
  const items = { select: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: [] }) };
  db.from.mockImplementation(table => table === "fnb_orders" ? orders : items);
  let notify: ((state: string) => void) | undefined;
  const channel = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn(callback => { notify = callback; }),
  };
  db.channel.mockReturnValue(channel);
  const { result, unmount } = renderHook(() => useFnbOrders("club", ["paid"]), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.data).toEqual([]));
  expect(notify).toBeTypeOf("function");
  await act(async () => { notify!("SUBSCRIBED"); });
  await waitFor(() => expect(result.current.data).toEqual([{ ...paid, items: [] }]));
  await act(async () => { notify!("CHANNEL_ERROR"); });
  expect(orders.limit).toHaveBeenCalledTimes(2);
  await act(async () => { notify!("SUBSCRIBED"); });
  await waitFor(() => expect(result.current.data).toEqual([]));
  expect(orders.limit).toHaveBeenCalledTimes(3);
  unmount();
  client.clear();
});
