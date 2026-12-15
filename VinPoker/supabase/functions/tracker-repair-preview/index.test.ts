import { handlePreview } from "./index.ts";
import { strictEqual as assertEquals } from "node:assert";
Deno.test("authenticated snapshot preview reads one locked hand and returns no private cards", async () => {
  const old = fetch;
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_ANON_KEY");
  const actor = crypto.randomUUID(),
    tournament = crypto.randomUUID(),
    table = crypto.randomUUID(),
    hand = crypto.randomUUID();
  const test = (patch = {}, id = actor) =>
    handlePreview(
      new Request("http://localhost", {
        method: "POST",
        headers: { Authorization: "Bearer " + id },
        body: JSON.stringify({ table, tournament, hand, edit: {}, ...patch }),
      }),
    );
  const session = crypto.randomUUID(), request = crypto.randomUUID();
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let batch = false, writes = 0;
  try {
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY","test");
    Deno.env.set("SUPABASE_URL", "https://example.invalid");
    Deno.env.set("SUPABASE_ANON_KEY", "test");
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init), u = new URL(req.url);
      if (batch && req.method === "POST" && u.pathname === "/rest/v1/rpc/variance_open_batch") {
        const payload = await req.json();
        assertEquals(payload.p_actor,actor);
        assertEquals(payload.p_plan.changes.length,2);
        writes++;
        return Response.json({request});
      }
      if (req.method !== "GET") throw Error("unexpected write");
      if (u.pathname === "/auth/v1/user") {
        return Response.json({ id: req.headers.get("Authorization")!.slice(7) });
      }
      const values = {
        id: hand,
        tournament_table_id: table,
        tournament_id: tournament,
        locked_by_user_id: actor,
        status: "in_progress",
        is_voided: "false",
      };
      if (
        u.pathname !== "/rest/v1/tournament_hands" ||
        Object.entries(values).some(([k, v]) => u.searchParams.get(k) !== "eq." + v)
      ) return Response.json({}, { status: 406 });
      return Response.json({
        table_session_id: session,
        source_revision: 42,
        button_seat: 1,
        tracker_sb_position: 2,
        tracker_bb_position: 3,
        hand_players: ["a", "b", "c"].map((player_id, i) => ({
          player_id,
          starting_stack: 1000,
          seat_number: i + 1,
          hole_cards: !batch && i === 0 ? ["Ks", "Kh"] : [],
        })),
        hand_actions: [{
          player_id: "b",
          street: "preflop",
          action_order: 1,
          action_type: "post_sb",
          action_amount: 50,
        }, {
          player_id: "c",
          street: "preflop",
          action_order: 2,
          action_type: "post_bb",
          action_amount: 100,
        }, ...(batch ? [
          {player_id:"a", street:"preflop", action_order:3, action_type:"raise", action_amount:400},
          {player_id:"b", street:"preflop", action_order:4, action_type:"call", action_amount:350}
        ] : [])],
      });
    };
    const res = await test();
    assertEquals(res.status, 200);
    const result = await res.json();
    assertEquals(result.revision, 42);
    assertEquals(result.accepted, 2);
    assertEquals(JSON.stringify(result).includes("Ks"), false);
    for (const field of ["table", "hand", "tournament"]) {
      assertEquals((await test({ [field]: crypto.randomUUID() })).status, 409);
    }
    assertEquals((await test({}, crypto.randomUUID())).status, 409);
    batch = true;
    const edit = {amounts:{3:500,4:450}};
    const {plan} = await (await test({edit})).json();
    assertEquals(plan.changes.length,2);
    const confirm = {epoch:1,revision:42,session,request,plan};
    assertEquals((await test({edit,confirm:{...confirm,revision:41}})).status,409);
    assertEquals((await test({edit,confirm:{...confirm,plan:{...plan,changes:[]}}})).status,409);
    assertEquals(writes,0);
    assertEquals((await test({edit,confirm})).status,200);
    assertEquals(writes,1);
  } finally {
    if (service === undefined) Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
    else Deno.env.set("SUPABASE_SERVICE_ROLE_KEY",service);
    globalThis.fetch = old;
    for (const [k, v] of [["SUPABASE_URL", url], ["SUPABASE_ANON_KEY", key]] as const) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
});
