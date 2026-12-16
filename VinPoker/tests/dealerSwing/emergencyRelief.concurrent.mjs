// Isolated PG17 only. Supply two locked, unreserved assignments at distinct open tables
// in one club, and one available attendance in that club. run opens a new SQL session.
import assert from "node:assert/strict";

export async function raceEmergencyRelief(run, first, second, incoming) {
  assert.notEqual(first, second);
  for (const id of [first, second, incoming]) assert.match(id, /^[a-f0-9-]{36}$/);
  const attempt = id => run(`
    BEGIN;
    SET LOCAL lock_timeout='3s';
    SET LOCAL request.jwt.claims='{"role":"service_role"}';
    SET LOCAL ROLE service_role;
    SELECT public.worker_reserve_emergency_relief_v1(
      club_id,table_id,table_session_id,id,version,last_swing_attempted_at,'${incoming}'
    )->>'outcome' FROM public.dealer_assignments WHERE id='${id}';
    SELECT pg_sleep(0.5);
    COMMIT;`);
  const results = await Promise.all([attempt(first), attempt(second)]);
  assert.deepEqual(results.map(s => s.trim()).sort(), ["candidate_changed", "reserved"]);
  const summary = await run(`
    SELECT count(*) FILTER (WHERE a.pre_assigned_attendance_id=d.id
      AND a.is_emergency_pre_assign AND a.pre_assigned_at=d.pre_assigned_at
      AND a.table_id=d.pre_assigned_table_id AND d.current_state='pre_assigned'
      AND a.swing_due_at>a.pre_assigned_at),
      count(*) FILTER (WHERE a.pre_assigned_attendance_id IS NULL),
      count(DISTINCT a.table_id), count(DISTINCT a.club_id)
    FROM public.dealer_assignments a CROSS JOIN public.dealer_attendance d
    WHERE a.id IN ('${first}','${second}') AND d.id='${incoming}';`);
  assert.equal(summary.trim(), "1|1|2|1");
}
