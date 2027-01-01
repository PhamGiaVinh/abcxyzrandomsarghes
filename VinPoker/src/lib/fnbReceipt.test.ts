import { afterEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { readFnbReceipt } from "./fnbReceipt";

function fixture() {
  const order = { id: "order", club_id: "club", status: "paid", reference_code: "REF-TEST",
    paid_at: "2026-12-05T04:00:00Z", table_label: "12", customer_name: "Khách TEST",
    payment_method: "cash", is_comp: false, subtotal_vnd: 90000 };
  const item = { id: "item", order_id: "order", club_id: "club", name_snapshot: "Trà đào",
    qty: 2, unit_price_snapshot: 70000 };
  const tables: Record<string, { data: unknown; error: unknown }> = {
    fnb_orders: { data: order, error: null }, fnb_order_items: { data: [item], error: null },
    clubs: { data: { id: "club", name: "CLB TEST" }, error: null },
  };
  const filters: unknown[][] = [];
  const signals: AbortSignal[] = [];
  let hung = false;
  const from = vi.fn((table: string) => {
    let signal: AbortSignal;
    const q = {
      select: () => q,
      eq: (key: string, value: string) => { filters.push([table, key, value]); return q; },
      order: () => q, maybeSingle: () => q,
      abortSignal: (value: AbortSignal) => { signal = value; signals.push(value); return q; },
      then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => (hung
        ? new Promise(done => signal.addEventListener("abort", () => done({ data: null, error: { message: "abort" } }), { once: true }))
        : Promise.resolve(tables[table])).then(resolve, reject),
    };
    return q;
  });
  return { order, item, tables, filters, signals, from, hang: () => { hung = true; },
    client: { from } as unknown as SupabaseClient<Database> };
}
afterEach(() => vi.useRealTimers());
it("uses the stored total, scopes all reads and never derives a total from menu prices", async () => {
  const f = fixture();
  const r = await readFnbReceipt(f.client, "club", "order");
  expect(r.total).toBe(90000);
  expect(r.items[0]).toEqual({ id: "item", name: "Trà đào", quantity: 2, unitPrice: 70000 });
  expect(f.filters).toContainEqual(["fnb_orders", "club_id", "club"]);
  expect(f.filters).toContainEqual(["fnb_order_items", "club_id", "club"]);
  expect(f.filters).toContainEqual(["fnb_order_items", "order_id", "order"]);
  expect(f.filters).toContainEqual(["clubs", "id", "club"]);
  expect(f.from).toHaveBeenCalledTimes(3);
});
it.each(["fnb_orders", "fnb_order_items", "clubs"])("refuses an unavailable %s read", async table => {
  const f = fixture(); f.tables[table] = { data: null, error: { message: "503" } };
  await expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.loadError");
});
it.each(["pending", "cancelled", "expired"])("refuses a %s order", async status => {
  const f = fixture(); f.order.status = status;
  await expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.statusError");
});
it("rejects a line from a different order even when it has the same club", async () => {
  const f = fixture(); f.item.order_id = "other";
  await expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.itemsError");
});
it("rejects an order from a different club", async () => {
  const f = fixture(); f.order.club_id = "other";
  await expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.scopeError");
});
it("keeps a stored zero complimentary order and accepts shipped orders", async () => {
  const f = fixture(); f.order.is_comp = true; f.order.subtotal_vnd = 0; f.order.status = "shipped";
  expect(await readFnbReceipt(f.client, "club", "order")).toMatchObject({ total: 0, complimentary: true });
});
it("rejects inconsistent comp money and missing items", async () => {
  const f = fixture(); f.order.is_comp = true;
  await expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.invalidError");
  f.order.is_comp = false; f.tables.fnb_order_items.data = null;
  await expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.invalidError");
});
it("aborts all receipt reads at the deadline", async () => {
  vi.useFakeTimers(); const f = fixture(); f.hang();
  const pending = expect(readFnbReceipt(f.client, "club", "order")).rejects.toThrow("fnbReceipt.loadError");
  await vi.advanceTimersByTimeAsync(10001);
  await pending;
  expect(f.signals).toHaveLength(3);
  expect(f.signals.every(signal => signal.aborted)).toBe(true);
});
it("keeps the original subtotal and identifies cancelled items separately",async()=>{
  const f=fixture();
  Object.assign(f.item,{line_status:"cancelled"});
  const r=await readFnbReceipt(f.client,"club","order");
  expect(r.total).toBe(90000);
  expect(r.items[0].cancelled).toBe(true);
});
