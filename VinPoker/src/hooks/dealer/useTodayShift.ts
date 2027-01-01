import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dealerKeys } from "@/lib/dealerApp/queryKeys";
import { useScheduleScope, type ScheduleMember } from "./useScheduleScope";
import { matchesDealer } from "@/lib/dealerApp/scheduleScope";
import { mockTodayShift } from "@/lib/dealerApp/mockDealerData";
import { mapAssignmentRow } from "@/lib/dealerApp/mapRow";
import type { DealerShiftView } from "@/types/dealerApp";

/** The dealer's single live assignment for `workDate` (planner enforces one live
 *  assignment per dealer per day). READ ONLY — dealer_shift_assignments only;
 *  RLS limits rows to the caller's own. */
export function useTodayShift(member: ScheduleMember, workDate: string) {
  const dealerId = member?.dealerId;
  const { source, enabled, key } = useScheduleScope(member);
  return useQuery({
    queryKey: [...dealerKeys.today(dealerId, workDate), ...key],
    enabled,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<DealerShiftView | null> => {
      if (source === "mock") return mockTodayShift(workDate, dealerId);
      if (!enabled || !dealerId || !member) return null;
      const { data, error } = await supabase
        .from("dealer_shift_assignments")
        .select(
          "id, club_id, dealer_id, work_date, scheduled_start_at, scheduled_end_at, role, status, checked_in_at, checked_out_at"
        )
        .eq("club_id", member.clubId)
        .eq("dealer_id", dealerId)
        .eq("work_date", workDate)
        .in("status", ["published", "confirmed", "checked_in", "closed"])
        .order("scheduled_start_at", { ascending: true })
        .limit(1)
        .abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const row = mapAssignmentRow(data);
      if (!matchesDealer(row, member) || row.workDate !== workDate) throw new Error("dealer_day_scope");
      return row;
    },
  });
}
