import { afterEach, expect, it, vi } from "vitest";
import { readStockOrder } from "./readStockOrder";

const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const id = "20000000-0000-4000-8000-000000000001";
const order = { id, club_id: "a", reference_code: "FNB-12345678", is_comp: false };
const row = { ref_id: id, ref_type: "order", club_id: "a" };
const signal = new AbortController().signal;
function query(data: unknown, count = 1) {
  const q = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockResolvedValue({ data, count, error: null }),
  };
  from.mockReturnValueOnce(q);
  return q;
}
afterEach(() => from.mockReset());

it("looks up the exact reference across the club's full history", async () => {
  const orders = query([order]);
  const stock = query(Array(15).fill(row), 15);
  const result = await readStockOrder("a", "fnb-12345678", signal);
  expect(orders.eq).toHaveBeenCalledWith("reference_code", order.reference_code);
  expect(orders.eq).toHaveBeenCalledWith("club_id", "a");
  expect(stock.eq).toHaveBeenCalledWith("club_id", "a");
  expect(stock.eq).toHaveBeenCalledWith("ref_id", id);
  expect(stock.eq).toHaveBeenCalledWith("ref_type", "order");
  expect(result?.rows).toHaveLength(15);
  expect(result?.isComp).toBe(false);
});

it("uses the server COMP marker even when a gift and a sale share the same stock reason", async () => {
  query([{ ...order, is_comp: true, reference_code: null }]);
  query([{ ...row, reason: "sale" }]);
  expect((await readStockOrder("a", id, signal))?.isComp).toBe(true);
});

it("does not classify an order without an explicit COMP marker", async () => {
  query([{ ...order, is_comp: null }]);
  query([row]);
  await expect(readStockOrder("a", id, signal)).rejects.toThrow();
});

it("accepts an exact order ID without a bank reference", async () => {
  const orders = query([{ ...order, reference_code: null }]);
  query([], 0);
  const result = await readStockOrder("a", id, signal);
  expect(orders.eq).toHaveBeenCalledWith("id", id);
  expect(result?.rows).toEqual([]);
});

it.each([[], [order, order], [{...order, club_id:"b"}], [{...order, reference_code:"OTHER"}]].map(rows => ({rows})))(
  "never reads movements for missing, ambiguous or foreign orders $rows", async ({rows}) => {
    query(rows);
    expect(await readStockOrder("a", order.reference_code, signal)).toBeNull();
    expect(from).toHaveBeenCalledTimes(1);
  });

it.each([{count:2}, {club_id:"b"}, {ref_id:"another"}, {ref_type:"stocktake"}])(
  "refuses incomplete or unrelated rows %j", async ({count, ...change}) => {
    query([order]);
    query([{ ...row, ...change }], count);
    await expect(readStockOrder("a", id, signal)).rejects.toThrow();
  });
