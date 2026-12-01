import { describe, expect, it, vi } from "vitest";
import { createFloorTableControlV3Client } from "./floorTableControlV3";

const intent = { actorId: "floor", tournamentId: "tour", tableSessionId: "session", entryId: "entry",
  expectedRevision: 4, expectedControlEpoch: 2, expectedChipCount: 20000, requestId: "request", reason: "floor_v3_operator_bust" };
const receipt = { ok: true, entry_id: "entry", seat_id: "seat", table_session_id: "session", revision: 5, payout_applied: false, players_remaining: 2 };
const stored = { ok: true, status: "found", actor_id: "floor", tournament_id: "tour", request_id: "request", receipt };
const writePayload = { p_entry_id: "entry", p_expected_revision: 4, p_expected_control_epoch: 2,
  p_expected_chip_count: 20000, p_request_id: "request", p_reason: "floor_v3_operator_bust" };
const readPayload = { p_tournament_id: "tour", p_expected_actor_id: "floor", p_request_id: "request",
  p_expected_table_session_id: "session", p_expected_intent: { entry_id: "entry", expected_revision: 4,
    expected_control_epoch: 2, expected_chip_count: 20000, reason: "floor_v3_operator_bust" } };

describe("Floor bust lost acknowledgement", () => {
  it("recovers the exact stored receipt with one read and no second write", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: null, error: { message: "HTTP503" } })
      .mockResolvedValueOnce({ data: stored, error: null });
    expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent)).toEqual({ ok: true, data: receipt });
    expect(rpc.mock.calls).toEqual([["floor_bust_player_v3", writePayload], ["get_floor_bust_receipt_v1", readPayload]]);
  });
  it("also reads back after a thrown transport failure", async () => {
    const rpc = vi.fn().mockRejectedValueOnce(new Error("connection lost")).mockResolvedValueOnce({ data: stored, error: null });
    expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent)).toEqual({ ok: true, data: receipt });
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it.each([{ data: { ok: true, status: "not_found" }, error: null }, { data: null, error: { message: "reader unavailable" } }])("keeps an unresolved write uncertain without repeating it", async read => {
      const rpc = vi.fn().mockResolvedValueOnce({ data: null, error: { message: "lost" } }).mockResolvedValueOnce(read);
      expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent)).toEqual({ ok: false, error: "V3_BUST_RESULT_UNCONFIRMED" });
      expect(rpc.mock.calls.map(call => call[0])).toEqual(["floor_bust_player_v3", "get_floor_bust_receipt_v1"]);
    });
  it.each([{ actor_id: "other" }, { tournament_id: "other" }, { request_id: "other" }])("rejects a foreign readback envelope %j", async patch => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: null, error: {} }).mockResolvedValueOnce({ data: { ...stored, ...patch }, error: null });
    expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent)).toEqual({ ok: false, error: "V3_BUST_RECEIPT_UNVERIFIED" });
  });
  it.each([{ entry_id: "other" }, { table_session_id: "other" }, { payout_applied: true }, { revision: 4 }, { seat_id: null }])("does not acknowledge a malformed initial receipt %j", async patch => {
      const rpc = vi.fn().mockResolvedValue({ data: { ...receipt, ...patch }, error: null });
      expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent)).toEqual({ ok: false, error: "V3_BUST_RECEIPT_UNVERIFIED" });
      expect(rpc).toHaveBeenCalledTimes(1);
    });
  it("preserves a definitive server rejection without looking up another outcome", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: false, error: "STALE_STATE" }, error: null });
    expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent)).toEqual({ ok: false, error: "STALE_STATE" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("keeps the original identity and payload while waiting for the write", async () => {
    let finish!: (value: { data: null; error: { message: string } }) => void;
    const rpc = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ data: stored, error: null });
    const mutable = { ...intent }; const pending = createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(mutable);
    mutable.actorId = "changed"; mutable.requestId = "changed"; mutable.entryId = "changed"; mutable.expectedRevision = 100;
    finish({ data: null, error: { message: "lost" } });
    expect(await pending).toEqual({ ok: true, data: receipt });expect(rpc.mock.calls[1]).toEqual(["get_floor_bust_receipt_v1", readPayload]);
  });
  it("performs neither read nor write while the existing operation flag is off", async () => {
    const rpc = vi.fn();expect(await createFloorTableControlV3Client(rpc, { enabled: false }).bustPlayer(intent))
      .toEqual({ ok: false, error: "FLOOR_TABLE_CONTROL_V3_DISABLED" });expect(rpc).not.toHaveBeenCalled();
  });
  it("bounds a stalled recovery read and aborts it without sending another write", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const pendingRead = new Promise<{ data: unknown; error: unknown | null }>(() => {});
      const never = Object.assign(pendingRead, {
        abortSignal: vi.fn((value: AbortSignal) => { signal = value; return pendingRead; }),
      });
      const rpc = vi.fn().mockResolvedValueOnce({ data: null, error: { message: "lost" } }).mockReturnValueOnce(never);
      const pending = createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer(intent);
      await vi.advanceTimersByTimeAsync(8000);
      expect(await pending).toEqual({ ok: false, error: "V3_BUST_RESULT_UNCONFIRMED" });
      expect(signal?.aborted).toBe(true);expect(rpc.mock.calls.map(call => call[0])).toEqual(["floor_bust_player_v3", "get_floor_bust_receipt_v1"]);
    } finally { vi.useRealTimers(); }
  });
  it("does not send a bust without the captured operator identity", async () => {
    const rpc = vi.fn();expect(await createFloorTableControlV3Client(rpc, { enabled: true }).bustPlayer({ ...intent, actorId: "" }))
      .toEqual({ ok: false, error: "V3_BUST_CONTEXT_REQUIRED" });expect(rpc).not.toHaveBeenCalled();
  });
});
