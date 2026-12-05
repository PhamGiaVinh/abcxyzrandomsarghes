import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { loadScheduledArrivalSource } from "./scheduledArrivalSource.ts";
import type { ScheduledDealerArrival } from "./scheduledRotationForecast.ts";
import { scoreFreshArrivalCandidate } from "./dealerCandidateScore.ts";
import { SWING_POLICY } from "./swingPolicy.ts";

type ArrivalSource = Awaited<ReturnType<typeof loadScheduledArrivalSource>>;
const unavailable = (): never => { throw new Error("scheduled_arrival_eligibility_unavailable"); };

/**
 * IF the dealer checks in on time, using a new attendance as canonical222 does.
 * Input must come from the server source reader, never a submitted client DTO.
 * This proves no actual attendance, lock or acquisition and cannot authorize one.
 * Per-table pool/skill constraints remain the rotation solver's responsibility.
 */
export function qualifyScheduledArrivals(source: ArrivalSource, options: {
  nowMs: number; scheduledPoolEnabled: boolean; avgBreakRatio: number | null;
}): ScheduledDealerArrival[] {
  if (!Number.isFinite(options.nowMs) || typeof options.scheduledPoolEnabled !== "boolean"
    || (options.avgBreakRatio !== null && (!Number.isFinite(options.avgBreakRatio)
      || options.avgBreakRatio < 0 || options.avgBreakRatio > 1))) return unavailable();
  const blocked = new Set([...source.poolEntryBlockerDealerIds, ...source.checkedInScheduledDealerIds]);
  const horizon = options.nowMs + SWING_POLICY.rest.predictiveHorizonMinutes * 60_000;
  return source.arrivals.map(row => {
    let eligibility: ScheduledDealerArrival["eligibility"];
    if (!options.scheduledPoolEnabled || row.eligibility.state === "blocked" || blocked.has(row.dealerId)
      || !["published", "confirmed"].includes(row.state) || row.arrivalAtMs !== null || row.late
      || row.startAtMs <= options.nowMs || row.startAtMs > horizon) {
      eligibility = { state: "blocked" };
    } else if (source.openLegacyShifts === null) {
      eligibility = { state: "unavailable" };
    } else if (source.openLegacyShifts.length !== 1) {
      //222 requires exactly one open/unarchived legacy shift. Never choose one
      // arbitrarily or let a generated schedule create a live operational shift.
      eligibility = { state: "blocked" };
    } else {
      const { score } = scoreFreshArrivalCandidate({ tier: row.tier, skills: row.skills, avgBreakRatio: options.avgBreakRatio });
      eligibility = { state: "eligible_at", previousSessionMinutes: 0, score,
        // Conservative forecast policy floor; actual222 currently leaves
        // pool_entered_at NULL. Do not claim a populated timestamp/trigger.
        eligibleAtMs: row.startAtMs + SWING_POLICY.rest.poolCooldownMinutes * 60_000 };
    }
    return { ...row, skills: [...row.skills], eligibility };
  });
}

/**
 * Caller must verify fresh actor/club/session scope before AND after this read.
 * Uses the existing stable, service-only getter; does not change any flag.
 * The double policy read detects observed changes, not an atomic cross-query
 * snapshot. The result is a conditional scenario and must retain its age in UI.
 */
export async function loadScheduledArrivalEligibility(admin: Pick<SupabaseClient, "from" | "rpc">, clubId: string, nowMs: number, avgBreakRatio: number | null): Promise<ArrivalSource & {
  snapshotAtMs: number; conditional: true; executable: false;
}> {
  try {
    const readFlag = async (): Promise<boolean> => {
      const { data, error } = await admin.rpc("_dealer_scheduled_pool_enabled");
      if (error || typeof data !== "boolean") return unavailable();
      return data;
    };
    const before = await readFlag();
    const source = await loadScheduledArrivalSource(admin, clubId, nowMs);
    if (await readFlag() !== before) return unavailable();
    return { ...source, arrivals: qualifyScheduledArrivals(source, { nowMs, scheduledPoolEnabled: before, avgBreakRatio }),
      snapshotAtMs: nowMs, conditional: true, executable: false };
  } catch {
    return unavailable();
  }
}
