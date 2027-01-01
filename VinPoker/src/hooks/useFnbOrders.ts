import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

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
  items: FnbOrderItem[];
};

/**
 * Counter order list (RLS-scoped direct reads — no RPC). Two reads (orders in `statuses` + their
 * items) grouped client-side. The paid tab re-reads on kitchen updates. All tabs keep
 * the 15s poll fallback. Counter mutations invalidate
 * `['fnb','orders',clubId]`. `fnb_*` is untyped → `supabase as any`.
 */
export function useFnbOrders(clubId: string | undefined, statuses: FnbOrderStatus[]) {
  const {user,session,loading:authLoading}=useAuth();
  const actor=authLoading?undefined:user?.id;
  const epoch=sessionReadEpoch(session);
  const qc = useQueryClient();
  const instanceId = useRef(Math.random().toString(36).slice(2, 8)).current;
  const paidTab = statuses.length === 1 && statuses[0] === "paid";
  const [gap, setGap] = useState<{ clubId: string; actor: string; epoch: number; reads: number }>();
  useEffect(() => {
    if (!paidTab || !actor || !clubId) return;
    const channel = supabase.channel(`fnb-counter:${clubId}:${instanceId}:${epoch}`);
    const current = { queryKey: ["fnb", "orders", clubId, ["paid"], actor, epoch], exact: true };
    const refresh = () => {
      // A first read can still be waiting for items from before the kitchen update.
      const state = qc.getQueryState(current.queryKey);
      if (state?.fetchStatus === "fetching" && state.data === undefined) {
        void qc.cancelQueries(current);
      }
      void qc.invalidateQueries(current);
    };
    for (const table of ["fnb_orders", "fnb_order_items"]) {
      channel.on("postgres_changes", {
        event: "UPDATE", schema: "public", table, filter: `club_id=eq.${clubId}`,
      }, refresh);
    }
    // An order may have changed between the initial read and joining, or while disconnected.
    let active = true;
    channel.subscribe(status => {
      if (!active) return;
      if (status === "SUBSCRIBED") {
        refresh();
        return;
      }
      // Keep the last receipt visible, but wait for a new paid list before allowing cancellation.
      const state = qc.getQueryState(current.queryKey);
      if (state?.data !== undefined) {
        setGap({ clubId, actor, epoch, reads: state.dataUpdateCount });
        if (state.fetchStatus === "fetching") void qc.cancelQueries(current);
      }
    });
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [paidTab, actor, clubId, epoch, instanceId, qc]);

  const queryKey = ["fnb", "orders", clubId, statuses, actor, epoch];
  const query = useQuery({
    queryKey,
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
      return list.map((o) => ({ ...o, items: byOrder[o.id] ?? [] }));
    },
  });
  const awaitingPaidRefresh = paidTab && !!gap && gap.clubId === clubId && gap.actor === actor &&
    gap.epoch === epoch && gap.reads === qc.getQueryState(queryKey)?.dataUpdateCount;
  return { ...query, awaitingPaidRefresh };
}
