// Full handler with simulated PostgREST responses. No network or hosted writes.
import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import * as supabase from "@supabase/supabase-js";

const code = buildSync({
  entryPoints: ["supabase/functions/process-swing/index.ts"],
  platform: "node", format: "cjs", bundle: true, write: false,
  external: ["https://esm.sh/@supabase/supabase-js@2"],
}).outputFiles[0].text;

async function dispatch(t, readable, snapshot = {}, raceLost = false, fallbackSwung = false, noShow = false, rpcError = null) {
  const id = () => crypto.randomUUID();
  const club = id(), table = id(), session = id(), outgoing = id(), incoming = id();
  const assignment = id(), token = id(), tour = id(), key = id();
  const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  const settings = { club_id: club, auto_swing_enabled: true, table_type: "tournament" };
  const row = {
    id: assignment, table_id: table, table_session_id: session, club_id: club, status: "assigned",
    attendance_id: outgoing, pre_assigned_attendance_id: incoming, pre_assigned_at: ago(1),
    swing_due_at: ago(0.1), assigned_at: ago(31), updated_at: ago(1), version: 1,
    swing_in_progress: false, dealer_attendance: { dealers: { full_name: "Outgoing" } },
    game_tables: { table_name: "Table", table_type: "tournament" },
  };
  const requests = [], logs = [];
  const log = (...args) => logs.push(args.join(" "));
  const origin = "http://127.0.0.1:5999";
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, origin);
    const path = url.pathname.split("/").pop();
    const q = Object.fromEntries(url.searchParams);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ path, body, q });
    let data = [], status = 200;
    if (["swing_config", "club_settings"].includes(path)) data = [settings];
    if (path === "swing_config") data = [{ ...settings, break_duration_minutes: 24 }];
    if (path === "clubs") data = [{ id: club, name: "TEST" }];
    if (path === "try_acquire_club_lock_fenced") data = { acquired: true, lock_token: token };
    if (["extend_club_lock_lease", "release_club_lock_if_owner"].includes(path)) data = true;
    if (path === "get_dealer_operational_tables_v1") data = [{
      id: table, table_session_id: session, table_name: "Table", table_type: "tournament", tournament_id: tour,
    }];
    if (path === "game_tables") data = [{ id: table, table_name: "Table", game_type: "NLH", tour_tier: null }];
    if (path === "dealers") data = [{ id: outgoing }, { id: incoming }];
    if (path === "dealer_assignments") {
      if (q.select === "id,club_id,table_id,table_session_id") data = [row];
      if (q.select === "table_id,table_session_id") data = [row];
      if (q.pre_assigned_attendance_id === "not.is.null" && q.swing_in_progress === "eq.false") data = [row];
      if (init.method === "PATCH") {
        if (body.swing_in_progress) row.last_swing_attempted_at = body.last_swing_attempted_at;
        data = body.swing_in_progress ? row : { id: assignment };
      }
      if (init.method === "GET" && q.id === "eq." + assignment && q.select.includes("swing_processed_at")) {
        data = { ...row, status: "on_break", version: 2, swing_processed_at: ago(0),
          swing_in_progress: true, ...snapshot };
      }
    }
    if (fallbackSwung && path === "dealer_assignments" && q.select === "id,version,overtime_started_at,status,swing_processed_at") {
      data = { ...row, status: "assigned", swing_processed_at: null, version: 2 };
    }
    if (path === "dealer_attendance" && q.id === "eq." + incoming) {
      data = [{ current_state: "pre_assigned", status: "checked_in", last_released_at: ago(45) }];
    }
    if (path === "dealer_attendance" && q.id === "eq." + incoming && q.select === "current_state,status,dealers(full_name)") {
      data = noShow ? { current_state: "checked_out", status: "checked_out" } : data[0];
    }
    if (path === "dealer_attendance" && q.id === "eq." + outgoing && q.select.includes("priority_break_flag")) {
      status = readable ? 200 : 406;
      data = readable ? { dealer_id: outgoing, priority_break_flag: false } : { code: "PGRST116" };
    }
    if (path === "dealer_shift_metrics" && q.attendance_id === "eq." + outgoing) {
      data = [{ minutes_since_rest: 135, total_break_minutes: 0, total_worked_minutes: 135 }];
    }
    if (path === "worker_execute_pre_assigned_swing") data = { status: raceLost ? "race_lost" : "success" };
    if (path === "worker_execute_pre_assigned_swing" && rpcError) {
      status = 400;
      data = { code: "P0001", message: rpcError };
    }
    if (path === "worker_perform_swing") data = fallbackSwung ? { outcome: "swung", next_attendance_id: incoming } : { outcome: "no_dealer" };
    if (path === "advance_dealer_shortage_alert_incident") data = { outcome: "recorded", notification: null };
    return Response.json(data, { status, headers: { "content-range": "*/0" } });
  });

  let handler;
  const env = { SUPABASE_URL: origin, SUPABASE_SERVICE_ROLE_KEY: key };
  const runtime = { env: { get: k => env[k] }, serve: fn => { handler = fn; } };
  Function("require", "console", "Deno", code)(name => {
    assert.equal(name, "https://esm.sh/@supabase/supabase-js@2");
    return supabase;
  }, { log, warn: log, error: log, info: log, debug: log }, runtime);
  const response = await handler(new Request(origin + "/functions/v1/process-swing", {
    method: "POST", headers: { Authorization: "Bearer " + key }, body: JSON.stringify({ club_id: club }),
  }));
  const result = await response.json();
  const calls = name => requests.filter(r => r.path === name);
  assert.equal(calls("release_club_lock_if_owner").length, 1);
  return { calls, logs, result, metrics: result.metrics[club], assignment };
}

test("Pass 3 retains the reservation and releases locks when attendance is unreadable", async t => {
  const { calls, logs, result, metrics, assignment } = await dispatch(t, false);
  assert.equal(result.status, "partial");
  assert.equal(metrics.failed, 1);
  assert.ok(logs.some(line => line.includes("Execution summary") && line.includes('"skipped_error":1')));
  assert.equal(calls("worker_execute_pre_assigned_swing").length, 0);
  assert.equal(calls("transition_dealer_state").length, 0);
  const writes = calls("dealer_assignments").filter(r => r.body);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].body.swing_in_progress, true);
  assert.deepEqual(writes[1].body, { swing_in_progress: false });
  assert.equal(writes[1].q.id, "eq." + assignment);
  assert.equal(writes[1].q.last_swing_attempted_at, "eq." + writes[0].body.last_swing_attempted_at);
});

test("Pass 3 sends a mandatory break when the evidence is readable", async t => {
  const { calls, result, metrics } = await dispatch(t, true);
  assert.equal(result.status, "completed");
  assert.equal(metrics.success, 1);
  const writes = calls("worker_execute_pre_assigned_swing");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.p_send_to_break, true);
  const patches = calls("dealer_assignments").filter(r => r.body);
  assert.equal(patches.at(-1).q.version, "eq.2");
  assert.equal(patches.at(-1).q.last_swing_attempted_at, "eq." + patches[0].body.last_swing_attempted_at);
  assert.deepEqual(patches.at(-1).body, { swing_in_progress: false });
});

for (const [reason, snapshot] of [
  ["another attempt", { last_swing_attempted_at: "2025-01-01T00:00:00Z" }],
  ["missing attempt", { last_swing_attempted_at: null }],
  ["later version", { version: 3 }],
  ["another assignment", { id: "other" }],
]) {
  test("Pass 3 never adopts a refreshed lock from " + reason, async t => {
    const { calls } = await dispatch(t, true, snapshot);
    const unlock = calls("dealer_assignments").find(r => r.body?.swing_in_progress === false);
    assert.equal(unlock?.q.version, "eq.1");
  });
}

test("Pass 3 race fallback uses the tournament break duration without obsolete club settings", async t => {
  const { calls } = await dispatch(t, true, { status: "assigned", swing_processed_at: null }, true);
  const fallback = calls("worker_perform_swing");
  assert.ok(fallback.length > 0);
  for (const request of fallback) assert.equal(request.body.p_break_duration_minutes, 24);
  assert.equal(calls("club_settings").some(r => r.q.select?.includes("break_duration_minutes")), false);
});

for (const [version, unlockVersion] of [[3, 3], [4, 1]]) {
  test("Race fallback preserves mandatory rest and fences unlock at version " + version, async t => {
    const { calls, metrics } = await dispatch(t, true, { version }, true, true);
    const [fallback] = calls("worker_perform_swing");
    assert.equal(fallback.body.p_next_attendance_id, null);
    assert.equal(fallback.body.p_send_to_break, true);
    assert.equal(metrics.success, 1);
    assert.equal(metrics.no_dealer, 0);
    const unlock = calls("dealer_assignments").find(r => r.body?.swing_in_progress === false);
    assert.equal(unlock.q.version, "eq." + unlockVersion);
  });
}

const released = { status: "assigned", swing_processed_at: null, pre_assigned_attendance_id: null, version: 2 };

test("Checked-out no-show keeps the outgoing dealer seated and dispatches against the released slot version", async t => {
  const { calls, metrics } = await dispatch(t, true, released, true, false, true);
  assert.equal(calls("transition_dealer_state").length, 0);
  const [fallback] = calls("worker_perform_swing");
  assert.equal(fallback.body.p_expected_version, 2);
  assert.equal(fallback.body.p_send_to_break, true);
  assert.equal(metrics.no_dealer, 1);
  assert.equal(metrics.failed, 0);
});

test("No-show must not erase a new reservation or send its dealer back to available", async t => {
  const { calls } = await dispatch(t, true, { ...released, pre_assigned_attendance_id: "replacement" }, true, false, true);
  assert.equal(calls("worker_perform_swing").length, 0);
  assert.equal(calls("transition_dealer_state").length, 0);
  assert.equal(calls("dealer_assignments").some(r => r.body?.pre_assigned_attendance_id === null), false);
});

for (const [reason, snapshot, expected, error = "SWING_VERSION_CONFLICT"] of [
  ["operator checkout", released, 2],
  ["new reservation", { ...released, pre_assigned_attendance_id: "new" }, 1],
  ["another attempt", { ...released, last_swing_attempted_at: "2025-01-01T00:00:00Z" }, 1],
  ["later version", { ...released, version: 3 }, 1],
  ["unrelated rejection", released, 1, "SWING_INCOMING_ATTENDANCE_INVALID"],
]) {
  test("Checkout race only unlocks its own cleared slot after " + reason, async t => {
    const { calls, result } = await dispatch(t, true, snapshot, false, false, false, error);
    assert.equal(result.status, "partial");
    assert.equal(calls("worker_perform_swing").length, 0);
    assert.equal(calls("transition_dealer_state").length, 0);
    const patches = calls("dealer_assignments").filter(r => r.body);
    assert.equal(patches.at(-1).q.version, "eq." + expected);
    assert.equal(patches.at(-1).q.last_swing_attempted_at, "eq." + patches[0].body.last_swing_attempted_at);
  });
}
