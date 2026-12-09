import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getDealerOperationalTables, type DealerOperationalTable } from "./dealerOperationalTables.ts";
import { tierForBuyIn, type DealerTier, type RotationPlanTable } from "./rotationTypes.ts";

export interface RotationDemandOptions {
  /** Verified duration from the periodic executor policy, not ready/empty fill. */
  swingDurationMinutes: number;
  tierAMinBuyin: number;
  tierBMinBuyin: number;
}
const attendance = "id,dealer_id,status,check_out_time,dealer:dealers!dealer_attendance_dealer_id_fkey(id,club_id,full_name,tier,skills,status,deleted_at)";
// Explicit, generated-schema FK identities avoid ambiguity with the composite
// session/table fences in the reviewed Floor v3 chain. Missing chain is an error.
const assignments = "dealer_assignments!dealer_assignments_table_session_id_v3_fkey";
const mappings = "tournament_tables!tournament_tables_table_session_id_v3_fkey";
const SELECT = `id,club_id,game_table_id,session_type,tournament_id,closed_at,
  table:game_tables!table_sessions_game_table_id_fkey(id,club_id,table_name,tour_tier,game_type),
  assignment_count:${assignments}(count),assignments:${assignments}(
    id,club_id,table_id,table_session_id,attendance_id,dealer_id,status,released_at,swing_processed_at,
    assigned_at,swing_due_at,pre_assigned_attendance_id,planned_relief_at,
    outgoing:dealer_attendance!dealer_assignments_attendance_id_fkey(${attendance}),incoming:dealer_attendance!dealer_assignments_pre_assigned_attendance_id_fkey(${attendance})),
  mapping_count:${mappings}(count),mappings:${mappings}(id,table_id,game_table_id,table_session_id,status,tournament_id,
    tournament:tournaments!tournament_tables_tournament_id_fkey(id,club_id,name,buy_in))`;
type Row = Record<string, unknown>;
const unavailable = (): never => { throw new Error("rotation_demand_snapshot_unavailable"); };
const text = (x: unknown): x is string => typeof x === "string" && !!x.trim();
function record(x: unknown): Row { return x && typeof x === "object" && !Array.isArray(x) ? x as Row : unavailable(); }
function rows(data: unknown, count: unknown): Row[] {
  if (!Array.isArray(data) || !Number.isSafeInteger(count) || count !== data.length) return unavailable();
  return data.map(record);
}
function embedded(data: unknown, count: unknown): Row[] {
  if (!Array.isArray(count) || count.length !== 1) return unavailable();
  return rows(data, record(count[0]).count);
}
function time(x: unknown): number { if (!text(x) || !Number.isFinite(Date.parse(x))) return unavailable(); return Date.parse(x); }
function participant(value: unknown, id: string, clubId: string) {
  const a = record(value), d = record(a.dealer);
  if (a.id !== id || !text(a.dealer_id) || a.status !== "checked_in" || a.check_out_time !== null
    || d.id !== a.dealer_id || d.club_id !== clubId || !text(d.full_name) || d.status !== "active" || d.deleted_at !== null
    || !["A", "B", "C"].includes(String(d.tier)) || !Array.isArray(d.skills) || d.skills.some(s => !text(s))) return unavailable();
  return { attendanceId: id, dealerId: a.dealer_id, fullName: d.full_name, tier: d.tier as DealerTier, skills: d.skills as string[] };
}
// All snapshot arrays are sets; normalize ordering before detecting an observed
// concurrent change. No history, assignment or schedule row is rewritten.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).sort().join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  return JSON.stringify(value);
}

/**
 * Read-only demand, NOT a complete forecast or authority to swap anyone.
 * Caller must resolve feature/reserved pool gates and current supply before
 * solving, and verify fresh actor/club/session scope before/after the read.
 * Vacancies retain their real session identity; they never get fake out IDs.
 * Cross-query rechecks detect observed drift, not an atomic DB-wide snapshot.
 */
export async function loadRotationDemandSource(admin: Pick<SupabaseClient, "from" | "rpc">, clubId: string, options: RotationDemandOptions): Promise<{
  demands: Omit<RotationPlanTable, "poolDealerIds">[];
  unassignedTables: DealerOperationalTable[];
  attendanceNames: Record<string, string>;
}> {
  if (!text(clubId) || !Number.isFinite(options.swingDurationMinutes) || options.swingDurationMinutes <= 0
    || !Number.isFinite(options.tierAMinBuyin) || !Number.isFinite(options.tierBMinBuyin)
    || options.tierBMinBuyin < 0 || options.tierAMinBuyin < options.tierBMinBuyin) return unavailable();
  try {
    const inventoryRead = () => getDealerOperationalTables({ rpc: async (name, args) => {
      const result = await admin.rpc(name, args, { count: "exact" });
      rows(result.data, result.count); // TABLE RPCs are subject to REST max-rows too.
      return result;
    } }, clubId);
    const inventory = await inventoryRead(), sessionIds = inventory.map(t => t.table_session_id);
    if (new Set(sessionIds).size !== sessionIds.length) return unavailable();
    const sessionsRead = async () => {
      if (!sessionIds.length) return [];
      let query = admin.from("table_sessions").select(SELECT, { count: "exact" }).eq("club_id", clubId).in("id", sessionIds).is("closed_at", null);
      for (const alias of ["assignments", "assignment_count"]) query = query.in(`${alias}.status`, ["assigned", "pre_assigned", "in_transition", "on_break"]).is(`${alias}.released_at`, null);
      for (const alias of ["mappings", "mapping_count"]) query = query.eq(`${alias}.status`, "active");
      const { data, error, count } = await query;
      if (error) return unavailable();
      const result = rows(data, count);
      if (result.length !== sessionIds.length || new Set(result.map(r => r.id)).size !== result.length) return unavailable();
      return result;
    };
    const bookRead = async () => {
      if (!inventory.length) return [];
      const { data, error, count } = await admin.from("dealer_rotation_schedule")
        .select("id,club_id,table_id,assignment_id,slot_index,status,out_attendance_id,in_attendance_id,planned_relief_at", { count: "exact" })
        .eq("club_id", clubId).in("table_id", inventory.map(t => t.id)).in("status", ["announced", "executing"]);
      if (error) return unavailable();
      return rows(data, count);
    };
    const [sessions, book] = await Promise.all([sessionsRead(), bookRead()]);
    const demands: Omit<RotationPlanTable, "poolDealerIds">[] = [], unassignedTables: DealerOperationalTable[] = [], attendanceNames: Record<string, string> = {};
    const occupied = new Set<string>(), dealers = new Set<string>(), locked = new Set<string>(), lockedDealers = new Set<string>();
    for (const t of inventory) {
      const s = sessions.find(r => r.id === t.table_session_id);
      if (!s || s.club_id !== clubId || s.game_table_id !== t.id || s.closed_at !== null || s.session_type !== t.table_type
        || s.tournament_id !== t.tournament_id) return unavailable();
      const table = record(s.table);
      if (table.id !== t.id || table.club_id !== clubId || !text(table.table_name)
        || (table.game_type !== null && !text(table.game_type))) return unavailable();
      const links = embedded(s.mappings, s.mapping_count);
      let tournamentName: string | null = null, buyIn: number | null = null;
      if (s.session_type === "tournament") {
        if (links.length !== 1) return unavailable();
        const link = links[0], tour = record(link.tournament);
        if (link.table_session_id !== s.id || link.game_table_id !== t.id || (link.table_id !== null && link.table_id !== t.id)
          || link.status !== "active" || link.tournament_id !== s.tournament_id || tour.id !== s.tournament_id || tour.club_id !== clubId
          || (tour.name !== null && !text(tour.name)) || (tour.buy_in !== null && (typeof tour.buy_in !== "number" || !Number.isFinite(tour.buy_in)))) return unavailable();
        tournamentName = tour.name as string | null; buyIn = tour.buy_in as number | null;
      } else if (s.tournament_id !== null || links.length) return unavailable();
      const active = embedded(s.assignments, s.assignment_count);
      if (!active.length) { unassignedTables.push(t); continue; }
      if (active.length !== 1) return unavailable();
      const a = active[0];
      if (!text(a.id) || a.club_id !== clubId || a.table_id !== t.id || a.table_session_id !== s.id
        || !text(a.attendance_id) || !text(a.dealer_id) || a.status !== "assigned" || a.released_at !== null || a.swing_processed_at !== null) return unavailable();
      const out = participant(a.outgoing, a.attendance_id, clubId);
      if (out.dealerId !== a.dealer_id || occupied.has(out.attendanceId) || dealers.has(out.dealerId)) return unavailable();
      occupied.add(out.attendanceId); dealers.add(out.dealerId); attendanceNames[out.attendanceId] = out.fullName;
      const assignedAtMs = time(a.assigned_at), swingDueAtMs = time(a.swing_due_at);
      if (swingDueAtMs < assignedAtMs) return unavailable();
      let lockId: string | null = null, lockTime: number | null = null;
      if (a.pre_assigned_attendance_id !== null) {
        if (!text(a.pre_assigned_attendance_id) || locked.has(a.pre_assigned_attendance_id)) return unavailable();
        const incoming = participant(a.incoming, a.pre_assigned_attendance_id, clubId);
        if (lockedDealers.has(incoming.dealerId)) return unavailable();
        lockId = incoming.attendanceId; lockTime = time(a.planned_relief_at);
        locked.add(lockId); lockedDealers.add(incoming.dealerId); attendanceNames[lockId] = incoming.fullName;
      } else if (a.incoming !== null) return unavailable();
      const fallback = ({ HIGH: "A", MEDIUM: "B", LOW: "C" } as Record<string, DealerTier>)[String(table.tour_tier ?? "").toUpperCase()] ?? null;
      demands.push({ tableId: t.id, tableName: table.table_name, assignmentId: a.id, outAttendanceId: out.attendanceId, outDealerName: out.fullName,
        outDealer: { dealerId: out.dealerId, tier: out.tier, skills: [...out.skills] }, assignedAtMs, swingDueAtMs,
        swingDurationMs: options.swingDurationMinutes * 60_000, requiredTier: tierForBuyIn(buyIn, options.tierAMinBuyin, options.tierBMinBuyin) ?? fallback,
        tournamentId: t.tournament_id, tournamentName, gameTypes: table.game_type === null ? [] : [table.game_type as string],
        lockedInAttendanceId: lockId, lockedPlannedReliefAtMs: lockTime });
    }
    for (const id of locked) if (occupied.has(id)) return unavailable();
    for (const id of lockedDealers) if (dealers.has(id)) return unavailable();
    const booked = new Set<string>();
    for (const b of book) {
      const d = demands.find(r => r.tableId === b.table_id);
      if (!text(b.id) || booked.has(String(b.table_id)) || b.club_id !== clubId || b.status !== "announced" || b.slot_index !== 0
        || !d || b.assignment_id !== d.assignmentId || b.out_attendance_id !== d.outAttendanceId
        || !d.lockedInAttendanceId || b.in_attendance_id !== d.lockedInAttendanceId || time(b.planned_relief_at) !== d.lockedPlannedReliefAtMs) return unavailable();
      booked.add(d.tableId);
    }
    const [finalSessions, finalBook, finalInventory] = await Promise.all([sessionsRead(), bookRead(), inventoryRead()]);
    if (canonical(sessions) !== canonical(finalSessions) || canonical(book) !== canonical(finalBook)
      || canonical(inventory) !== canonical(finalInventory)) return unavailable();
    return { demands, unassignedTables, attendanceNames };
  } catch {
    return unavailable();
  }
}
