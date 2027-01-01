import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isEmergencyTimeReady, isExactOperationalAssignment } from "./pass3SessionFence.ts";
import type { DealerOperationalTable } from "../_shared/dealerOperationalTables.ts";

const tables = [{ id: "table-4", table_session_id: "session-a" }] as DealerOperationalTable[];
Deno.test("Pass3 accepts exact canonical session regardless of stale physical status", () => {
  assertEquals(isExactOperationalAssignment(tables, { table_id: "table-4", table_session_id: "session-a" }), true);
});
Deno.test("Pass3 rejects reused physical table, NULL session and missing inventory", () => {
  for (const assignment of [
    { table_id: "table-4", table_session_id: "session-old" },
    { table_id: "table-4", table_session_id: null },
    { table_id: "another-table", table_session_id: "session-a" },
  ]) assertEquals(isExactOperationalAssignment(tables, assignment), false);
  assertEquals(isExactOperationalAssignment([], { table_id: "table-4", table_session_id: "session-a" }), false);
});
Deno.test("Pass3 never auto-releases on a reusable physical marker", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(!source.includes('release_reason: "table_inactive_auto_release"'));
  assert(!source.includes('assignment.game_tables.status !== "active"'));
  assert(source.includes("getDealerOperationalTables(admin, cid)"));
  assert(source.includes("isExactOperationalAssignment(pass3OperationalTables, assignment)"));
});

Deno.test("Pass3 both emergency paths retain the committed reservation version for lock release", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertEquals(source.split("await reserveEmergency(nextDealer.id)").length - 1, 2);
  const start = source.indexOf("const reserveEmergency =");
  const body = source.slice(start, source.indexOf("await reserveEmergency(nextDealer.id)", start));
  assert(body.includes('admin.rpc("worker_reserve_emergency_relief_v1"'));
  assert(body.includes("p_session_id: assignment.table_session_id"));
  assert(body.includes("p_attempt: assignment.last_swing_attempted_at"));
  assert(body.includes("reservation.version !== expectedVersion + 1"));
  assert(body.includes("__lockedVersion = reservation.version"));
  assert(!source.includes("pre_assigned_attendance_id: nextDealer.id"));
  assert(!source.includes("fbSwingResult"));
});

Deno.test("Pass3 emergency relief waits for its announced time even after rest is complete", () => {
  const now = Date.parse("2026-12-30T02:00:00Z");
  const emergency = { is_emergency_pre_assign: true, swing_due_at: "2026-12-30T09:00:37+07:00" };
  assertEquals(isEmergencyTimeReady(emergency, now), false);
  assertEquals(isEmergencyTimeReady(emergency, now + 36999), false);
  assertEquals(isEmergencyTimeReady(emergency, now + 37000), true);
  assertEquals(isEmergencyTimeReady({ ...emergency, swing_due_at: null }, now), false);
  assertEquals(isEmergencyTimeReady({ ...emergency, is_emergency_pre_assign: false }, now), true);
});
