import { useRef } from "react";
import { useForegroundAccess } from "@/hooks/useForegroundAccess";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { readDutySnapshot } from "@/lib/dealerApp/dutySnapshot";
import { FEATURES } from "@/lib/featureFlags";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { dealerDataSource } from "@/lib/dealerApp/dataSource";

export interface DealerTableArrival {
  assignment_id: string;
  table_session_id: string;
  table_name: string;
  acknowledged_at: string | null;
  attendance_id: string;
  dispatch_at: string;
  incoming: boolean;
}

// Additive RPCs are pending generated type refresh, like the roster RPCs.
const db = supabase as unknown as {
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};

const validTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));

export function useTableArrival(dealerId?: string, clubId?: string) {
  const { user, session, loading } = useAuth();
  const qc = useQueryClient();
  const timed = FEATURES.dealerDutyTime;
  const live = dealerDataSource() === "live" && !loading && !!user && !!dealerId && (!timed || !!clubId);
  const access = useForegroundAccess(live);
  const ready = live && access.online && access.visible;
  const scope = ["dealerTableArrival", user?.id, dealerId, clubId, sessionReadEpoch(session), timed] as const;
  const key = [...scope, access.epoch] as const;
  const query = useQuery({
    queryKey: key,
    enabled: ready, gcTime: 0, retry: false,
    refetchInterval: 5_000,
    queryFn: async ({signal}) => {
      if (timed) {
        const { data, error } = await observeTrackerContextRead(db.rpc("dealer_duty_time_v1", { p_club: clubId, p_dealer: dealerId }));
        if (signal.aborted) throw new Error("Abandoned duty read");
        if (error) throw error;
        return readDutySnapshot(data, user?.id, clubId, dealerId);
      }
      const { data, error } = await observeTrackerContextRead(db.rpc("dealer_get_table_arrivals_v1", { p_dealer_id: dealerId }));
      if (signal.aborted) throw new Error("Abandoned arrival read");
      if (error) throw error;
      if (!Array.isArray(data) || data.some((row) => !row || typeof row.assignment_id !== "string" || !row.assignment_id.trim()
        || typeof row.table_session_id !== "string" || !row.table_session_id.trim() || typeof row.table_name !== "string" || !row.table_name.trim()
        || typeof row.attendance_id !== "string" || !row.attendance_id.trim() || !validTime(row.dispatch_at)
        || typeof row.incoming !== "boolean"
        || !(row.acknowledged_at === null || validTime(row.acknowledged_at)))) {
        throw new Error("Invalid dealer arrival response");
      }
      return { rows: data as DealerTableArrival[], duty: null, observed: null };
    },
  });
  const locks = useRef(new Set<string>());
  const acknowledge = useMutation({
    mutationKey: scope,
    // Never queue an arrival for automatic replay after the connection returns.
    networkMode: "always",
    retry: false,
    mutationFn: async (arrival: DealerTableArrival) => {
      if (!ready || !user || !dealerId || !navigator.onLine || document.visibilityState === "hidden"
          || qc.getQueryState(key)?.fetchStatus !== "idle" || qc.getQueryData(key) !== query.data || !query.data?.rows.includes(arrival)
          || arrival.acknowledged_at !== null) throw new Error("Live dealer required");
      const { data, error } = await waitForManualPlayerResponse(db.rpc("dealer_ack_table_arrival_v1", {
        p_assignment_id: arrival.assignment_id,
        p_table_session_id: arrival.table_session_id,
        p_attendance_id: arrival.attendance_id,
        p_dispatch_at: arrival.dispatch_at,
      }));
      if (error) throw error;
      const ack = data as Partial<DealerTableArrival> | null;
      if (ack?.assignment_id !== arrival.assignment_id || ack.table_session_id !== arrival.table_session_id
        || ack.attendance_id !== arrival.attendance_id || ack.dispatch_at !== arrival.dispatch_at
        || !validTime(ack.acknowledged_at)) throw new Error("Invalid arrival acknowledgement");
      return ack;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: scope }),
  });
  async function confirm(arrival: DealerTableArrival) {
    const id = JSON.stringify(scope);
    if (locks.current.has(id) || !ready || query.isFetching || query.isError || query.isPaused) return;
    locks.current.add(id);
    try { await acknowledge.mutateAsync(arrival); }
    catch { /* Render errors only for the same unconfirmed dispatch after readback. */ }
    finally { locks.current.delete(id); }
  }
  return { live, access, query, acknowledge, confirm };
}
