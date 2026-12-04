import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export interface FnbReceipt {
  orderId: string;
  clubId: string;
  clubName: string;
  reference: string | null;
  paidAt: string;
  tableLabel: string | null;
  customerName: string | null;
  paymentMethod: "cash" | "bank_transfer";
  complimentary: boolean;
  total: number;
  items: { id: string; name: string; quantity: number; unitPrice: number }[];
}

export async function readFnbReceipt(
  client: Pick<SupabaseClient<Database>, "from">,
  clubId: string,
  orderId: string,
): Promise<FnbReceipt> {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 10_000);
  const [order, items, club] = await Promise.all([
    client.from("fnb_orders")
      .select("id,club_id,status,reference_code,paid_at,table_label,customer_name,payment_method,is_comp,subtotal_vnd")
      .eq("club_id", clubId).eq("id", orderId).abortSignal(controller.signal).maybeSingle(),
    client.from("fnb_order_items")
      .select("id,club_id,order_id,name_snapshot,qty,unit_price_snapshot")
      .eq("club_id", clubId).eq("order_id", orderId).order("id").abortSignal(controller.signal),
    client.from("clubs").select("id,name").eq("id", clubId).abortSignal(controller.signal).maybeSingle(),
  ]).finally(() => clearTimeout(deadline));
  if (order.error || items.error || club.error) throw new Error("Chưa tải đủ dữ liệu hóa đơn. Hãy thử lại.");
  const row = order.data;
  if (!row || row.id !== orderId || row.club_id !== clubId || club.data?.id !== clubId) {
    throw new Error("Chưa xác minh được đơn và CLB của hóa đơn.");
  }
  if (row.status !== "paid" && row.status !== "shipped") {
    throw new Error("Đơn chưa thanh toán hoặc đã hủy. Hãy kiểm tra lại tại quầy.");
  }
  if (typeof club.data.name !== "string" || !club.data.name.trim()
    || !row.paid_at || !Number.isFinite(Date.parse(row.paid_at))
    || typeof row.is_comp !== "boolean"
    || !Number.isSafeInteger(row.subtotal_vnd) || row.subtotal_vnd < 0
    || (row.is_comp && row.subtotal_vnd !== 0)
    || !["cash", "bank_transfer"].includes(row.payment_method)
    || !Array.isArray(items.data) || items.data.length === 0) {
    throw new Error("Thiếu thông tin thanh toán hoặc chi tiết món để in hóa đơn.");
  }
  const seen = new Set<string>();
  for (const item of items.data) {
    if (item.club_id !== clubId || item.order_id !== orderId || !item.id || seen.has(item.id)
      || typeof item.name_snapshot !== "string" || !item.name_snapshot.trim()
      || !Number.isSafeInteger(item.qty) || item.qty <= 0
      || !Number.isSafeInteger(item.unit_price_snapshot) || item.unit_price_snapshot < 0) {
      throw new Error("Chi tiết món chưa khớp với đơn. Hãy tải lại trước khi in.");
    }
    seen.add(item.id);
  }
  return {
    orderId, clubId, clubName: club.data.name, reference: row.reference_code,
    paidAt: row.paid_at, tableLabel: row.table_label, customerName: row.customer_name,
    paymentMethod: row.payment_method, complimentary: row.is_comp, total: row.subtotal_vnd,
    items: items.data.map(item => ({ id: item.id, name: item.name_snapshot, quantity: item.qty, unitPrice: item.unit_price_snapshot })),
  };
}
