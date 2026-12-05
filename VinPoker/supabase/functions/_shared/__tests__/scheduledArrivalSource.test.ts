import { loadScheduledArrivalSource } from "../scheduledArrivalSource.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const NOW = Date.parse("2026-12-04T16:58:00Z"); // 23:58 Ho Chi Minh; arrival after midnight.
function assert(ok: unknown, message: string) { if (!ok) throw new Error(message); }
function run(id = "run-1", publishedAt = "2026-12-04T12:00:00Z") {
  return { id, club_id: "club-1", work_date: "2026-12-04", status: "published", published_at: publishedAt,
    club: { id: "club-1", open_shifts: [] as unknown[], open_shift_count: [{ count: 0 }] },
    assignment_count: [{ count: 1 }], assignments: [{
      id: "assignment-1", club_id: "club-1", run_id: id, dealer_id: "dealer-1", work_date: "2026-12-04",
      scheduled_start_at: "2026-12-04T17:01:00Z", scheduled_end_at: "2026-12-05T00:00:00Z",
      status: "confirmed", checked_in_at: null,
      dealer: { id: "dealer-1", club_id: "club-1", full_name: "Dealer TEST", tier: "B", skills: ["holdem"],
        status: "active", deleted_at: null, attendance: [] as unknown[], attendance_count: [{ count: 0 }],
        pool_blocking_assignments: [] as unknown[], pool_blocking_assignment_count: [{ count: 0 }] },
      late_events: [] as unknown[], late_event_count: [{ count: 0 }],
    }] };
}
type Fixture = ReturnType<typeof run>;
function admin(data: unknown, count: number | null = Array.isArray(data) ? data.length : null, error: unknown = null) {
  const ops: [string, ...unknown[]][] = [];
  const query: Record<string, unknown> = { then(resolve: (x: unknown) => unknown) { return Promise.resolve({ data, count, error }).then(resolve); } };
  for (const name of ["select", "eq", "in", "lte", "gt", "is", "or"]) query[name] = (...args: unknown[]) => { ops.push([name, ...args]); return query; };
  return { client: { from(table: string) { ops.push(["from", table]); return query; } }, ops };
}
async function load(data: unknown, count?: number | null, error?: unknown) {
  const a = admin(data, count, error);
  const result = await loadScheduledArrivalSource(a.client as never, "club-1", NOW);
  return { result, ops: a.ops };
}
async function rejects(data: unknown, count?: number | null, error?: unknown) {
  try { await load(data, count, error); } catch (e) {
    assert(e instanceof Error && e.message === "scheduled_arrival_source_unavailable", "must report unavailable without raw private errors"); return;
  }
  throw new Error("expected unavailable, not an empty success");
}

Deno.test("scheduled source: one read, explicit relationship scope and counts, no eligibility fabricated", async () => {
  const { result, ops } = await load([run()]);
  assert(ops.filter(o => o[0] === "from").length === 1, "single source statement");
  assert(result.arrivals.length === 1 && result.arrivals[0].startAtMs > NOW, "overnight assignment survives its previous operating date");
  assert(result.arrivals[0].eligibility.state === "unavailable", "schedule is not proof of canonical eligibility");
  const select = ops.find(o => o[0] === "select");
  assert(JSON.stringify(select?.[2]) === '{"count":"exact"}', "exact root count");
  assert(String(select?.[1]).includes("dealer_shift_assignments_run_id_fkey"), "verified FK");
  for (const alias of ["assignments", "assignment_count"]) {
    assert(ops.some(o => o[0] === "eq" && o[1] === alias + ".club_id" && o[2] === "club-1"), "embedded club filter");
    assert(ops.some(o => o[0] === "gt" && o[1] === alias + ".scheduled_end_at"), "ended shifts filtered for data and count");
  }
  assert(!ops.some(o => o.includes("work_date")), "do not guess operating date from wall clock");
});
Deno.test("scheduled source: newer empty published run supersedes an older populated run", async () => {
  const newer = run("run-2", "2026-12-04T13:00:00Z"); newer.assignments = []; newer.assignment_count = [{ count: 0 }];
  const { result } = await load([run(), newer]); assert(result.arrivals.length === 0, "old plan must not resurrect");
});
Deno.test("scheduled source: valid empty source remains empty", async () => { assert((await load([])).result.arrivals.length === 0, "empty success"); });
Deno.test("scheduled source: database and null responses are unavailable", async () => {
  await rejects(null); await rejects([], 0, { message: "private database failure" });
});
Deno.test("scheduled source: exact count detects root or embedded truncation", async () => {
  await rejects([run()], 2); await rejects([run()], null);
  for (const kind of ["assignment", "attendance", "event"]) {
    const x = run();
    if (kind === "assignment") x.assignment_count[0].count = 2;
    if (kind === "attendance") x.assignments[0].dealer.attendance_count[0].count = 1;
    if (kind === "event") x.assignments[0].late_event_count[0].count = 1;
    await rejects([x]);
  }
});
Deno.test("scheduled source: ambiguous or undated publication is unavailable", async () => {
  await rejects([run(), run("run-2")]); const x = run(); (x as unknown as { published_at: null }).published_at = null; await rejects([x]);
});
Deno.test("scheduled source: an old tied publication cannot invalidate a unique newer plan", async () => {
  const newer = run("run-3", "2026-12-04T13:00:00Z"); newer.assignments = []; newer.assignment_count = [{ count: 0 }];
  const { result } = await load([run(), run("run-2"), newer]);
  assert(result.arrivals.length === 0, "only ambiguity at the selected latest publication matters");
});
Deno.test("scheduled source: validates club, run and operating-date bindings", async () => {
  for (const mutate of [(x: Fixture) => { x.club_id = "club-2"; }, (x: Fixture) => { x.assignments[0].club_id = "club-2"; },
    (x: Fixture) => { x.assignments[0].dealer.club_id = "club-2"; }, (x: Fixture) => { x.assignments[0].run_id = "other"; },
    (x: Fixture) => { x.assignments[0].work_date = "2026-12-05"; }]) { const x = run(); mutate(x); await rejects([x]); }
});
Deno.test("scheduled source: persisted late marker and actual open attendance stay distinct", async () => {
  const x = run(), row = x.assignments[0];
  row.late_events = [{ id: "late-1", assignment_id: row.id, club_id: "club-1", dealer_id: "dealer-1", event_type: "late" }];
  row.late_event_count[0].count = 1;
  row.dealer.attendance = [{ id: "attendance-1", dealer_id: "dealer-1", status: "checked_in", check_in_time: null, check_out_time: null }];
  row.dealer.attendance_count[0].count = 1;
  const { result } = await load([x]);
  assert(result.arrivals[0].late && result.arrivals[0].arrivalAtMs === null, "late event is not payroll arrival");
  assert(result.checkedInScheduledDealerIds[0] === "dealer-1", "any actual open check-in prevents double projection");
});
Deno.test("scheduled source: inactive dealer is blocked and missing profile is unavailable", async () => {
  const x = run(); x.assignments[0].dealer.status = "inactive";
  assert((await load([x])).result.arrivals[0].eligibility.state === "blocked", "inactive dealer cannot project");
  const y = run(); (y.assignments[0] as unknown as { dealer: null }).dealer = null; await rejects([y]);
});
Deno.test("scheduled source: no invented tier or malformed time fallback", async () => {
  const x = run(); x.assignments[0].dealer.tier = ""; await rejects([x]);
  const y = run(); y.assignments[0].scheduled_end_at = "broken"; await rejects([y]);
});
Deno.test("scheduled source: malformed late/attendance relationship cannot pass as absence", async () => {
  const x = run(); x.assignments[0].late_events = [{ id: "late-1", club_id: "club-2", assignment_id: "assignment-1", event_type: "late" }]; x.assignments[0].late_event_count[0].count = 1; await rejects([x]);
  const y = run(); y.assignments[0].dealer.attendance = [{ id: "attendance-1", dealer_id: "other", status: "checked_in", check_out_time: null }]; y.assignments[0].dealer.attendance_count[0].count = 1; await rejects([y]);
});
Deno.test("scheduled source: ANY checked-in status blocks pool entry even with a checkout timestamp", async () => {
  const x = run(), dealer = x.assignments[0].dealer;
  dealer.attendance = [{ id: "attendance-1", dealer_id: "dealer-1", status: "checked_in", check_in_time: null, check_out_time: "2026-12-04T16:00:00Z" }];
  dealer.attendance_count[0].count = 1;
  const { result } = await load([x]);
  assert(JSON.stringify((result as unknown as { poolEntryBlockerDealerIds: string[] }).poolEntryBlockerDealerIds) === '["dealer-1"]', "matches _enter_dealer_pool ANY checked-in guard");
  assert(result.checkedInScheduledDealerIds.length === 0, "a closed attendance is not a current open attendance");
});
Deno.test("scheduled source: unresolved active assignment blocks entry without an orphan exception", async () => {
  const x = run(), dealer = x.assignments[0].dealer;
  dealer.pool_blocking_assignments = [{ id: "active-1", dealer_id: "dealer-1", status: "pre_assigned", released_at: null }];
  dealer.pool_blocking_assignment_count[0].count = 1;
  const { result } = await load([x]);
  assert(JSON.stringify((result as unknown as { poolEntryBlockerDealerIds: string[] }).poolEntryBlockerDealerIds) === '["dealer-1"]', "pool admission is stricter than rotation orphan handling");
  assert(result.arrivals[0].eligibility.state === "unavailable", "facts are not a fabricated complete eligibility proof");
});
Deno.test("scheduled source: blocker relation truncation or foreign dealer is unavailable", async () => {
  const x = run(); x.assignments[0].dealer.pool_blocking_assignment_count[0].count = 1; await rejects([x]);
  const y = run(), dealer = y.assignments[0].dealer;
  dealer.pool_blocking_assignments = [{ id: "active-1", dealer_id: "other", status: "assigned", released_at: null }];
  dealer.pool_blocking_assignment_count[0].count = 1; await rejects([y]);
});
Deno.test("scheduled source: open legacy shifts are complete observations, never inferred from schedule", async () => {
  const x = run();
  x.club.open_shifts = [{ id: "legacy-1", club_id: "club-1", start_time: "18:00:00", end_time: "06:00:00", closed_at: null, archived_at: null }];
  x.club.open_shift_count[0].count = 1;
  const { result } = await load([x]);
  assert(JSON.stringify((result as unknown as { openLegacyShifts: unknown }).openLegacyShifts) === '[{"id":"legacy-1","startTime":"18:00:00","endTime":"06:00:00"}]', "actual overnight legacy shift metadata");
  assert(result.arrivals[0].eligibility.state === "unavailable", "one shift alone is not complete eligibility");
  const empty = (await load([])).result as unknown as { openLegacyShifts: unknown };
  assert(empty.openLegacyShifts === null, "no published source is not proof of zero open shifts");
});
Deno.test("scheduled source: closed attendance can block a projected open interval", async () => {
  for (const checkOut of [null, "2026-12-04T18:00:00Z"]) {
    const x = run(), dealer = x.assignments[0].dealer;
    dealer.attendance = [{ id: "closed-1", dealer_id: "dealer-1", status: "checked_out", check_in_time: "2026-12-04T16:00:00Z", check_out_time: checkOut }];
    dealer.attendance_count[0].count = 1;
    const { result } = await load([x]);
    assert(JSON.stringify(result.poolEntryBlockerDealerIds) === '["dealer-1"]', "matches actual14 overlap trigger, not just222 checked-in guard");
    assert(result.checkedInScheduledDealerIds.length === 0, "closed interval is not an open checked-in attendance");
  }
});
Deno.test("scheduled source: half-open and empty closed intervals do not invent blockers", async () => {
  for (const [start, end] of [["2026-12-04T16:00:00Z", "2026-12-04T17:01:00Z"], ["2026-12-04T18:00:00Z", "2026-12-04T18:00:00Z"]]) {
    const x = run(), dealer = x.assignments[0].dealer;
    dealer.attendance = [{ id: "closed-1", dealer_id: "dealer-1", status: "checked_out", check_in_time: start, check_out_time: end }];
    dealer.attendance_count[0].count = 1;
    const { result } = await load([x]);
    assert(result.poolEntryBlockerDealerIds.length === 0, "Postgres [start,end) boundary/empty range semantics");
  }
});
Deno.test("scheduled source: shift row-limit truncation is unavailable, not no open shift", async () => {
  const x = run(); x.club.open_shift_count[0].count = 1; await rejects([x]);
});
Deno.test("scheduled source: foreign, closed or malformed legacy shift is unavailable", async () => {
  for (const change of [{ club_id: "other" }, { closed_at: "2026-12-04T16:00:00Z" }, { archived_at: "2026-12-04T16:00:00Z" }, { start_time: "bad" }]) {
    const x = run(); x.club.open_shifts = [{ id: "legacy-1", club_id: "club-1", start_time: "18:00:00", end_time: "06:00:00", closed_at: null, archived_at: null, ...change }];
    x.club.open_shift_count[0].count = 1; await rejects([x]);
  }
});

Deno.test("scheduled source: actual SDK issues one GET with matching data/count filters", async () => {
  const requests: Request[] = [];
  const client = createClient("http://127.0.0.1:1", "TEST_ONLY_NOT_A_CREDENTIAL", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => {
      requests.push(new Request(input, init));
      return Promise.resolve(new Response("[]", { status: 200,
        headers: { "Content-Type": "application/json", "Content-Range": "*/0" } }));
    } },
  });
  const result = await loadScheduledArrivalSource(client, "club-1", NOW);
  assert(result.arrivals.length === 0 && requests.length === 1, "one actual SDK request");
  const request = requests[0], url = new URL(request.url);
  assert(request.method === "GET" && url.pathname === "/rest/v1/dealer_schedule_runs", "read only");
  assert(request.headers.get("prefer")?.includes("count=exact"), "root exact count header");
  assert(url.searchParams.get("club_id") === "eq.club-1" && url.searchParams.get("status") === "eq.published", "root scope");
  for (const field of ["club_id", "closed_at", "archived_at"]) {
    assert(url.searchParams.has(`club.open_shifts.${field}`), "legacy shift filter present");
    assert(url.searchParams.get(`club.open_shifts.${field}`) === url.searchParams.get(`club.open_shift_count.${field}`), "identical legacy shift count filter");
  }
  for (const field of ["club_id", "status", "scheduled_end_at", "scheduled_start_at"]) {
    assert(url.searchParams.has(`assignments.${field}`), "data filter present");
    assert(url.searchParams.get(`assignments.${field}`) === url.searchParams.get(`assignment_count.${field}`), "identical embedded count filter");
  }
  assert(!url.searchParams.has("assignments.dealer.attendance.check_out_time"), "do not hide checked-in admission blockers");
  assert(url.searchParams.get("assignments.dealer.attendance.status") === "in.(checked_in,checked_out)", "include closed intervals capable of overlap");
  assert(url.searchParams.get("assignments.dealer.attendance.or") === url.searchParams.get("assignments.dealer.attendance_count.or"), "matching possible-overlap count filter");
  assert(url.searchParams.get("assignments.dealer.attendance.or")?.includes("check_out_time.gt."), "bounded closed-history read");
  for (const field of ["status"]) {
    assert(url.searchParams.has(`assignments.dealer.attendance.${field}`), "attendance filter present");
    assert(url.searchParams.get(`assignments.dealer.attendance.${field}`) === url.searchParams.get(`assignments.dealer.attendance_count.${field}`), "identical attendance count filter");
  }
  for (const field of ["status", "released_at"]) {
    assert(url.searchParams.has(`assignments.dealer.pool_blocking_assignments.${field}`), "blocking assignment filter present");
    assert(url.searchParams.get(`assignments.dealer.pool_blocking_assignments.${field}`) === url.searchParams.get(`assignments.dealer.pool_blocking_assignment_count.${field}`), "matching blocker count filter");
  }
  for (const field of ["club_id", "event_type"]) {
    assert(url.searchParams.has(`assignments.late_events.${field}`), "event filter present");
    assert(url.searchParams.get(`assignments.late_events.${field}`) === url.searchParams.get(`assignments.late_event_count.${field}`), "identical event count filter");
  }
});
