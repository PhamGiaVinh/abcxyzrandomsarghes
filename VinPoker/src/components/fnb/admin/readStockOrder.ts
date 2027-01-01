import { supabase } from "@/integrations/supabase/client";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function readStockOrder(clubId: string, input: string, signal: AbortSignal) {
  const code = input.trim();
  if (!clubId || !code) return null;
  const byId = uuid.test(code);
  const field = byId ? "id" : "reference_code";
  const value = byId ? code.toLowerCase() : code.toUpperCase();
  const orders = await observeTrackerContextRead(supabase.from("fnb_orders")
    .select("id,club_id,reference_code,is_comp").eq("club_id", clubId)
    .eq(field, value).limit(2).abortSignal(signal));
  if (orders.error || !Array.isArray(orders.data)) throw new Error("stock_order_unverified");
  const [order] = orders.data;
  if (orders.data.length !== 1 || !order || !uuid.test(order.id)
    || order.club_id !== clubId || order[field] !== value) return null;

  if (typeof order.is_comp !== "boolean") throw new Error("stock_order_comp_unverified");
  const stock = await observeTrackerContextRead(supabase.from("fnb_stock_movements")
    .select("*", { count: "exact" }).eq("club_id", clubId)
    .eq("ref_type", "order").eq("ref_id", order.id)
    .order("created_at", { ascending: false }).order("id").abortSignal(signal));
  if (stock.error || !Array.isArray(stock.data) || stock.count !== stock.data.length
    || stock.data.some(row => row.club_id !== clubId || row.ref_type !== "order" || row.ref_id !== order.id)) {
    throw new Error("stock_order_history_unverified");
  }
  return { id: order.id, reference: order.reference_code, isComp: order.is_comp, rows: stock.data };
}
