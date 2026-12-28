import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildForecastInputPayloadV1 } from "./forecastInputV1";
import type { SeriesEvent } from "./nativeData";
import { createRegisteredForecastIntent, readRegisteredForecastIntents, saveRegisteredForecastIntent,
  clearVerifiedRegisteredForecastIntent, registeredForecastIntentKey } from "./registeredForecastIssueV1";

const actor = "10000000-0000-4000-8000-000000000001";
const club = "20000000-0000-4000-8000-000000000001";
const event: SeriesEvent = { event_id: "30000000-0000-4000-8000-000000000001", clubId: club,
  event_name: "Main Event", event_date: "2026-12-10T12:00:00.000Z", source: "native", buy_in: 100,
  fee: 0, serviceFeeAmount: 0, gtd: null, prize_pool_actual: null, total_entries: null,
  unique_entries: null, reentries: null, missingFields: [] };
const snapshot = () => ({ event_id: event.event_id, horizon: "T-1", forecast_base: 120,
  forecast_low: 100, forecast_high: 140, source_label: "engine", forecast_issued_at: "2026-12-09T12:00:00.000Z",
  as_of_ts: "2026-12-09T12:00:00.000Z", target_event_ts: event.event_date,
  forecast_input_payload: buildForecastInputPayloadV1(event, [], {}) });
const make = () => createRegisteredForecastIntent(actor, club, snapshot());
const proof = (v: Awaited<ReturnType<typeof make>>, status = "issued") => ({ version: "series-forecast-issue-result-v1",
  actorId: actor, clubId: club, eventId: event.event_id, requestId: v.requestId, matchesIntent: true,
  replayed: true, status, snapshotId: "40000000-0000-4000-8000-000000000001", baseline: v.baseline,
  policy: { version: "series-baseline-mae-shadow-v1", mode: "shadow", automaticPromotion: false,
    policyHash: "a".repeat(64) }, registeredAt: "2026-12-09T12:00:00.001Z" });
beforeEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

describe("registered forecast recovery journal", () => {
  it("copies the complete input before transport and round-trips one caller/club intent", async () => {
    const input = snapshot(), v = await createRegisteredForecastIntent(actor, club, input);
    input.forecast_base = 999;
    expect(v.snapshot.forecast_base).toBe(120);
    saveRegisteredForecastIntent(v);
    expect(readRegisteredForecastIntents(actor, club)).toEqual([v]);
    expect(readRegisteredForecastIntents("other-actor", club)).toEqual([]);
    expect(readRegisteredForecastIntents(actor, "other-club")).toEqual([]);
  });
  it("preserves the original nonce and full payload until proof, even after target expiry", async () => {
    const v = await make(); saveRegisteredForecastIntent(v);
    expect(() => saveRegisteredForecastIntent({ ...v, requestId: crypto.randomUUID() })).toThrow();
    expect(() => saveRegisteredForecastIntent({ ...v, snapshot: { ...v.snapshot, forecast_base: 999 } })).toThrow();
    vi.useFakeTimers(); vi.setSystemTime(new Date("2027-01-01"));
    try { expect(readRegisteredForecastIntents(actor, club)).toEqual([v]); } finally { vi.useRealTimers(); }
  });
  it("retains unknown, mismatched or malformed replies and clears only exact committed proof", async () => {
    const v = await make(); saveRegisteredForecastIntent(v);
    for (const response of [null, proof(v, "not_recorded"), { ...proof(v), matchesIntent: false },
      { ...proof(v), actorId: "other" }, { ...proof(v), requestId: crypto.randomUUID() },
      { ...proof(v), baseline: { ...v.baseline, estimate: 999 } }]) {
      expect(() => clearVerifiedRegisteredForecastIntent(v, response)).toThrow();
      expect(readRegisteredForecastIntents(actor, club)).toEqual([v]);
    }
    clearVerifiedRegisteredForecastIntent(v, proof(v));
    expect(readRegisteredForecastIntents(actor, club)).toEqual([]);
  });
  it("clears a durable cancellation but never clears a newer request", async () => {
    const v = await make(); saveRegisteredForecastIntent(v);
    expect(() => clearVerifiedRegisteredForecastIntent({ ...v, requestId: crypto.randomUUID() }, proof(v, "cancelled"))).toThrow();
    clearVerifiedRegisteredForecastIntent(v, proof(v, "cancelled"));
    expect(readRegisteredForecastIntents(actor, club)).toEqual([]);
  });
  it("fails closed for corrupt scoped storage and a mismatched storage key", async () => {
    const v = await make(), key = registeredForecastIntentKey(v);
    sessionStorage.setItem(key, "{");
    expect(() => readRegisteredForecastIntents(actor, club)).toThrow();
    expect(() => saveRegisteredForecastIntent(v)).toThrow();
    sessionStorage.setItem(key, JSON.stringify({ ...v, clubId: "other-club" }));
    expect(() => readRegisteredForecastIntents(actor, club)).toThrow();
  });
  it("refuses transport preparation when durable storage is silently refused or full", async () => {
    const v = await make();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    expect(() => saveRegisteredForecastIntent(v)).toThrow();
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(() => saveRegisteredForecastIntent(v)).toThrow();
  });
});
