import { describe, expect, it, vi } from "vitest";
import { createFloorTableControlV3Client, type FloorTableControlV3Rpc } from "./floorTableControlV3";
// Test the locked SDK transport itself, with synthetic tokens and custom fetch.
import { fetchWithAuth } from "../../node_modules/@supabase/supabase-js/src/lib/fetch";

describe('explicit Floor arrival transport',()=>{
 const intent={actorId:'actor',requestId:'request',payload:{tournament_id:'tour',entry_id:'entry',player_id:'player',
  tournament_table_id:'table',table_session_id:'session',seat_id:'seat',seat_number:2,control_epoch:3}};
 it('keeps the critical capability off until explicitly enabled',async()=>{
  const rpc=vi.fn();const client=createFloorTableControlV3Client(rpc,{enabled:true,entryArrivalEnabled:false});
  expect(await client.getEntryArrival('tour','entry')).toMatchObject({ok:false,error:'FLOOR_ENTRY_ARRIVAL_DISABLED'});
  expect(await client.resolveEntryArrival(intent,'confirm')).toMatchObject({ok:false});expect(rpc).not.toHaveBeenCalled();
 });
 it('preserves the actor, key, exact intent and action across confirmation and recovery',async()=>{
  const rpc=vi.fn().mockResolvedValue({data:{ok:true},error:null});const client=createFloorTableControlV3Client(rpc,{enabled:true,entryArrivalEnabled:true});
  await client.resolveEntryArrival(intent,'confirm');await client.resolveEntryArrival(intent,'read');
  expect(rpc.mock.calls).toEqual(['confirm','read'].map(action=>['resolve_floor_entry_arrival_v1',{
   p_actor_id:'actor',p_request_id:'request',p_intent:intent.payload,p_action:action}]));
  const disabled=createFloorTableControlV3Client(rpc,{enabled:false,entryArrivalEnabled:true});
  expect(await disabled.resolveEntryArrival(intent,'confirm')).toMatchObject({ok:false});expect(rpc).toHaveBeenCalledTimes(2);
 });
 it('forwards each arrival abort signal and awaits its own transport result',async()=>{
  const first = new AbortController(), second = new AbortController();
  const abortSignal = vi.fn(async (signal: AbortSignal) => ({ data: signal, error: null }));
  const rpc = vi.fn(() => Object.assign(Promise.resolve({ data: null, error: null }), { abortSignal }));
  const client = createFloorTableControlV3Client(rpc, { enabled: true, entryArrivalEnabled: true });
  const read = client.getEntryArrival('tour', 'entry', first.signal);
  const receipt = client.resolveEntryArrival(intent, 'read', second.signal);
  first.abort();
  const a = await read; expect(a.ok && a.data).toBe(first.signal);
  const b = await receipt; expect(b.ok && b.data).toBe(second.signal);
  expect(second.signal.aborted).toBe(false);
  expect(abortSignal).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenCalledTimes(2);
 });
 it('reads canonical seat IDs for arrival without enabling the fast bust writer',async()=>{
  const rpc=vi.fn().mockResolvedValue({data:[],error:null});
  const client=createFloorTableControlV3Client(rpc,{enabled:true,entryArrivalEnabled:true,fastBustEnabled:false});
  expect((await client.getTournamentTableRoster('tour')).ok).toBe(true);
  expect(rpc).toHaveBeenCalledWith('get_floor_tournament_table_roster_v7',{p_tournament_id:'tour'});
  expect(client.fastBustEnabled).toBe(false);
 });
});

describe("redraw intent reader", () => {
  const intent={actorId:"actor",tournamentId:"tour",requestId:"request",operation:"apply" as const,batchId:"batch"};
  const envelope={actor_id:"actor",tournament_id:"tour",request_id:"request",operation:"apply",payload:{batch_id:"batch"},status:"found",
    result:{ok:true,batch_id:"batch",status:"applied",target_max_seats:9,target_table_count:1,player_count:1,moved_count:1,
      moves:[{entry_id:"entry",player_name:"Player",from_table_number:31,from_seat_number:2,to_table_number:30,to_seat_number:5}]}};
  it("accepts only the exact server receipt without calling a writer", async()=>{
    const rpc=vi.fn().mockResolvedValue({data:envelope,error:null});
    const client=createFloorTableControlV3Client(rpc,{enabled:true,redrawSeatLockEnabled:true});
    expect(await client.getRedrawIntent(intent)).toMatchObject({ok:true,data:{status:"found",operation:"apply",plan:{batchId:"batch",status:"applied"}}});
    expect(rpc).toHaveBeenCalledExactlyOnceWith("floor_get_redraw_intent_v1",{p_tournament_id:"tour",p_operation:"apply",p_request_id:"request",p_payload:{batch_id:"batch"},p_expected_actor:"actor"});
  });
  it.each([
    {actor_id:"other"},{tournament_id:"other"},{request_id:"other"},{operation:"plan"},
    {payload:{batch_id:"other"}},{payload:{batch_id:"batch",extra:1}},
    {result:{...envelope.result,batch_id:"other"}},{result:{...envelope.result,status:"planned"}},
    {result:{...envelope.result,error:"denied"}},
    {status:"unknown"},
  ])("rejects mismatched or ambiguous envelopes %j",async(change)=>{
    const rpc=vi.fn().mockResolvedValue({data:{...envelope,...change},error:null});
    const client=createFloorTableControlV3Client(rpc,{enabled:true,redrawSeatLockEnabled:true});
    expect(await client.getRedrawIntent(intent)).toEqual({ok:false,error:"V3_REDRAW_RECEIPT_UNVERIFIED"});
  });
  it("keeps unknown separate from a committed result",async()=>{
    const rpc=vi.fn().mockResolvedValue({data:{...envelope,status:"unknown",result:undefined},error:null});
    const client=createFloorTableControlV3Client(rpc,{enabled:true,redrawSeatLockEnabled:true});
    expect(await client.getRedrawIntent(intent)).toEqual({ok:true,data:{status:"unknown"}});
  });
  it("canonicalizes plan table order and validates a planned receipt",async()=>{
    const rpc=vi.fn().mockResolvedValue({data:{...envelope,operation:"plan",payload:{tournament_id:"tour",target_max_seats:9,game_table_ids:["a","b"]},result:{...envelope.result,status:"planned"}},error:null});
    const client=createFloorTableControlV3Client(rpc,{enabled:true,redrawSeatLockEnabled:true});
    expect(await client.getRedrawIntent({...intent,operation:"plan",targetMaxSeats:9,gameTableIds:["B","A"]})).toMatchObject({ok:true,data:{status:"found",operation:"plan",plan:{status:"planned"}}});
    expect(rpc.mock.calls[0][1].p_payload.game_table_ids).toEqual(["a","b"]);
  });
  it.each([false,true])("preserves confirmed Continue clock state %s",async(clockResumed)=>{
    const rpc=vi.fn().mockResolvedValue({data:{...envelope,operation:"continue",payload:{batch_id:"batch",expected_redraw_revision:1},result:{ok:true,batch_id:"batch",redraw_revision:2,clock_resumed:clockResumed}},error:null});
    const client=createFloorTableControlV3Client(rpc,{enabled:true,redrawSeatLockEnabled:true});
    expect(await client.getRedrawIntent({...intent,operation:"continue",expectedRedrawRevision:1})).toEqual({ok:true,data:{status:"found",operation:"continue",clockResumed}});
  });
  it("does not fetch while the required UI contract is disabled",async()=>{
    const rpc=vi.fn();const client=createFloorTableControlV3Client(rpc,{enabled:true,redrawSeatLockEnabled:false});
    expect(await client.getRedrawIntent(intent)).toEqual({ok:false,error:"FLOOR_REDRAW_SEAT_LOCK_V1_DISABLED"});
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("deferred move cancellation terminal outcomes", () => {
  it.each(["transport", "throw"])("keeps the cancellation outcome unknown after %s failure without retrying", async (kind) => {
    const rpc = kind === "throw"
      ? vi.fn().mockRejectedValue(new Error("connection lost after commit"))
      : vi.fn().mockResolvedValue({ data: null, error: { message: "service unavailable" } });
    const client = createFloorTableControlV3Client(rpc, { enabled: true, deferredTrackerMoveEnabled: true });
    expect(await client.cancelPendingTrackerMove("pending-a")).toEqual({ ok: false, error: "V3_CANCEL_PENDING_MOVE_OUTCOME_UNKNOWN" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("preserves an explicit server business rejection", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: false, error: "actor_not_allowed" }, error: null });
    const client = createFloorTableControlV3Client(rpc, { enabled: true, deferredTrackerMoveEnabled: true });
    expect(await client.cancelPendingTrackerMove("pending-a")).toEqual({ ok: false, error: "actor_not_allowed" });
  });
  it.each(["cancelled", "applied", "stale"])("retains the server %s outcome", async (status) => {
    const data = { ok: true, status, already_resolved: status !== "cancelled" };
    const rpc = vi.fn().mockResolvedValue({ data, error: null });
    const client = createFloorTableControlV3Client(rpc, { enabled: true, deferredTrackerMoveEnabled: true });
    expect(await client.cancelPendingTrackerMove("pending-a")).toEqual({ ok: true, data });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("floor_cancel_pending_tracker_move_v1", { p_pending_move_id: "pending-a" });
  });
  it.each([undefined, null, "pending", "unknown", 1])("does not accept unknown successful cancellation status %s", async (status) => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true, status }, error: null });
    const client = createFloorTableControlV3Client(rpc, { enabled: true, deferredTrackerMoveEnabled: true });
    expect(await client.cancelPendingTrackerMove("pending-a")).toEqual({ ok: false, error: "V3_CANCEL_PENDING_MOVE_RESPONSE_MALFORMED" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe("manual participant exact-session transport", () => {
  const intent = { actorId: "actor-a", tournamentId: "tour-a", tableId: "tt-a", sessionId: "session-a",
    name: "TEST One", seat: 1, revision: 4, epoch: 2, requestId: "request-a" };
  it("sends the full tuple and preserves the terminal rejection envelope", async () => {
    const rejection = { ok: false, error: "seat_locked", actor_id: "actor-a", request_id: "request-a", payload: {} };
    const rpc = vi.fn().mockResolvedValue({ data: rejection, error: null });
    expect(await clientFrom(rpc).addManualPlayer(intent)).toEqual({ ok: true, data: rejection });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("floor_add_manual_player_v1", {
      p_tournament_id: "tour-a", p_player_name: "TEST One", p_tournament_table_id: "tt-a", p_seat_number: 1,
      p_table_session_id: "session-a", p_expected_revision: 4, p_expected_control_epoch: 2,
      p_request_id: "request-a", p_expected_actor_id: "actor-a",
    });
    rpc.mockClear(); await clientFrom(rpc).getManualPlayerReceipt(intent);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("get_floor_manual_player_receipt_v1", {
      p_tournament_id: "tour-a", p_request_id: "request-a", p_expected_actor_id: "actor-a",
    });
  });
  it("does not fall back to the legacy RPC on network failure or when V3 is OFF", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: "Failed to fetch" } });
    expect((await clientFrom(rpc).addManualPlayer(intent)).ok).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockClear(); await clientFrom(rpc, false).addManualPlayer(intent); expect(rpc).not.toHaveBeenCalled();
  });
});

describe("numbered physical asset declaration", () => {
  const args = { actorId: "actor-a", clubId: "club-a", tableNumber: 21, requestId: "request-a" };
  const asset = { ok: true, game_table_id: "asset-a", club_id: "club-a", table_number: 21,
    status: "inactive", operational_status: "available", actor_id: "actor-a" };
  it("sends explicit club/number/key and actor fence, then validates the inactive asset", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: asset, error: null });
    expect(await clientFrom(rpc).declarePhysicalTable(args)).toEqual({ ok: true, data: asset });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("declare_club_physical_table_v1", {
      p_club_id: "club-a", p_table_number: 21, p_request_id: "request-a", p_expected_actor_id: "actor-a",
    });
  });
  it.each([{ club_id: "club-b" }, { table_number: 22 }, { status: "active" },
    { operational_status: "maintenance" }, { game_table_id: "" }, { actor_id: "actor-b" }])("rejects mismatched asset %j", async (patch) => {
    const rpc = vi.fn().mockResolvedValue({ data: { ...asset, ...patch }, error: null });
    expect(await clientFrom(rpc).declarePhysicalTable(args))
      .toEqual({ ok: false, error: "PHYSICAL_ASSET_RESPONSE_MALFORMED" });
  });
  it.each([["PGRST202", "PHYSICAL_ASSET_RPC_UNAVAILABLE"], ["42501", "actor_not_allowed"],
    ["503", "PHYSICAL_ASSET_OUTCOME_UNKNOWN"]])("classifies transport %s without inventing success", async (code, error) => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code } });
    expect(await clientFrom(rpc).declarePhysicalTable(args)).toEqual({ ok: false, error });
  });
  it("keeps explicit server rejection and makes no call while V3 is OFF", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: false, error: "table_number_taken" }, error: null });
    expect(await clientFrom(rpc).declarePhysicalTable(args)).toEqual({ ok: false, error: "table_number_taken" });
    rpc.mockClear();
    expect(await clientFrom(rpc, false).declarePhysicalTable(args)).toEqual({ ok: false, error: "FLOOR_TABLE_CONTROL_V3_DISABLED" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("keeps actor A on the wire when the installed SDK resolves a later token B", async () => {
    let releaseToken!: (value: string) => void;
    const token = new Promise<string>(resolve => { releaseToken = resolve; });
    const captured: { authorization: string | null; body: string }[] = [];
    const send = fetchWithAuth("synthetic-anon-key", () => token, async (_input, init) => {
      captured.push({ authorization: new Headers(init?.headers).get("Authorization"), body: String(init?.body) });
      return new Response(JSON.stringify({ ok: false, error: "ACTOR_CHANGED" }), { status: 200 });
    });
    const rpc: FloorTableControlV3Rpc = async (name, body) => {
      const response = await send(`https://capture-only.invalid/${name}`, { method: "POST", body: JSON.stringify(body) });
      return { data: await response.json(), error: null };
    };
    const pending = createFloorTableControlV3Client(rpc, { enabled: true }).declarePhysicalTable(args);
    releaseToken("synthetic-token-B");
    expect(await pending).toEqual({ ok: false, error: "ACTOR_CHANGED" });
    expect(captured).toHaveLength(1);
    expect(captured[0].authorization).toBe("Bearer synthetic-token-B");
    expect(JSON.parse(captured[0].body)).toEqual({ p_club_id: "club-a", p_table_number: 21,
      p_request_id: "request-a", p_expected_actor_id: "actor-a" });
    // Capture-only custom fetch makes zero network requests. DB rejection is
    // proven separately in physicalAssetProvision.disposable.sql, not here.
  });
});

describe("manual participation waiting contract", () => {
  const manualWaiting = { entry_id: "entry-manual", player_id: "player-manual", entry_no: 1,
    display_name: "Manual TEST", current_stack: 20000, registration_id: null };
  it("accepts a server-authorized manual entry without inventing registration identity", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null, data: [manualWaiting] });
    expect(await clientFrom(rpc).getSeatableEntries("tour-a")).toEqual({ ok: true, data: [{
      entryId: "entry-manual", playerId: "player-manual", entryNo: 1,
      displayName: "Manual TEST", currentStack: 20000, registrationId: null,
    }] });
  });
  it.each([undefined, "", 7])("rejects malformed optional registration %s", async (registration_id) => {
    const rpc = vi.fn().mockResolvedValue({ error: null, data: [{ ...manualWaiting, registration_id }] });
    expect(await clientFrom(rpc).getSeatableEntries("tour-a"))
      .toEqual({ ok: false, error: "V3_SEATABLE_ENTRY_MALFORMED" });
  });
});

const inventoryRow = {
  game_table_id: "table-5",
  table_number: 5,
  table_name: "Bàn 5",
  operational_status: "available",
  availability_status: "available",
  table_session_id: null,
  session_type: null,
  control_mode: null,
  control_epoch: null,
  revision: null,
  tournament_id: null,
  tournament_table_id: null,
  tournament_table_status: null,
  active_dealer_assignment_id: null,
};

const rosterRow = {
  tournament_id: "tournament-a",
  tournament_table_id: "assignment-a",
  game_table_id: "table-5",
  table_number: 5,
  table_name: "Bàn 5",
  table_session_id: "session-a",
  session_revision: 4,
  control_mode: "manual",
  control_epoch: 1,
  tournament_table_status: "active",
  session_closed_at: null,
  active_dealer_assignment_id: null,
  seats: [{
    seat_number: 1,
    entry_id: "entry-a",
    player_id: "player-a",
    display_name: "Player A",
    entry_no: 1,
    chip_count: 30000,
    is_active: true,
    integrity_status: "valid",
  }],
};

const rosterV4Row = {
  ...rosterRow,
  max_seats: 8,
  seat_locks: [{
    seat_number: 8,
    reason: "Giữ ghế cho vận hành",
    locked_at: "2026-09-15T12:00:00.000Z",
    locked_by: "operator-a",
  }],
};

function clientFrom(handler: ReturnType<typeof vi.fn>, enabled = true, redrawSeatLockEnabled = false) {
  return createFloorTableControlV3Client(handler as unknown as FloorTableControlV3Rpc, { enabled, redrawSeatLockEnabled });
}

describe("floorTableControlV3 browser boundary", () => {
  it("accepts an orphan session as explicit repair data rather than dropping the whole room", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null, data: [{ ...inventoryRow,
      availability_status: "repair_required", table_session_id: "orphan-session", session_type: "tournament",
      tournament_id: "tour-a", control_mode: "manual", control_epoch: 1, revision: 1,
    }] });
    const result = await clientFrom(rpc).getClubTableInventory("club-a");
    expect(result).toEqual({ ok: true, data: [expect.objectContaining({ availabilityStatus: "repair_required", tournamentTableId: null })] });
  });
  it("sends exact session, epoch and revision when requesting a mode change", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null, data: { ok: true, outcome: "pending" } });
    await clientFrom(rpc).requestTableControlMode({ tournamentTableId: "table-a", tableSessionId: "session-a", controlMode: "manual", expectedRevision: 4, expectedEpoch: 2, requestId: "request-a" });
    expect(rpc).toHaveBeenCalledWith("floor_request_table_control_mode_v4", {
      p_tournament_table_id: "table-a", p_table_session_id: "session-a", p_control_mode: "manual",
      p_expected_revision: 4, p_expected_epoch: 2, p_request_id: "request-a",
    });
  });
  it("shows valid incomplete break rows as blockers instead of malformed data", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null, data: {
      ok: true, complete: false, plan_hash: "hash", source_tournament_table_id: "table-a",
      source_table_number: 1, expected_revision: 4,
      moves: [
        { entry_id: null, player_name: "Legacy", source_seat_number: 1, destination_tournament_table_id: null },
        { entry_id: "entry-b", player_name: "Waiting", source_seat_number: 2, destination_tournament_table_id: null },
      ],
    } });
    const result = await clientFrom(rpc, true, true).planBreakTable({ tournamentTableId: "table-a", expectedRevision: 4, drawMode: "fill_lowest_table" });
    expect(result).toEqual({ ok: true, data: expect.objectContaining({ complete: false, moves: [], blockers: [
      { playerName: "Legacy", sourceSeatNumber: 1, reason: "missing_entry" },
      { playerName: "Waiting", sourceSeatNumber: 2, reason: "no_destination" },
    ] }) });
  });

  it("rejects a complete break plan containing unresolved identities", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null, data: {
      ok: true, complete: true, plan_hash: "hash", source_tournament_table_id: "table-a",
      source_table_number: 1, expected_revision: 4,
      moves: [{ entry_id: null, player_name: "Legacy", source_seat_number: 1, destination_tournament_table_id: null }],
    } });
    await expect(clientFrom(rpc, true, true).planBreakTable({ tournamentTableId: "table-a", expectedRevision: 4, drawMode: "fill_lowest_table" }))
      .resolves.toEqual({ ok: false, error: "V3_BREAK_PLAN_MALFORMED" });
  });
  it("fails closed without any RPC while V3 is OFF", async () => {
    const rpc = vi.fn();
    const client = clientFrom(rpc, false);

    const result = await client.openTournamentTable({
      tournamentId: "tournament-a",
      gameTableId: "table-5",
      controlMode: "manual",
      requestId: "request-a",
    });

    expect(result).toEqual({ ok: false, error: "FLOOR_TABLE_CONTROL_V3_DISABLED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("uses the fixed V3 inventory RPC and rejects duplicate physical inventory", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [inventoryRow, { ...inventoryRow, game_table_id: "table-5-duplicate" }], error: null });
    const client = clientFrom(rpc);

    await expect(client.getClubTableInventory("club-a")).resolves.toEqual({
      ok: false,
      error: "V3_INVENTORY_DUPLICATE_PHYSICAL_TABLE",
    });
    expect(rpc).toHaveBeenCalledWith("get_club_table_inventory", { p_club_id: "club-a" });
  });

  it("rejects malformed inventory rather than guessing an active table session", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ ...inventoryRow, availability_status: "in_use", table_session_id: null }], error: null });
    const client = clientFrom(rpc);

    await expect(client.getClubTableInventory("club-a")).resolves.toEqual({
      ok: false,
      error: "V3_INVENTORY_ROW_INCONSISTENT",
    });
  });

  it("quarantines every unnumbered inactive inventory row without hiding it", async () => {
    const dormant = { ...inventoryRow, game_table_id: "df74d2ca-f319-497b-8c7a-23eb39ff0cee", table_name: "Bàn TEST 1", table_number: null,
      operational_status: null, availability_status: "preflight_required" };
    const rpc = vi.fn().mockResolvedValue({ data: [dormant, inventoryRow], error: null });
    const client = clientFrom(rpc);

    await expect(client.getClubTableInventory("club-a")).resolves.toEqual({
      ok: true,
      data: [
        expect.objectContaining({ gameTableId: dormant.game_table_id, tableNumber: null, availabilityStatus: "preflight_required" }),
        expect.objectContaining({ gameTableId: "table-5", tableNumber: 5 }),
      ],
    });

    rpc.mockResolvedValue({ data: [{ ...dormant, table_session_id: "active-session", availability_status: "in_use" }], error: null });
    await expect(client.getClubTableInventory("club-a")).resolves.toEqual({
      ok: false,
      error: "V3_INVENTORY_ROW_INCONSISTENT",
    });

    rpc.mockResolvedValue({ data: [{ ...dormant, game_table_id: "another-unnumbered-table" }], error: null });
    await expect(client.getClubTableInventory("club-a")).resolves.toMatchObject({ ok: true, data: [expect.objectContaining({ tableNumber: null })] });

    rpc.mockResolvedValue({ data: [dormant, { ...dormant, game_table_id: "another-unnumbered-table" }], error: null });
    await expect(client.getClubTableInventory("club-a")).resolves.toMatchObject({ ok: true, data: [
      expect.objectContaining({ tableNumber: null }), expect.objectContaining({ tableNumber: null }),
    ] });

    rpc.mockResolvedValue({ data: [{ ...dormant, operational_status: "disabled", availability_status: "disabled" }], error: null });
    await expect(client.getClubTableInventory("club-a")).resolves.toMatchObject({ ok: true, data: [
      expect.objectContaining({ tableNumber: null, availabilityStatus: "disabled" }),
    ] });

    rpc.mockResolvedValue({ data: [{ ...dormant, operational_status: "available", availability_status: "available" }], error: null });
    await expect(client.getClubTableInventory("club-a")).resolves.toEqual({ ok: false, error: "V3_INVENTORY_ROW_INCONSISTENT" });
  });

  it("sends a caller-provided idempotency receipt when opening a physical table", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true, table_session_id: "session-a" }, error: null });
    const client = clientFrom(rpc);

    await expect(client.openTournamentTable({
      tournamentId: "tournament-a",
      gameTableId: "table-5",
      controlMode: "tracker",
      requestId: "request-a",
    })).resolves.toMatchObject({ ok: true });
    expect(rpc).toHaveBeenCalledWith("floor_open_tournament_table_v3", {
      p_tournament_id: "tournament-a",
      p_game_table_id: "table-5",
      p_control_mode: "tracker",
      p_request_id: "request-a",
    });
  });

  it("sends the complete stale-state fence for Free Sit", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true, waiting_status: "registered" }, error: null });
    const client = clientFrom(rpc);

    await expect(client.freeSitPlayer({
      entryId: "entry-a",
      expectedRevision: 4,
      expectedControlEpoch: 2,
      expectedChipCount: 62500,
      requestId: "request-free-sit",
      reason: "floor_v3_operator_free_sit",
    })).resolves.toMatchObject({ ok: true });
    expect(rpc).toHaveBeenCalledWith("floor_free_sit_player_v1", {
      p_entry_id: "entry-a",
      p_expected_revision: 4,
      p_expected_control_epoch: 2,
      p_expected_chip_count: 62500,
      p_request_id: "request-free-sit",
      p_reason: "floor_v3_operator_free_sit",
    });
  });

  it("requires the Tracker fencing tuple instead of only a table id", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    const client = clientFrom(rpc);

    await client.validateTrackerContext({
      tournamentId: "tournament-a",
      tournamentTableId: "assignment-a",
      tableSessionId: "session-a",
      controlEpoch: 3,
    });
    expect(rpc).toHaveBeenCalledWith("validate_tracker_table_writer_context_v3", {
      p_tournament_id: "tournament-a",
      p_tournament_table_id: "assignment-a",
      p_table_session_id: "session-a",
      p_control_epoch: 3,
    });
  });

  it("uses the fixed canonical roster RPC and rejects duplicate active seats", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ ...rosterRow, seats: [rosterRow.seats[0], { ...rosterRow.seats[0], entry_id: "entry-b" }] }],
      error: null,
    });
    const client = clientFrom(rpc);

    await expect(client.getTournamentTableRoster("tournament-a")).resolves.toEqual({
      ok: false,
      error: "V3_ROSTER_SEAT_DUPLICATE",
    });
    expect(rpc).toHaveBeenCalledWith("get_floor_tournament_table_roster_v3", { p_tournament_id: "tournament-a" });
  });

  it("fails closed for a mixed-session roster row", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ ...rosterRow, session_closed_at: "2026-08-27T00:00:00.000Z" }],
      error: null,
    });
    const client = clientFrom(rpc);

    await expect(client.getTournamentTableRoster("tournament-a")).resolves.toEqual({
      ok: false,
      error: "V3_ROSTER_ROW_MALFORMED",
    });
  });

  it("uses the tournament-scoped inventory contract for table pickers", async () => {
    const scopedRow = {
      game_table_id: "table-6",
      table_number: 6,
      table_name: "Bàn 6",
      operational_status: "available",
      availability_status: "available",
      table_session_id: null,
      control_mode: null,
      control_epoch: null,
      revision: null,
      tournament_table_id: null,
      max_seats: null,
    };
    const rpc = vi.fn().mockResolvedValue({ data: [scopedRow], error: null });
    const client = clientFrom(rpc, true, true);

    await expect(client.getTournamentTableInventory("tournament-a")).resolves.toMatchObject({ ok: true });
    expect(rpc).toHaveBeenCalledWith("get_floor_tournament_table_inventory_v1", { p_tournament_id: "tournament-a" });
  });

  it("keeps unnumbered tables visible as preflight-only in tournament inventory", async () => {
    const dormant = {
      game_table_id: "df74d2ca-f319-497b-8c7a-23eb39ff0cee", table_number: null, table_name: "Bàn TEST 1",
      operational_status: null, availability_status: "preflight_required",
      table_session_id: null, control_mode: null, control_epoch: null,
      revision: null, tournament_table_id: null, max_seats: null,
    };
    const rpc = vi.fn().mockResolvedValue({ data: [dormant], error: null });
    const client = clientFrom(rpc, true, true);
    await expect(client.getTournamentTableInventory("tournament-a")).resolves.toMatchObject({
      ok: true, data: [expect.objectContaining({ tableNumber: null, availabilityStatus: "preflight_required" })],
    });

    rpc.mockResolvedValue({ data: [{ ...dormant, table_session_id: "active-session", availability_status: "current_tournament" }], error: null });
    await expect(client.getTournamentTableInventory("tournament-a")).resolves.toEqual({
      ok: false,
      error: "V3_TOURNAMENT_INVENTORY_ROW_INCONSISTENT",
    });
  });

  it("parses an 8-max roster with an empty locked seat", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [rosterV4Row], error: null });
    const client = clientFrom(rpc, true, true);

    await expect(client.getTournamentTableRoster("tournament-a")).resolves.toEqual({
      ok: true,
      data: [expect.objectContaining({ maxSeats: 8, seatLocks: [expect.objectContaining({ seatNumber: 8 })] })],
    });
    expect(rpc).toHaveBeenCalledWith("get_floor_tournament_table_roster_v6", { p_tournament_id: "tournament-a" });
  });

  it("routes seat assignment and table lifecycle writes through the lock-aware contracts", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    const client = clientFrom(rpc, true, true);

    await client.assignEntryToSeat({
      entryId: "entry-a",
      tournamentTableId: "assignment-a",
      seatNumber: 3,
      expectedRevision: 4,
      requestId: "request-seat",
    });
    await client.breakTournamentTable({
      tournamentTableId: "assignment-a",
      expectedRevision: 4,
      requestId: "request-break",
      drawMode: "fill_lowest_table",
      planHash: "plan-hash-a",
    });
    await client.closeTournamentTable({
      tournamentTableId: "assignment-a",
      expectedRevision: 4,
      requestId: "request-close",
    });

    expect(rpc).toHaveBeenNthCalledWith(1, "floor_assign_entry_to_seat_v4", expect.any(Object));
    expect(rpc).toHaveBeenNthCalledWith(2, "floor_break_table_v5", expect.objectContaining({ p_plan_hash: "plan-hash-a" }));
    expect(rpc).toHaveBeenNthCalledWith(3, "close_tournament_table_v4", expect.any(Object));
  });

  it("keeps the flag-off break flow on the legacy RPC without a plan hash", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    const client = clientFrom(rpc, true, false);

    await client.breakTournamentTable({
      tournamentTableId: "assignment-a",
      expectedRevision: 4,
      requestId: "request-break-legacy",
      drawMode: "fill_lowest_table",
    });

    expect(rpc).toHaveBeenCalledWith("floor_break_table_v3", {
      p_tournament_table_id: "assignment-a",
      p_expected_revision: 4,
      p_request_id: "request-break-legacy",
      p_draw_mode: "fill_lowest_table",
    });
  });

  it("persists a redraw preview and applies the exact batch id", async () => {
    const planned = {
      ok: true,
      batch_id: "batch-a",
      status: "planned",
      target_max_seats: 8,
      target_table_count: 1,
      player_count: 1,
      moved_count: 1,
      moves: [{
        entry_id: "entry-a",
        player_name: "Player A",
        from_table_number: 5,
        from_seat_number: 1,
        to_table_number: 6,
        to_seat_number: 1,
      }],
    };
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: planned, error: null })
      .mockResolvedValueOnce({ data: { ...planned, status: "applied" }, error: null });
    const client = clientFrom(rpc, true, true);

    const preview = await client.planTournamentRedraw({
      tournamentId: "tournament-a",
      targetMaxSeats: 8,
      gameTableIds: ["table-6"],
      requestId: "request-plan",
    });
    expect(preview).toMatchObject({ ok: true, data: { batchId: "batch-a", status: "planned" } });
    const applied = await client.applyTournamentRedraw({ batchId: "batch-a", requestId: "request-apply" });
    expect(applied).toMatchObject({ ok: true, data: { batchId: "batch-a", status: "applied" } });
    expect(rpc).toHaveBeenLastCalledWith("floor_apply_tournament_redraw_v1", {
      p_batch_id: "batch-a",
      p_request_id: "request-apply",
    });
  });

  it("continues the active immutable batch using its server revision and an idempotency key", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { batch_id: "batch-a", redraw_revision: 1, moves: [] }, error: null })
      .mockResolvedValueOnce({ data: { ok: true, batch_id: "batch-a", redraw_revision: 2, clock_resumed: true }, error: null });
    const client = clientFrom(rpc, true, true);

    const active = await client.getActiveTournamentRedraw("tournament-a");
    expect(active).toEqual({ ok: true, data: { batchId: "batch-a", redrawRevision: 1 } });
    const continued = await client.continueTournamentRedraw({
      batchId: "batch-a",
      expectedRedrawRevision: active.ok ? active.data?.redrawRevision ?? 0 : 0,
      requestId: "continue-request-a",
    });

    expect(continued).toEqual({ ok: true, data: { clockResumed: true } });
    expect(rpc).toHaveBeenNthCalledWith(1, "get_public_tournament_redraw_v1", {
      p_tournament_id: "tournament-a",
    });
    expect(rpc).toHaveBeenNthCalledWith(2, "floor_continue_tournament_redraw_v1", {
      p_batch_id: "batch-a",
      p_expected_redraw_revision: 1,
      p_request_id: "continue-request-a",
    });
  });

  it("makes no RPC when redraw and seat locking are dark", async () => {
    const rpc = vi.fn();
    const client = clientFrom(rpc, true, false);

    await expect(client.setSeatLock({
      tournamentTableId: "assignment-a",
      seatNumber: 2,
      locked: true,
      reason: "hold",
      expectedRevision: 4,
      requestId: "request-lock",
    })).resolves.toEqual({ ok: false, error: "FLOOR_REDRAW_SEAT_LOCK_V1_DISABLED" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("Floor bust session binding", () => {
  const args = { entryId: "entry", tableSessionId: "session-a", expectedRevision: 3,
    expectedControlEpoch: 1, expectedChipCount: 20000, requestId: "request" };

  it("sends the original session and never retries an unscoped bust", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: false, error: "table_session_mismatch" }, error: null });
    const client = createFloorTableControlV3Client(rpc, { enabled: true });
    expect(await client.bustPlayer(args)).toEqual({ ok: false, error: "table_session_mismatch" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("floor_bust_player_v4", {
      p_entry_id: "entry", p_expected_table_session_id: "session-a", p_expected_revision: 3,
      p_expected_control_epoch: 1, p_expected_chip_count: 20000, p_request_id: "request", p_reason: "floor_bust",
    });
  });

  it("requires the original entry and session on the receipt", async () => {
    const rpc = vi.fn();
    const client = createFloorTableControlV3Client(rpc, { enabled: true });
    for (const [entry, session, ok] of [
      ["entry", "session-b", false], ["other", "session-a", false], ["entry", "session-a", true],
    ] as const) {
      rpc.mockResolvedValueOnce({ data: { ok: true, entry_id: entry, table_session_id: session }, error: null });
      expect((await client.bustPlayer(args)).ok).toBe(ok);
    }
  });
});
