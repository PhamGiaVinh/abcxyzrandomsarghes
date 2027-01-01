import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { useFnbKitchen } from "./useFnbKitchen";

const db = vi.hoisted(() => ({
  from: vi.fn(), channel: vi.fn(), removeChannel: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("./useAuth", () => ({ useAuth: () => ({ user: { id: "cook" }, session: null }) }));

it.each(["whole order", "prepared line"])("refreshes a pending first read on cancellation of a %s", async kind => {
  const paid = { id: "old", status: "paid" };
  const kept = { id: "kept", order_id: "old", line_status: "paid" };
  const removed = { id: "removed", order_id: "old", line_status: "cancelled" };
  const partial = kind === "prepared line";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const events = new Map<string, () => void>();
  const channel = {
    on: vi.fn((_, filter, callback) => {
      expect(filter.filter).toBe("club_id=eq.club");
      events.set(filter.table, callback);
      return channel;
    }),
    subscribe: vi.fn(),
  };
  db.channel.mockReturnValue(channel);
  let finish!: () => void;
  const staleItems = new Promise(resolve => {
    finish = () => resolve({ data: [{ order_id: "old", line_status: "paid" }] });
  });
  const orders = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValueOnce({ data: [paid] })
      .mockResolvedValue({ data: partial ? [paid] : [] }),
  };
  const items = { select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnValueOnce(staleItems).mockResolvedValue({ data: [kept, removed] }) };
  db.from.mockImplementation(table => table === "fnb_orders" ? orders : items);
  const { result, unmount } = renderHook(() => useFnbKitchen("club"), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(items.in).toHaveBeenCalledWith("order_id", ["old"]));
  await act(async () => {
    if (!partial) events.get("fnb_orders")!();
    events.get("fnb_order_items")!();
    finish();
  });
  await waitFor(() => expect(result.current.data).toEqual(partial ? [{ ...paid, items: [kept, removed] }] : []));
  expect(orders.limit.mock.calls.length).toBeGreaterThan(1);
  unmount();
  expect(db.removeChannel).toHaveBeenCalledWith(channel);
  client.clear();
});
