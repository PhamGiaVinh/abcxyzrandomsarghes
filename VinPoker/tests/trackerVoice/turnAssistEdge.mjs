// Run from VinPoker with node tests/trackerVoice/turnAssistEdge.mjs.
// Exercise the actual Edge handler and poker engine without network access.
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { buildVoiceActionCanonicalRequest, buildVoiceBoardCanonicalRequest } from "../../src/lib/trackerVoice/canonicalRequest.ts";

const bundle = await build({
  entryPoints: ["supabase/functions/tournament-live-update/index.ts"],
  bundle: true, platform: "node", format: "cjs", write: false, external: ["https://*"],
});
const version = "a".repeat(64);
const snapshot = {
  ok: true, hand_id: "h", state_version: version, button_seat: 3, community_cards: [],
  configured_mode: "assist", correction_pending: false, spoken_amount_unit: 1, amount_unit_confirmed: true,
  players: [1, 2, 3].map(n => ({ player_id: "p" + n, seat_number: n, entry_number: 1, starting_stack: 30000 })),
  actions: ["post_sb", "post_bb"].map((action_type, i) => ({
    street: "preflop", player_id: "p" + (i + 1), action_order: i + 1, action_amount: 100 * (i + 1), action_type,
  })),
};
const runtime = {
  ok: true, can_mint_session: true, read_only: false, correction_pending: false,
  active_hand: { hand_id: "h", state_version: version, status: "in_progress" },
  config: { enabled: true, configured_mode: "assist", server_auto_allowed: true,
    spoken_amount_unit: 1, amount_unit_confirmed: true, correction_state: "ready" },
};
const registered = [];
const client = {
  auth: { getUser: async () => ({ data: { user: { id: "tracker" } } }) },
  async rpc(name, input) {
    if (name === "get_tracker_voice_validation_snapshot") return { data: snapshot };
    if (name === "get_tracker_voice_runtime_context") return { data: runtime };
    if (name === "_tracker_voice_register_validated_board_event") return { data: { ok: true } };
    if (name === "_tracker_voice_register_validated_event") {
      registered.push(input.p_normalized_command);
      return { data: { ok: true } };
    }
    throw Error("Unexpected RPC " + name);
  },
};
let handler;
runInNewContext(bundle.outputFiles[0].text, {
  console, Request, Response, crypto, TextEncoder, URL,
  require: name => {
    assert.match(name, /^https:.*supabase-js/);
    return { createClient: () => client };
  },
  Deno: { serve: fn => { handler = fn; }, env: { get: key => key.startsWith("SUPABASE_") ? "fixture" : undefined } },
});
async function send(text, overrides = {}) {
  const voice_request = await buildVoiceActionCanonicalRequest({
    rawTranscript: text, expectedStateVersion: version, expectedWorkflowState: "preflop_action",
    expectedStreet: "preflop", payload: { canonicalAction: "raise", actorPlayerId: "p3",
      entryNumber: 1, seatNumber: 3, street: "preflop", actionAmount: 400, actionOrder: 3 },
  });
  const response = await handler(new Request("https://fixture.invalid", {
    method: "POST", headers: { Authorization: "Bearer fixture" },
    body: JSON.stringify({ tournament_id: "t", tournament_table_id: "tt", hand_id: "h",
      action: "validate_voice_event", expected_state_version: version, execution_mode: "assist",
      final_transcript: text, idempotency_key: "request", trace_id: "trace", turn_assist: true, voice_request, ...overrides }),
  }));
  return response.json();
}
const result = await send("raise 400");
assert.equal(result.data?.turn_assist, true, JSON.stringify(result));
assert.equal(registered[0].current_actor_seat_number, 3);
assert.equal(registered[0].spoken_seat_number, null);
assert.equal(registered[0].seat_source, "turn");
assert.equal((await send("seat four raise 400")).code, "OUT_OF_TURN");
assert.equal((await send("raise 400", { turn_assist: false })).code, "VOICE_SEAT_REQUIRED");
assert.equal((await send("raise 400", { voice_request: {} })).code, "intent_mismatch");
runtime.config.server_auto_allowed = false;
assert.equal((await send("raise 400")).code, "VOICE_TURN_BLOCKED");
assert.equal((await send("raise 400", { action: "record_action", source: "voice", voice_event_id: "event" })).code, "VOICE_TURN_BLOCKED");
assert.equal(registered.length, 1);
runtime.config.server_auto_allowed = true;
// A fresh server snapshot decides chip scale. A tablet cannot set the amount.
const contextual = async (text, actionAmount, extra = {}) => send(text, {
  contextual_wager: true,
  voice_request: await buildVoiceActionCanonicalRequest({
    rawTranscript: text, expectedStateVersion: version, expectedWorkflowState: "preflop_action",
    expectedStreet:"preflop", payload:{canonicalAction:"raise",actorPlayerId:"p3",entryNumber:1,
      seatNumber:3,street:"preflop",actionAmount,actionOrder:3},
  }), ...extra,
});
assert.equal((await contextual("raise 40000",400)).data?.turn_assist,true);
assert.equal(registered.at(-1).heard_total,40000);
assert.equal(registered.at(-1).action_amount,400);
assert.equal((await contextual("seat nine raise 400",400)).data?.turn_assist,true);
assert.equal(registered.at(-1).current_actor_seat_number,3);
assert.equal(registered.at(-1).heard_seat_number,9);
assert.equal(registered.at(-1).spoken_seat_number,null);
assert.equal(registered.at(-1).seat_source,"turn");
assert.equal((await contextual("seat nine raise 400",400,{contextual_wager:false})).code,"OUT_OF_TURN");
assert.equal((await contextual("seat nine raise 400",400,{expected_state_version:"old"})).code,"STALE_STATE_VERSION");
assert.equal((await contextual("seat two raise 400",400)).code,"OUT_OF_TURN");
// Occupied seat can be corrected only by V3 pinned to the actual actor.
snapshot.players[0].seat_number = 4;
assert.equal((await contextual("seat four raise 400",400,{turn_actor_seat:3})).data?.turn_assist,true);
assert.equal(registered.at(-1).heard_seat_number,4);
assert.equal(registered.at(-1).current_actor_seat_number,3);
assert.equal((await contextual("seat four raise 400",400,{turn_actor_seat:4})).code,"OUT_OF_TURN");
assert.equal((await contextual("seat four raise 400",400,{turn_actor_seat:3,expected_state_version:"old"})).code,"STALE_STATE_VERSION");
snapshot.players[0].seat_number = 1;
const acceptedCount = registered.length;
assert.equal((await contextual("raise 40000",500)).code,"intent_mismatch");
assert.equal((await contextual("seat 2 raise 40000",400)).code,"OUT_OF_TURN");
assert.equal((await contextual("raise 40000",400,{expected_state_version:"expired"})).code,"STALE_STATE_VERSION");
assert.ok(!(await contextual("raise 40k",400)).data?.turn_assist);
assert.ok(!(await contextual("raise 40000",400,{contextual_wager:false})).data?.turn_assist);
assert.equal(registered.length,acceptedCount);
snapshot.actions.push({ player_id: "p3", street: "preflop", action_order: 3, action_type: "fold", action_amount: 0 },
  { player_id: "p1", street: "preflop", action_order: 4, action_type: "call", action_amount: 100 },
  { player_id: "p2", street: "preflop", action_order: 5, action_type: "check", action_amount: 0 });
// Physical seat 8 acts first after the flop, just clockwise from the button.
snapshot.players[0].seat_number = 8;
snapshot.players[1].seat_number = 3;
snapshot.players[2].seat_number = 5;
snapshot.button_seat = 5;
const flop = ["Ks", "Qh", "2d"];
const phrase = "flop K bích Q cơ 2 rô";
const boardRequest = await buildVoiceBoardCanonicalRequest({
  rawTranscript: phrase, expectedStateVersion: version, expectedWorkflowState: "enter_flop",
  expectedStreet: "flop", payload: { street: "flop", newCards: flop, cumulativeCards: flop, expectedExistingBoardCount: 0 },
});
const board = await send(phrase, { voice_request: boardRequest });
assert.equal(board.data?.turn_assist, true, JSON.stringify(board));
runtime.config.server_auto_allowed = false;
assert.equal((await send(phrase, { voice_request: boardRequest })).code, "VOICE_TURN_BLOCKED");
assert.equal((await send(phrase, { action: "commit_voice_board", voice_event_id: "board" })).code, "VOICE_TURN_BLOCKED");
runtime.config.server_auto_allowed = true;
for (const [street, cards] of [["flop", ["Ks","Qh","2d"]], ["turn", ["As"]], ["river", ["8s"]]]) {
  if (street !== "flop") {
    const spoken = street === "turn" ? "turn át bích" : "river tám bích";
    const boardEnvelope = await buildVoiceBoardCanonicalRequest({
      rawTranscript: spoken, expectedStateVersion: version, expectedWorkflowState: "enter_" + street,
      expectedStreet: street, payload: { street, newCards: cards,
        cumulativeCards: [...snapshot.community_cards, ...cards], expectedExistingBoardCount: snapshot.community_cards.length },
    });
    const accepted = await send(spoken, { voice_request: boardEnvelope });
    assert.equal(accepted.data?.turn_assist, true, JSON.stringify(accepted));
  }
  snapshot.community_cards.push(...cards);
  // Same transcript, different legal scales as the pot grows. Validate only.
  const spokenBet = "seat eight bet 80000";
  const betEnvelope = await buildVoiceActionCanonicalRequest({
    rawTranscript: spokenBet, expectedStateVersion: version, expectedWorkflowState: street + "_action",
    expectedStreet: street, payload: { canonicalAction: "bet", actorPlayerId: "p1", entryNumber: 1,
      seatNumber: 8, street, actionAmount: street === "flop" ? 800 : 8000, actionOrder: snapshot.actions.length + 1 },
  });
  const scaledBet = await send(spokenBet, {contextual_wager:true, voice_request:betEnvelope});
  assert.equal(scaledBet.data?.turn_assist,true,JSON.stringify(scaledBet));
  assert.equal(registered.at(-1).heard_total,80000);
  assert.equal(registered.at(-1).interpreted_total,street === "flop" ? 800 : 8000);
  if (street==="turn") {
    const text="seat nine bet 40k";
    const request=await buildVoiceActionCanonicalRequest({
      rawTranscript:text,expectedStateVersion:version,expectedWorkflowState:"turn_action",expectedStreet:street,
      payload:{canonicalAction:"bet",actorPlayerId:"p1",entryNumber:1,seatNumber:8,
        street,actionAmount:4000,actionOrder:snapshot.actions.length+1},
    });
    const fixed=await send(text,{contextual_wager:true,voice_request:request});
    assert.equal(fixed.data?.turn_assist,true,JSON.stringify(fixed));
    assert.equal(registered.at(-1).heard_seat_number,9);
    assert.equal(registered.at(-1).heard_total,40000);
    assert.equal(registered.at(-1).interpreted_total,4000);
  }
  const text = "seat eight check";
  const voice_request = await buildVoiceActionCanonicalRequest({
    rawTranscript: text, expectedStateVersion: version, expectedWorkflowState: street + "_action",
    expectedStreet: street, payload: { canonicalAction: "check", actorPlayerId: "p1",
      entryNumber: 1, seatNumber: 8, street, actionAmount: 0, actionOrder: snapshot.actions.length + 1 },
  });
  const check = await send(text, { voice_request });
  assert.equal(check.data?.turn_assist, true, JSON.stringify(check));
  snapshot.actions.push({ player_id: "p1", street, action_order: snapshot.actions.length + 1, action_type: "check", action_amount: 0 });
  if (street === "flop" || street === "river") {
    const bet = "seat 3 bet 1000 chip";
    const betRequest = await buildVoiceActionCanonicalRequest({
      rawTranscript: bet, expectedStateVersion: version, expectedWorkflowState: street + "_action", expectedStreet: street,
      payload: { canonicalAction: "bet", actorPlayerId: "p2", entryNumber: 1, seatNumber: 3,
        street, actionAmount: 1000, actionOrder: snapshot.actions.length + 1 },
    });
    const result = await send(bet, { voice_request: betRequest });
    assert.equal(result.data?.turn_assist, true, JSON.stringify(result));
    snapshot.actions.push({ player_id: "p2", street, action_order: snapshot.actions.length + 1, action_type: "bet", action_amount: 1000 });
    const action = street === "river" ? "fold" : "call";
    const amount = action === "fold" ? 0 : 1000;
    const reply = await buildVoiceActionCanonicalRequest({
      rawTranscript: action, expectedStateVersion: version, expectedWorkflowState: street + "_action", expectedStreet: street,
      payload: { canonicalAction: action, actorPlayerId: "p1", entryNumber: 1, seatNumber: 8,
        street, actionAmount: amount, actionOrder: snapshot.actions.length + 1 },
    });
    const response = await send(action, { voice_request: reply });
    assert.equal(response.data?.turn_assist, true, JSON.stringify(response));
    snapshot.actions.push({ player_id: "p1", street, action_order: snapshot.actions.length + 1, action_type: action, action_amount: amount });
  } else {
    snapshot.actions.push({ player_id: "p2", street, action_order: snapshot.actions.length + 1, action_type: "check", action_amount: 0 });
  }
}
runtime.config.server_auto_allowed = false;
assert.equal((await send("kết thúc ván", { action: "prepare_voice_finish" })).code, "VOICE_TURN_BLOCKED");
console.log("Turn assist Edge checks passed");
