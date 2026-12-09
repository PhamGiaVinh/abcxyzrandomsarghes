import { solveRotationPlan } from "./rotationSolver.ts";
import { SWING_POLICY } from "./swingPolicy.ts";
import type { DealerTier, RotationPlan, RotationPlanCandidate, RotationPlanOptions, RotationPlanTable } from "./rotationTypes.ts";

/** Required server-derived canonical eligibility input, never client intent. */
export type ScheduledArrivalEligibility = { state: "eligible_at"; eligibleAtMs: number; previousSessionMinutes: number; score: number }
  | { state: "blocked" }
  | { state: "unavailable" };

export interface ScheduledDealerArrival {
  assignmentId: string;
  clubId: string;
  dealerId: string;
  fullName: string;
  tier: DealerTier;
  skills: string[];
  startAtMs: number;
  endAtMs: number;
  state: "published" | "confirmed" | "checked_in" | "closed";
  arrivalAtMs: number | null;
  late: boolean;
  eligibility: ScheduledArrivalEligibility;
}

export interface ScheduledRotationSnapshot {
  clubId: string;
  tables: RotationPlanTable[];
  currentCandidates: RotationPlanCandidate[];
  checkedInDealerIds: string[];
  arrivals: ScheduledDealerArrival[];
}

type ForecastParticipant = { kind: "attendance"; attendanceId: string } | {
  kind: "scheduled_arrival";
  dealerId: string;
  scheduleAssignmentId: string;
  expectedArrivalAtMs: number;
  requiresCheckIn: true;
};
type ExclusionReason = "closed" | "shift_ended" | "already_checked_in" | "waiting_for_pool"
  | "late_unverified" | "outside_horizon" | "multiple_schedule_windows" | "eligibility_blocked" | "eligibility_unavailable";
interface ForecastExclusion { scheduleAssignmentId: string; dealerId: string; reason: ExclusionReason }
interface ForecastRow {
  targetTableId: string;
  previewRound: number;
  outgoing: ForecastParticipant | null;
  incoming: ForecastParticipant | null;
  incomingName: string | null;
  plannedReliefAtMs: number | null;
  announceAtMs: number | null;
  delayed: boolean;
  tierMatched: boolean;
}
export interface ScheduledRotationForecast {
  kind: "conditional_scheduled_arrivals";
  executable: false;
  snapshotAtMs: number;
  /** Arrival-admission look-ahead; later forecast rounds may extend past it. */
  horizonAtMs: number;
  baselineRows: ForecastRow[];
  ifArrivalsOnTimeRows: ForecastRow[];
  retainedLockedTableIds: string[];
  excluded: ForecastExclusion[];
  partial: boolean;
}

const PREVIEW_PREFIX = "planned-arrival:";
const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const unavailable = (): never => { throw new Error("scheduled_forecast_snapshot_invalid"); };

/**
 * Read-only comparison of current supply with an IF-on-time arrival scenario.
 * The caller must provide an authorized, verified server snapshot. This function
 * cannot admit attendance, persist rotation rows, lock dealers or alter payroll.
 */
export function solveScheduledRotationForecast(snapshot: ScheduledRotationSnapshot, options: RotationPlanOptions): ScheduledRotationForecast {
  if (!nonempty(snapshot.clubId) || !Number.isFinite(options.nowMs)
    || !Number.isFinite(options.restMs) || options.restMs < SWING_POLICY.rest.executeMinRestFloorMinutes * 60_000
    || !Number.isFinite(options.announceLeadMs) || options.announceLeadMs < 3 * 60_000
    || !Array.isArray(snapshot.arrivals) || !Array.isArray(snapshot.checkedInDealerIds)
    || snapshot.checkedInDealerIds.some(id => !nonempty(id))) unavailable();
  const horizonAtMs = options.nowMs + SWING_POLICY.rest.predictiveHorizonMinutes * 60_000;
  const present = new Set(snapshot.checkedInDealerIds);
  for (const candidate of snapshot.currentCandidates) present.add(candidate.dealerId);
  for (const table of snapshot.tables) if (table.outDealer) present.add(table.outDealer.dealerId);
  // Preview-local keys are never allowed to alias actual attendance or locks.
  const actualIds = [...snapshot.currentCandidates.map(c => c.attendanceId),
    ...snapshot.tables.flatMap(t => [t.outAttendanceId, t.lockedInAttendanceId].filter(nonempty))];
  if (actualIds.some(id => id.startsWith(PREVIEW_PREFIX))) unavailable();

  const excluded: ForecastExclusion[] = [], byDealer = new Map<string, ScheduledDealerArrival[]>(), seen = new Set<string>();
  const exclude = (row: ScheduledDealerArrival, reason: ExclusionReason) => excluded.push({ scheduleAssignmentId: row.assignmentId, dealerId: row.dealerId, reason });
  for (const row of snapshot.arrivals) {
    if (!row || row.clubId !== snapshot.clubId || !nonempty(row.assignmentId) || seen.has(row.assignmentId)
      || !nonempty(row.dealerId) || !nonempty(row.fullName) || !["A", "B", "C"].includes(row.tier)
      || !Array.isArray(row.skills) || row.skills.some(skill => !nonempty(skill))
      || !Number.isFinite(row.startAtMs) || !Number.isFinite(row.endAtMs) || row.endAtMs <= row.startAtMs
      || (row.arrivalAtMs !== null && !Number.isFinite(row.arrivalAtMs)) || typeof row.late !== "boolean"
      || !["published", "confirmed", "checked_in", "closed"].includes(row.state)
      || !row.eligibility || !["eligible_at", "blocked", "unavailable"].includes(row.eligibility.state)
      || (row.eligibility.state === "eligible_at" && (!Number.isFinite(row.eligibility.eligibleAtMs)
        || !Number.isSafeInteger(row.eligibility.previousSessionMinutes) || row.eligibility.previousSessionMinutes < 0
        || !Number.isFinite(row.eligibility.score)))) unavailable();
    seen.add(row.assignmentId);
    if (row.state === "closed") { exclude(row, "closed"); continue; }
    if (present.has(row.dealerId)) { exclude(row, "already_checked_in"); continue; }
    if (row.endAtMs <= options.nowMs) { exclude(row, "shift_ended"); continue; }
    if (row.arrivalAtMs !== null || row.state === "checked_in") { exclude(row, "waiting_for_pool"); continue; }
    if (row.late || row.startAtMs <= options.nowMs) { exclude(row, "late_unverified"); continue; }
    if (row.startAtMs > horizonAtMs) { exclude(row, "outside_horizon"); continue; }
    const group = byDealer.get(row.dealerId) ?? [];
    group.push(row); byDealer.set(row.dealerId, group);
  }

  const previewParticipants = new Map<string, ForecastParticipant>(), projected: RotationPlanCandidate[] = [];
  for (const group of byDealer.values()) {
    // Multiple windows require resolution; never duplicate or silently pick one
    // window and turn its end into unbounded future availability.
    if (group.length !== 1) { for (const row of group) exclude(row, "multiple_schedule_windows"); continue; }
    const row = group[0], id = PREVIEW_PREFIX + row.assignmentId;
    const eligibility = row.eligibility;
    if (eligibility.state === "blocked") { exclude(row, "eligibility_blocked"); continue; }
    if (eligibility.state === "unavailable") { exclude(row, "eligibility_unavailable"); continue; }
    previewParticipants.set(id, { kind: "scheduled_arrival", dealerId: row.dealerId,
      scheduleAssignmentId: row.assignmentId, expectedArrivalAtMs: row.startAtMs, requiresCheckIn: true });
    projected.push({ attendanceId: id, dealerId: row.dealerId, fullName: row.fullName, tier: row.tier, skills: [...row.skills],
      prevSessionMinutes: eligibility.previousSessionMinutes,
      eligibleAtMs: Math.max(eligibility.eligibleAtMs, row.startAtMs + SWING_POLICY.rest.poolCooldownMinutes * 60_000),
      availableUntilMs: row.endAtMs, score: eligibility.score });
  }
  projected.sort((a, b) => a.eligibleAtMs - b.eligibleAtMs || a.attendanceId.localeCompare(b.attendanceId));
  const baseline = solveRotationPlan(snapshot.tables, snapshot.currentCandidates, options);
  const conditional = solveRotationPlan(snapshot.tables, [...snapshot.currentCandidates, ...projected], options);
  const participant = (id: string | null): ForecastParticipant | null => id === null ? null
    : previewParticipants.get(id) ?? { kind: "attendance", attendanceId: id };
  const rows = (plan: RotationPlan): ForecastRow[] => plan.rows.map(row => ({
    targetTableId: row.tableId, previewRound: row.slotIndex, outgoing: participant(row.outAttendanceId),
    incoming: participant(row.inAttendanceId), incomingName: row.inDealerName,
    plannedReliefAtMs: row.inAttendanceId === null ? null : row.plannedReliefAtMs,
    announceAtMs: row.inAttendanceId === null ? null : row.announceAtMs,
    delayed: row.isShortage, tierMatched: row.tierMatched,
  }));
  excluded.sort((a, b) => a.scheduleAssignmentId.localeCompare(b.scheduleAssignmentId));
  return { kind: "conditional_scheduled_arrivals", executable: false, snapshotAtMs: options.nowMs, horizonAtMs,
    baselineRows: rows(baseline), ifArrivalsOnTimeRows: rows(conditional), retainedLockedTableIds: [...baseline.lockedTableIds],
    excluded, partial: excluded.some(row => row.reason === "multiple_schedule_windows" || row.reason === "eligibility_unavailable") };
}
