import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { localWeekBounds } from "@/lib/shiftPlanner";
import { dealerKeys } from "@/lib/dealerApp/queryKeys";
import { useScheduleScope, type ScheduleMember } from "./useScheduleScope";
import { matchesWeek } from "@/lib/dealerApp/scheduleScope";
import { DEALER_TZ_OFFSET_MINUTES } from "@/lib/dealerApp/constants";
import { mockWeekShifts } from "@/lib/dealerApp/mockDealerData";
import { mapAssignmentRow } from "@/lib/dealerApp/mapRow";
import type { DealerShiftView } from "@/types/dealerApp";

const DAY_MS = 86_400_000;

/** All of the dealer's assignments overlapping the local week containing
 *  `anchorDate`. The −1 day low bound catches shifts (18–02 / 00–08) whose start
 *  straddles the week boundary. READ ONLY — dealer_shift_assignments only. */
export function useWeeklySchedule(member: ScheduleMember, anchorDate: string) {
  const dealerId = member?.dealerId;
  const { source, enabled, key } = useScheduleScope(member);
  return useQuery({
    queryKey: [...dealerKeys.week(dealerId, anchorDate), ...key],
    enabled,
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<DealerShiftView[]> => {
      if (source === "mock") return mockWeekShifts(anchorDate, dealerId);
      if (!enabled || !dealerId || !member) return [];
      const { startMs, endMs } = localWeekBounds(anchorDate, DEALER_TZ_OFFSET_MINUTES);
      const lowIso = new Date(startMs - DAY_MS).toISOString();
      const highIso = new Date(endMs).toISOString();
      const { data, error } = await supabase
        .from("dealer_shift_assignments")
        .select(
          "id, club_id, dealer_id, work_date, scheduled_start_at, scheduled_end_at, role, status, checked_in_at, checked_out_at"
        )
        .eq("club_id", member.clubId)
        .eq("dealer_id", dealerId)
        // Dealer app must only ever see PUBLISHED schedule + its live lifecycle —
        // never a floor's 'draft' (or 'superseded'/'cancelled'/'no_show') rows.
        // Same visible set as useTodayShift. Status domain: draft | published |
        // confirmed | checked_in | closed | cancelled | no_show
        // (dealer_shift_assignments CHECK, migration 20260827000000).
        // TODO(Patch 1): also enforce published-only at the RLS layer for dealer
        // self-reads so this is defence-in-depth, not the only guard.
        .in("status", ["published", "confirmed", "checked_in", "closed"])
        .gte("scheduled_start_at", lowIso)
        .lt("scheduled_start_at", highIso).abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("dealer_week_unavailable");
      const rows = data.map(mapAssignmentRow);
      if (!matchesWeek(rows, member, anchorDate)) throw new Error("dealer_week_scope");
      return rows;
    },
  });
}
