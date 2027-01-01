import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

import { z } from "zod";

const orderSession = z.object({
  table_id: z.string().uuid(),
  session_id: z.string().uuid(),
  tournament_id: z.string().uuid().nullable(),
  table_name: z.string().trim().min(1),
});
export type FnbOrderStatus = "pending" | "paid" | "shipped" | "cancelled" | "expired";

export type FnbOrderItem = {
  id: string; order_id: string; menu_item_id: string; name_snapshot: string;
  qty: number; unit_price_snapshot: number; line_status: FnbOrderStatus; shipped_at?: string | null;
};
export type FnbOrder = {
  id: string; club_id: string; status: FnbOrderStatus; source: string;
  table_label: string | null; customer_name: string | null; note: string | null;
  reference_code?: string | null;
  is_comp?: boolean;
  subtotal_vnd: number; cogs_vnd: number;
  created_at: string; paid_at: string | null;
  // A2 — soft links (reporting-only); undefined until migration 20261111000014 is applied live.
  table_ref?: string | null; player_ref?: string | null;
  // GQR — guest QR ordering; undefined until 20261111000017 applied.
  guest_seat?: number | null; payment_method?: string | null;
  orderSession?: z.infer<typeof orderSession>;
  items: FnbOrderItem[];
};

/**
 * Counter order list with a club-scoped receipt lookup for table orders. Reads (orders in `statuses` + their
 * items) grouped client-side. Light 15s poll so the pending/paid tabs stay fresh without realtime
 * (the live Kitchen Display gets realtime in F6). Counter mutations invalidate
 * `['fnb','orders',clubId]`. `fnb_*` is untyped → `supabase as any`.
 */
export function useFnbOrders(clubId: string | undefined, statuses: FnbOrderStatus[]) {
  const {user,session,loading:authLoading}=useAuth();
  const actor=authLoading?undefined:user?.id;
  const epoch=sessionReadEpoch(session);
  return useQuery({
    queryKey: ["fnb", "orders", clubId, statuses, actor, epoch],
    enabled: !!actor && !!clubId && statuses.length > 0,
    refetchInterval: 15000,
    queryFn: async (): Promise<FnbOrder[]> => {
      const sb = supabase as any;
      const { data: orders, error } = await sb.from("fnb_orders")
        .select("*").eq("club_id", clubId).in("status", statuses)
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      if (!Array.isArray(orders)) throw new Error("Không xác minh được danh sách đơn.");
      const list = orders as FnbOrder[];
      if (list.length === 0) return [];
      const ids = list.map((o) => o.id);
      const { data: items, error: e2 } = await sb.from("fnb_order_items").select("*").in("order_id", ids);
      if (e2) throw e2;
      if (!Array.isArray(items)) throw new Error("Không xác minh được chi tiết đơn.");
      const byOrder: Record<string, FnbOrderItem[]> = {};
      for (const it of items as FnbOrderItem[]) {
        (byOrder[it.order_id] ??= []).push(it);
      }
      const tableIds = list.filter(o => o.club_id === clubId && o.source === "table" && o.table_ref).map(o => o.id);
      const sessions = new Map<string, z.infer<typeof orderSession>>();
      if (clubId && tableIds.length) {
        const result = await supabase.rpc("fnb_order_sessions_v1", { p_club_id: clubId, p_order_ids: tableIds });
        const rows = result.data;
        if (!result.error && rows && typeof rows === "object" && !Array.isArray(rows)) {
          for (const id of tableIds) {
            const parsed = orderSession.safeParse(rows[id]);
            if (parsed.success) sessions.set(id, parsed.data);
          }
        }
      }
      return list.map((o) => ({ ...o, orderSession: sessions.get(o.id), items: byOrder[o.id] ?? [] }));
    },
  });
}
