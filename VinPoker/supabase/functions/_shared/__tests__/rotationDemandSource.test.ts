import { loadRotationDemandSource } from "../rotationDemandSource.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const options = { swingDurationMinutes: 30, tierAMinBuyin: 10_000_000, tierBMinBuyin: 3_000_000 };
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function assert(x: unknown, m: string) { if (!x) throw new Error(m); }
function fixture() {
  const inv = { id: "table-1", table_session_id: "session-1", tournament_id: null as string | null, table_name: "Table TEST", table_type: "cash", shift_id: null, current_blind_level: null, opened_at: null, dealer_open_operation_id: null };
  const dealer = { id: "dealer-1", club_id: "club-1", full_name: "Dealer TEST", tier: "C", skills: ["holdem"], status: "active", deleted_at: null };
  const out = { id: "attendance-1", dealer_id: "dealer-1", status: "checked_in", check_out_time: null, dealer };
  const assignment = { id: "assignment-1", club_id: "club-1", table_id: "table-1", table_session_id: "session-1", attendance_id: "attendance-1", dealer_id: "dealer-1", status: "assigned", released_at: null, swing_processed_at: null, assigned_at: "2026-12-05T00:00:00Z", swing_due_at: "2026-12-05T01:00:00Z", pre_assigned_attendance_id: null as string | null, planned_relief_at: null as string | null, outgoing: out, incoming: null as null | typeof out };
  const row = { id: "session-1", club_id: "club-1", game_table_id: "table-1", session_type: "cash", tournament_id: null as string | null, closed_at: null as string | null, table: { id: "table-1", club_id: "club-1", table_name: "Table TEST", tour_tier: "LOW", game_type: "holdem" }, assignments: [assignment], assignment_count: [{ count: 1 }], mappings: [] as Record<string, unknown>[], mapping_count: [{ count: 0 }] };
  return { inventory: [inv], rows: [row], book: [] as Record<string, unknown>[], rootCount: 1, bookCount: 0, inventoryCount: 1, afterInventory: null as null | typeof inv[], afterRows: null as null | typeof row[], error: null as unknown };
}
function admin(f: ReturnType<typeof fixture>) {
  const ops: { table: string; method: string; args: unknown[] }[] = []; let inventories = 0, rowReads = 0;
  return { ops, client: {
    rpc(name: string, args: { p_club_id: string }, options: unknown) {
      assert(name === "get_dealer_operational_tables_v1" && args.p_club_id === "club-1", "scope inventory");
      assert(JSON.stringify(options) === '{"count":"exact"}', "inventory completeness before row limit");
      const data = inventories++ && f.afterInventory ? f.afterInventory : f.inventory;
      return Promise.resolve({ data: copy(data), error: null, count: f.inventoryCount });
    },
    from(table: string) {
      const q: Record<string, unknown> = { then(resolve: (v: unknown) => unknown) {
        if (table !== "table_sessions" && table !== "dealer_rotation_schedule") throw Error("unexpected source or write");
        const rows = table === "table_sessions" ? (rowReads++ && f.afterRows ? f.afterRows : f.rows) : f.book;
        return Promise.resolve({ data: copy(rows), error: f.error, count: table === "table_sessions" ? f.rootCount : f.bookCount }).then(resolve);
      } };
      for (const method of ["select", "eq", "in", "is"]) q[method] = (...args: unknown[]) => { ops.push({ table, method, args }); return q; };
      return q;
    },
  } };
}
async function read(f = fixture()) { const a = admin(f); return { data: await loadRotationDemandSource(a.client as never, "club-1", options), ops: a.ops }; }
async function rejects(f: ReturnType<typeof fixture>) { try { await read(f); } catch (e) { assert(e instanceof Error && e.message === "rotation_demand_snapshot_unavailable", "sanitized unavailable"); return; } throw Error("expected unavailable, not empty/partial success"); }
Deno.test("rotation demand: actual cash assignment identity and no write path", async () => {
  const { data, ops } = await read(); const d = data.demands[0];
  assert(d.assignmentId === "assignment-1" && d.outAttendanceId === "attendance-1" && d.outDealer?.dealerId === "dealer-1", "real assignment/dealer provenance");
  assert(d.swingDurationMs === 30 * 60_000 && d.requiredTier === "C" && data.unassignedTables.length === 0, "canonical timing/tier");
  assert(data.attendanceNames["attendance-1"] === "Dealer TEST", "owned participant name");
  assert(ops.filter(o => o.table === "table_sessions" && o.method === "select").length === 2, "re-read volatile assignment snapshot");
  assert(ops.every(o => ["select", "eq", "in", "is"].includes(o.method)), "no reconciliation, OT, lock or notification writes");
});
Deno.test("rotation demand: tournament mapping must bind current session, club and physical table", async () => {
  const f = fixture(); f.inventory[0].table_type = "tournament"; f.inventory[0].tournament_id = "tour-1";
  f.rows[0].session_type = "tournament"; f.rows[0].tournament_id = "tour-1";
  f.rows[0].mappings = [{ id: "mapping-1", table_session_id: "session-1", game_table_id: "table-1", table_id: "table-1", status: "active", tournament_id: "tour-1", tournament: { id: "tour-1", club_id: "club-1", name: "Tournament TEST", buy_in: 10_000_001 } }]; f.rows[0].mapping_count[0].count = 1;
  assert((await read(f)).data.demands[0].requiredTier === "A", "buy-in tier matches canonical strict threshold");
  f.rows[0].mappings[0].game_table_id = "old-table"; await rejects(f);
});
Deno.test("rotation demand: vacant live session has no fabricated dealer or attendance", async () => {
  const f = fixture(); f.rows[0].assignments = []; f.rows[0].assignment_count[0].count = 0;
  const { data } = await read(f); assert(data.demands.length === 0 && data.unassignedTables[0].table_session_id === "session-1", "explicit real vacancy");
});
Deno.test("rotation demand: tenant/session/profile mismatch never returns partial data", async () => {
  for (const mutate of [(f: ReturnType<typeof fixture>) => { f.rows[0].club_id = "other"; }, (f: ReturnType<typeof fixture>) => { f.rows[0].assignments[0].outgoing.dealer.club_id = "other"; }, (f: ReturnType<typeof fixture>) => { f.rows[0].assignments[0].table_session_id = "old"; }, (f: ReturnType<typeof fixture>) => { f.rows[0].closed_at = "2026-12-05T00:00:00Z"; }]) { const f = fixture(); mutate(f); await rejects(f); }
});
Deno.test("rotation demand: root/nested/book/inventory truncation is unavailable", async () => {
  for (const mutate of [(f: ReturnType<typeof fixture>) => { f.rootCount = 2; }, (f: ReturnType<typeof fixture>) => { f.rows[0].assignment_count[0].count = 2; }, (f: ReturnType<typeof fixture>) => { f.bookCount = 1; }, (f: ReturnType<typeof fixture>) => { f.inventoryCount = 2; }]) { const f = fixture(); mutate(f); await rejects(f); }
});
Deno.test("rotation demand: existing CHOT identity and actual relief time remain unchanged", async () => {
  const f = fixture(), a = f.rows[0].assignments[0]; a.pre_assigned_attendance_id = "incoming-1"; a.planned_relief_at = "2026-12-05T01:05:00Z";
  a.incoming = { ...copy(a.outgoing), id: "incoming-1", dealer_id: "dealer-2", dealer: { ...copy(a.outgoing.dealer), id: "dealer-2", full_name: "Incoming TEST" } };
  f.book = [{ id: "slot-1", club_id: "club-1", table_id: "table-1", assignment_id: "assignment-1", slot_index: 0, status: "announced", out_attendance_id: "attendance-1", in_attendance_id: "incoming-1", planned_relief_at: a.planned_relief_at }]; f.bookCount = 1;
  const { data } = await read(f); assert(data.demands[0].lockedInAttendanceId === "incoming-1" && data.demands[0].lockedPlannedReliefAtMs === Date.parse(a.planned_relief_at), "never unlock or recalculate CHOT");
  f.book[0].assignment_id = "stale-assignment"; await rejects(f);
});
Deno.test("rotation demand: in-flight transitions and ambiguous assignments stay unavailable", async () => {
  const f = fixture(); f.rows[0].assignments[0].status = "in_transition"; await rejects(f);
  const g = fixture(); g.rows[0].assignments.push(copy(g.rows[0].assignments[0])); g.rows[0].assignment_count[0].count = 2; await rejects(g);
});
Deno.test("rotation demand: a second attendance cannot lock the same real dealer already seated", async () => {
  const f = fixture(), a = f.rows[0].assignments[0];
  a.pre_assigned_attendance_id = "second-attendance"; a.planned_relief_at = "2026-12-05T01:05:00Z";
  a.incoming = { ...copy(a.outgoing), id: "second-attendance" };
  await rejects(f);
});
Deno.test("rotation demand: inventory or assignment changes during read invalidate snapshot", async () => {
  const f = fixture(); f.afterInventory = [{ ...f.inventory[0], table_session_id: "new-session" }]; await rejects(f);
  const g = fixture(); g.afterRows = copy(g.rows); g.afterRows[0].assignments[0].swing_due_at = "2026-12-05T02:00:00Z"; await rejects(g);
});
Deno.test("rotation demand: transport failure cannot masquerade as no open tables", async () => { const f = fixture(); f.error = { message: "private SQL detail" }; await rejects(f); });
Deno.test("rotation demand: actual SDK retains exact counts, scoped sessions and generated FK hints", async () => {
  const f = fixture(), requests: Request[] = [];
  const client = createClient("http://127.0.0.1:1", "TEST_ONLY_NOT_A_CREDENTIAL", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => {
      const request = new Request(input, init), url = new URL(request.url); requests.push(request);
      assert(request.headers.get("prefer")?.includes("count=exact"), "exact count on TABLE RPC and all reads");
      let data: unknown, count: number;
      if (url.pathname.endsWith("/rpc/get_dealer_operational_tables_v1")) { assert(request.method === "POST", "existing STABLE read RPC only"); data = f.inventory; count = 1; }
      else if (url.pathname.endsWith("/table_sessions")) {
        assert(request.method === "GET" && url.searchParams.get("club_id") === "eq.club-1" && url.searchParams.get("id") === "in.(session-1)", "owned exact session scope");
        assert(url.searchParams.get("select")?.includes("dealer_assignments_table_session_id_v3_fkey"), "verified reviewed-session FK");
        assert(url.searchParams.get("assignments.status") === url.searchParams.get("assignment_count.status"), "matching assignment data/count filters");
        assert(url.searchParams.get("mappings.status") === url.searchParams.get("mapping_count.status"), "matching mapping data/count filters");
        data = f.rows; count = 1;
      } else { assert(url.pathname.endsWith("/dealer_rotation_schedule") && request.method === "GET", "schedule read only"); data = []; count = 0; }
      return Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json", "Content-Range": count ? `0-0/${count}` : "*/0" } }));
    } },
  });
  const result = await loadRotationDemandSource(client, "club-1", options);
  assert(result.demands.length === 1 && requests.length === 6, "two inventory RPC reads and two reads of each volatile source");
});
