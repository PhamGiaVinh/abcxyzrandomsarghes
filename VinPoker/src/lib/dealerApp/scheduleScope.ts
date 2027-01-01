import type { DealerShiftView } from "@/types/dealerApp";
import { localWeekBounds } from "@/lib/shiftPlanner";
import { DEALER_TZ_OFFSET_MINUTES } from "./constants";

type Dealer = { dealerId: string; clubId: string } | null | undefined;

export function matchesDealer(shift: DealerShiftView, dealer: Dealer) {
  return !!dealer?.clubId && !!dealer.dealerId && shift.clubId === dealer.clubId &&
    shift.dealerId === dealer.dealerId && !!shift.id &&
    ["published", "confirmed", "checked_in", "closed"].includes(shift.status) &&
    Date.parse(shift.scheduledStartAt) < Date.parse(shift.scheduledEndAt);
}

export function matchesWeek(shifts: DealerShiftView[], dealer: Dealer, anchor: string) {
  // Keep the same one-day overlap as useWeeklySchedule for overnight shifts.
  const { startMs, endMs } = localWeekBounds(anchor, DEALER_TZ_OFFSET_MINUTES);
  return !!dealer?.clubId && !!dealer.dealerId && shifts.every(shift => {
    const start = Date.parse(shift.scheduledStartAt);
    return matchesDealer(shift, dealer) && start >= startMs - 86_400_000 && start < endMs;
  });
}
