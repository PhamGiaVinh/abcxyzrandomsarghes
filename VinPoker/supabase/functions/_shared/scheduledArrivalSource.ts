import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { ScheduledDealerArrival } from "./scheduledRotationForecast.ts";
import { SWING_POLICY } from "./swingPolicy.ts";

const assignments = "dealer_shift_assignments!dealer_shift_assignments_run_id_fkey";
const attendance = "dealer_attendance!dealer_attendance_dealer_id_fkey";
const events = "dealer_shift_events!dealer_shift_events_assignment_id_fkey";
const poolAssignments = "dealer_assignments!dealer_assignments_dealer_id_fkey";
const legacyShifts = "dealer_shifts!dealer_shifts_club_id_fkey";
const SELECT = `id,club_id,work_date,status,published_at,
  club:clubs!dealer_schedule_runs_club_id_fkey(id,
    open_shifts:${legacyShifts}(id,club_id,start_time,end_time,closed_at,archived_at),open_shift_count:${legacyShifts}(count)),
  assignment_count:${assignments}(count),assignments:${assignments}(
    id,club_id,run_id,dealer_id,work_date,scheduled_start_at,scheduled_end_at,status,checked_in_at,
    dealer:dealers!dealer_shift_assignments_dealer_id_fkey(
      id,club_id,full_name,tier,skills,status,deleted_at,
      attendance:${attendance}(id,dealer_id,status,check_in_time,check_out_time),attendance_count:${attendance}(count),
      pool_blocking_assignments:${poolAssignments}(id,dealer_id,status,released_at),pool_blocking_assignment_count:${poolAssignments}(count)),
    late_events:${events}(id,club_id,assignment_id,dealer_id,event_type),late_event_count:${events}(count))`;
const states = ["published", "confirmed", "checked_in", "closed"];
const unavailable = (): never => { throw new Error("scheduled_arrival_source_unavailable"); };
const text = (x: unknown): x is string => typeof x === "string" && !!x.trim();
function record(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : unavailable();
}
function timestamp(x: unknown): number {
  if (!text(x)) return unavailable();
  const n = Date.parse(x);
  return Number.isFinite(n) ? n : unavailable();
}
function clockTime(x: unknown): x is string {
  if (!text(x) || !/^\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(x)) return false;
  const [h, m, s] = x.split(":").map(Number);
  return h <= 24 && m < 60 && s < 60 && (h < 24 || (m === 0 && s === 0));
}
function completeRows(data: unknown, count: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data) || !Number.isSafeInteger(count) || count !== data.length) return unavailable();
  return data.map(record);
}
function embeddedRows(data: unknown, summary: unknown): Record<string, unknown>[] {
  if (!Array.isArray(summary) || summary.length !== 1) return unavailable();
  return completeRows(data, record(summary[0]).count);
}

/**
 * Server-only source observations, not check-in authorization or eligibility.
 * The caller must authenticate and authorize the actor/club before this service
 * client read and revalidate scope before returning any forecast to a client.
 *
 * One PostgREST SELECT embeds the related rows in one DB statement. Exact counts
 * at EVERY to-many boundary reject server row-limit truncation. All published
 * runs are retained until latest-per-operating-date selection: filtering parents
 * to those with arrivals could resurrect a superseded plan when the latest is
 * empty. No guessed work-date window excludes an overnight shift. If history
 * exceeds the server limit, report unavailable rather than a misleading plan.
 */
export async function loadScheduledArrivalSource(admin: Pick<SupabaseClient, "from">, clubId: string, nowMs: number): Promise<{
  arrivals: ScheduledDealerArrival[];
  checkedInScheduledDealerIds: string[];
  /**222 admission blockers plus14 attendance overlap at the planned arrival. Not complete eligibility. */
  poolEntryBlockerDealerIds: string[];
  /** null when there is no published-run parent to observe the club; [] means observed zero. */
  openLegacyShifts: { id: string; startTime: string; endTime: string }[] | null;
}> {
  if (!text(clubId) || !Number.isFinite(nowMs)) return unavailable();
  const horizon = nowMs + SWING_POLICY.rest.predictiveHorizonMinutes * 60_000;
  try {
    let query = admin.from("dealer_schedule_runs").select(SELECT, { count: "exact" })
      .eq("club_id", clubId).eq("status", "published");
    for (const alias of ["club.open_shifts", "club.open_shift_count"]) {
      query = query.eq(`${alias}.club_id`, clubId).is(`${alias}.closed_at`, null).is(`${alias}.archived_at`, null);
    }
    for (const alias of ["assignments", "assignment_count"]) {
      query = query.eq(`${alias}.club_id`, clubId).in(`${alias}.status`, states)
        .gt(`${alias}.scheduled_end_at`, new Date(nowMs).toISOString())
        .lte(`${alias}.scheduled_start_at`, new Date(horizon).toISOString());
    }
    for (const alias of ["assignments.dealer.attendance", "assignments.dealer.attendance_count"]) {
      query = query.in(`${alias}.status`, ["checked_in", "checked_out"])
        // Keep ANY checked_in status for222. Closed histories only need reading
        // if they can still overlap a future [arrival,infinity) interval.
        .or(`status.eq.checked_in,check_out_time.is.null,check_out_time.gt.${new Date(nowMs).toISOString()}`, { referencedTable: alias });
    }
    // _enter_dealer_pool blocks these by dealer_id, without a club or orphan
    // exception. Keep stricter admission facts distinct from rotation supply.
    for (const alias of ["assignments.dealer.pool_blocking_assignments", "assignments.dealer.pool_blocking_assignment_count"]) {
      query = query.in(`${alias}.status`, ["assigned", "pre_assigned", "in_transition"]).is(`${alias}.released_at`, null);
    }
    for (const alias of ["assignments.late_events", "assignments.late_event_count"]) {
      query = query.eq(`${alias}.club_id`, clubId).eq(`${alias}.event_type`, "late");
    }
    const { data, error, count } = await query;
    if (error) return unavailable();
    const runs = completeRows(data, count), seenRuns = new Set<string>();
    let openLegacyShifts: { id: string; startTime: string; endTime: string }[] | null = null;
    if (runs.length > 0) {
      // All published parents have the same verified club FK. Read this shared
      // relation once, within the same statement as the arrival/blocker facts.
      const club = record(runs[0].club);
      if (club.id !== clubId) return unavailable();
      const seen = new Set<string>();
      openLegacyShifts = embeddedRows(club.open_shifts, club.open_shift_count).map(shift => {
        if (!text(shift.id) || seen.has(shift.id) || shift.club_id !== clubId || shift.closed_at !== null
          || shift.archived_at !== null || !clockTime(shift.start_time) || !clockTime(shift.end_time)) return unavailable();
        seen.add(shift.id);
        return { id: shift.id, startTime: shift.start_time, endTime: shift.end_time };
      }).sort((a, b) => a.id.localeCompare(b.id));
    }
    const byDate = new Map<string, { row: Record<string, unknown>; publishedMs: number; ambiguous: boolean }>();
    // Publication ambiguity is a source failure even if a query happens to sort
    // one run first. Null publication is not a zero/oldest timestamp.
    for (const row of runs) {
      if (!text(row.id) || seenRuns.has(row.id) || row.club_id !== clubId || row.status !== "published"
        || !text(row.work_date) || !/^\d{4}-\d{2}-\d{2}$/.test(row.work_date)) return unavailable();
      seenRuns.add(row.id);
      const publishedMs = timestamp(row.published_at);
      const previous = byDate.get(row.work_date);
      if (!previous || publishedMs > previous.publishedMs) byDate.set(row.work_date, { row, publishedMs, ambiguous: false });
      else if (publishedMs === previous.publishedMs) previous.ambiguous = true;
    }
    const arrivals: ScheduledDealerArrival[] = [], checkedIn = new Set<string>(), poolEntryBlockers = new Set<string>(), seenAssignments = new Set<string>();
    for (const { row: run, ambiguous } of byDate.values()) {
      if (ambiguous) return unavailable();
      for (const row of embeddedRows(run.assignments, run.assignment_count)) {
        if (!text(row.id) || seenAssignments.has(row.id) || row.club_id !== clubId || row.run_id !== run.id
          || row.work_date !== run.work_date || !text(row.dealer_id) || !states.includes(String(row.status))) return unavailable();
        seenAssignments.add(row.id);
        const startAtMs = timestamp(row.scheduled_start_at), endAtMs = timestamp(row.scheduled_end_at);
        if (endAtMs <= startAtMs || endAtMs <= nowMs || startAtMs > horizon) return unavailable();
        const arrivalAtMs = row.checked_in_at === null ? null : timestamp(row.checked_in_at);
        const dealer = record(row.dealer);
        if (dealer.id !== row.dealer_id || dealer.club_id !== clubId || !text(dealer.full_name)
          || !["A", "B", "C"].includes(String(dealer.tier)) || !Array.isArray(dealer.skills)
          || dealer.skills.some(skill => !text(skill)) || !text(dealer.status)
          || (dealer.deleted_at !== null && !text(dealer.deleted_at))) return unavailable();
        const seenAttendance = new Set<string>();
        for (const att of embeddedRows(dealer.attendance, dealer.attendance_count)) {
          if (!text(att.id) || seenAttendance.has(att.id) || att.dealer_id !== dealer.id
            || !["checked_in", "checked_out"].includes(String(att.status))) return unavailable();
          const enteredAt = att.check_in_time === null ? null : timestamp(att.check_in_time);
          const exitedAt = att.check_out_time === null ? null : timestamp(att.check_out_time);
          if (enteredAt !== null && exitedAt !== null && exitedAt < enteredAt) return unavailable();
          seenAttendance.add(att.id);
          // Match14's tstzrange(...,...,'[)'): an empty finite interval never
          // overlaps, and an end exactly at the new start does not overlap.
          const nonempty = enteredAt === null || exitedAt === null || exitedAt > enteredAt;
          if (att.status === "checked_in" || (nonempty && (exitedAt === null || exitedAt > startAtMs))) {
            poolEntryBlockers.add(row.dealer_id);
          }
          if (att.status === "checked_in" && att.check_out_time === null) checkedIn.add(row.dealer_id);
        }
        const seenBlockingAssignments = new Set<string>();
        for (const assignment of embeddedRows(dealer.pool_blocking_assignments, dealer.pool_blocking_assignment_count)) {
          if (!text(assignment.id) || seenBlockingAssignments.has(assignment.id) || assignment.dealer_id !== dealer.id
            || !["assigned", "pre_assigned", "in_transition"].includes(String(assignment.status))
            || assignment.released_at !== null) return unavailable();
          seenBlockingAssignments.add(assignment.id); poolEntryBlockers.add(row.dealer_id);
        }
        const lateEvents = embeddedRows(row.late_events, row.late_event_count), seenEvents = new Set<string>();
        for (const event of lateEvents) {
          if (!text(event.id) || seenEvents.has(event.id) || event.club_id !== clubId || event.assignment_id !== row.id
            || (event.dealer_id !== null && event.dealer_id !== row.dealer_id) || event.event_type !== "late") return unavailable();
          seenEvents.add(event.id);
        }
        arrivals.push({ assignmentId: row.id, clubId, dealerId: row.dealer_id, fullName: dealer.full_name,
          tier: dealer.tier as ScheduledDealerArrival["tier"], skills: dealer.skills as string[], startAtMs, endAtMs,
          state: row.status as ScheduledDealerArrival["state"], arrivalAtMs, late: lateEvents.length > 0,
          // Profile state can block a projection, but a schedule can NEVER prove
          // canonical rest, shift, pool or per-table qualification by itself.
          eligibility: { state: dealer.status === "active" && dealer.deleted_at === null ? "unavailable" : "blocked" } });
      }
    }
    arrivals.sort((a, b) => a.startAtMs - b.startAtMs || a.assignmentId.localeCompare(b.assignmentId));
    return { arrivals, checkedInScheduledDealerIds: [...checkedIn].sort(), poolEntryBlockerDealerIds: [...poolEntryBlockers].sort(), openLegacyShifts };
  } catch {
    return unavailable();
  }
}
