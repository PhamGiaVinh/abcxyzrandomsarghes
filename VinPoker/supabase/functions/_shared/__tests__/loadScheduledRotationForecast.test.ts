import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { loadScheduledRotationForecast } from "../loadScheduledRotationForecast.ts";
const club = "a1940000-0000-4000-8000-000000000001";
function setup(
  options: {
    config?: Record<string, unknown>;
    changeConfig?: boolean;
    incompleteReservations?: boolean;
    occupied?: boolean;
    locked?: boolean;
    dynamic?: unknown;
    dynamicError?: boolean;
    dynamicChanged?: number;
  } = {},
) {
  const calls: { path: string; method: string; prefer: string | null }[] = [];
  let configs = 0, dynamicReads = 0;
  const now = Date.now(),
    at = (offset: number) => new Date(now + offset * 60_000).toISOString();
  const profile = (id: string) => ({
    id,
    club_id: club,
    full_name: id,
    tier: "C",
    skills: ["NLH"],
    status: "active",
    deleted_at: null,
  });
  const attendance = (id: string) => ({
    id: "attendance-" + id,
    dealer_id: id,
    status: "checked_in",
    check_out_time: null,
    dealer: profile(id),
  });
  const assignment = {
    id: "assignment",
    club_id: club,
    table_id: "table",
    table_session_id: "session",
    attendance_id: "attendance-out",
    dealer_id: "out",
    status: "assigned",
    released_at: null,
    swing_processed_at: null,
    assigned_at: at(-25),
    swing_due_at: at(5),
    pre_assigned_attendance_id: options.locked ? "attendance-in" : null,
    planned_relief_at: options.locked ? at(5) : null,
    outgoing: attendance("out"),
    incoming: options.locked ? attendance("in") : null,
  };
  const inventory = {
    id: "table",
    table_session_id: "session",
    tournament_id: null,
    table_name: "TEST",
    table_type: "cash",
    shift_id: null,
    current_blind_level: null,
    opened_at: null,
    dealer_open_operation_id: null,
  };
  const session = {
    id: "session",
    club_id: club,
    game_table_id: "table",
    session_type: "cash",
    tournament_id: null,
    closed_at: null,
    table: {
      id: "table",
      club_id: club,
      table_name: "TEST",
      tour_tier: "LOW",
      game_type: "NLH",
    },
    assignments: [assignment],
    assignment_count: [{ count: 1 }],
    mappings: [],
    mapping_count: [{ count: 0 }],
  };
  const admin = createClient("http://forecast.test", "local-test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init),
          u = new URL(request.url),
          path = u.pathname.split("/").at(-1)!;
        calls.push({
          path,
          method: request.method,
          prefer: request.headers.get("prefer"),
        });
        let data: unknown = [], total = 0;
        if (path === "calculate_dynamic_swing_duration") {
          assertEquals(request.method,"POST");
          assertEquals(await request.json(),{p_club_id:club,p_table_type:"tournament"});
          dynamicReads++;
          if(options.dynamicError)return new Response(JSON.stringify({message:"TEST dynamic read unavailable"}),{status:503,headers:{"content-type":"application/json"}});
          data=dynamicReads>1&&options.dynamicChanged!==undefined?options.dynamicChanged:options.dynamic;
        } else if (path === "swing_configs") {
          assert(request.method === "GET" && u.searchParams.get("club_id") === "eq."+club);
          assertEquals(u.searchParams.get("scope_type"),"eq.table");
          assertEquals(u.searchParams.get("scope_id"),"eq.table");
          data=[];total=0;
        } else if (path === "swing_config") {
          configs++;
          data = options.config
            ? [
              options.changeConfig && configs > 1
                ? { ...options.config, pre_announce_minutes: 9 }
                : options.config,
            ]
            : [];
          total = (data as unknown[]).length;
        } else if (path === "_dealer_scheduled_pool_enabled") data = true;
        else if (path === "app_settings") {
          data = [{ value: true }];
          total = 1;
        } else if (
          path === "get_dealer_operational_tables_v1" && options.occupied
        ) {
          data = [inventory];
          total = 1;
        } else if (path === "table_sessions" && options.occupied) {
          data = [session];
          total = 1;
        } else if (path === "dealer_rotation_schedule" && options.locked) {
          data = [{
            id: "booking",
            club_id: club,
            table_id: "table",
            assignment_id: "assignment",
            out_attendance_id: "attendance-out",
            in_attendance_id: "attendance-in",
            status: "announced",
            slot_index: 0,
            planned_relief_at: at(5),
          }];
          total = 1;
        } else if (
          path === "dealer_table_profiles" && options.incompleteReservations
        ) {
          data = [{ table_id: "foreign-special" }];
          total = 2;
        } else if (
          ![
            "dealers",
            "dealer_schedule_runs",
            "dealer_rotation_schedule",
            "dealer_table_profiles",
            "get_dealer_operational_tables_v1",
          ].includes(path)
        ) throw Error("unexpected source " + path);
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-range": total
              ? `0-${(data as unknown[]).length - 1}/${total}`
              : "*/0",
          },
        });
      },
    },
  });
  return { admin, calls };
}
Deno.test("forecast loader composes observed empty sources without writers or fake dealers", async () => {
  const { admin, calls } = setup();
  const result = await loadScheduledRotationForecast(admin, club, Date.now());
  assertEquals((result as unknown as { tableNames: unknown }).tableNames, {});
  assertEquals((result as unknown as { scheduledArrivals: unknown }).scheduledArrivals, []);
  assertEquals(result.clubId, club);
  assertEquals(result.forecast.executable, false);
  assertEquals(result.forecast.baselineRows, []);
  assertEquals(result.unassignedTables, []);
  assert(calls.some((c) => c.path === "dealers"));
  assert(calls.some((c) => c.path === "dealer_schedule_runs"));
  assert(
    calls.every((c) =>
      c.method === "GET" ||
      ["get_dealer_operational_tables_v1", "_dealer_scheduled_pool_enabled"]
        .includes(c.path)
    ),
  );
  assert(
    calls.filter((c) => c.path === "dealer_table_profiles").every((c) =>
      c.prefer?.includes("count=exact")
    ),
  );
});
Deno.test("forecast composition keeps actual outgoing identities and existing CHOT", async () => {
  for (const locked of [false, true]) {
    const { admin, calls } = setup({ occupied: true, locked });
    const result = await loadScheduledRotationForecast(admin, club, Date.now());
    assertEquals(result.attendanceNames["attendance-out"], "out");
    assertEquals(
      result.forecast.retainedLockedTableIds,
      locked ? ["table"] : [],
    );
    if (!locked) {
      assert(result.forecast.baselineRows.length > 0);
      assertEquals(result.forecast.baselineRows[0].outgoing, {
        kind: "attendance",
        attendanceId: "attendance-out",
      });
      assertEquals(result.forecast.baselineRows[0].incoming, null);
    }
    assertEquals(result.forecast.executable, false);
    assert(
      calls.filter((c) => c.path === "dealer_table_profiles").every((c) =>
        c.prefer?.includes("count=exact")
      ),
    );
  }
});
Deno.test("forecast loader refuses incomplete global reservations even with empty own demand", async () => {
  const { admin } = setup({ incompleteReservations: true });
  await assertRejects(
    () => loadScheduledRotationForecast(admin, club, Date.now()),
    Error,
    "scheduled_rotation_snapshot_unavailable",
  );
});
Deno.test("forecast loader rejects observed config change rather than mixing policies", async () => {
  const { admin } = setup({
    config: {
      club_id: club,
      table_type: "tournament",
      pre_announce_minutes: 6,
    },
    changeConfig: true,
  });
  await assertRejects(
    () => loadScheduledRotationForecast(admin, club, Date.now()),
    Error,
    "scheduled_rotation_snapshot_unavailable",
  );
});
for (const bad of ["NaN", -1, "30"]) {
  Deno.test(
    "forecast loader rejects malformed server timing " + String(bad),
    async () => {
      const { admin } = setup({
        config: {
          club_id: club,
          table_type: "tournament",
          swing_duration_minutes: bad,
        },
      });
      await assertRejects(
        () => loadScheduledRotationForecast(admin, club, Date.now()),
        Error,
        "scheduled_rotation_snapshot_unavailable",
      );
    },
  );
}

Deno.test("periodic forecast resolves and rechecks the real executor dynamic RPC without writers",async()=>{
  const {admin,calls}=setup({config:{club_id:club,table_type:"tournament",auto_adjust_duration:true,swing_duration_minutes:30},dynamic:45});
  const result=await loadScheduledRotationForecast(admin,club,Date.now());
  assertEquals(result.forecast.executable,false);
  assertEquals(calls.filter(c=>c.path==="calculate_dynamic_swing_duration").length,2);
  assert(calls.every(c=>c.method==="GET"||["get_dealer_operational_tables_v1","_dealer_scheduled_pool_enabled","calculate_dynamic_swing_duration"].includes(c.path)));
});
for(const row of [{dynamicError:true},{dynamic:null},{dynamic:"45"},{dynamic:0},{dynamic:-5},{dynamic:30,dynamicChanged:45}])Deno.test("periodic forecast refuses unverifiable or drifting dynamic duration "+JSON.stringify(row),async()=>{
  const {admin}=setup({config:{club_id:club,table_type:"tournament",auto_adjust_duration:true},...row});
  await assertRejects(()=>loadScheduledRotationForecast(admin,club,Date.now()),Error,"scheduled_rotation_snapshot_unavailable");
});
Deno.test("periodic forecast refuses malformed execution mode",async()=>{
  const {admin}=setup({config:{club_id:club,table_type:"tournament",auto_adjust_duration:"true"}});
  await assertRejects(()=>loadScheduledRotationForecast(admin,club,Date.now()),Error,"scheduled_rotation_snapshot_unavailable");
});
