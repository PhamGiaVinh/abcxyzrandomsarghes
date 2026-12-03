import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "./__fixtures__/forecastEvaluationNative.json";
import type { ForecastSnapshot } from "./captureTypes";
import type { SeriesEvent } from "./nativeData";
import type { DecisionEventStateResponse } from "./decisionPacketRuntimeTypes";
import { normalizeForecastEvaluationRowsV1 } from "./forecastEvaluationRowsV1";
import { buildForecastInputPayloadV1 } from "./forecastInputV1";
import { prepareRegisteredForecastBaselineV1 } from "./registeredForecastBaselineV1";
import { readRegisteredForecastComparisonV1, registeredComparisonPolicyV1 } from "./registeredForecastComparisonV1";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), pair: vi.fn(), current: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("./forecastEvaluationReadV1", () => ({ readForecastEvaluationV1: mocks.pair }));
vi.mock("./decisionPacketRpc", () => ({ getDecisionEventState: mocks.current }));
const state = fixture.state as unknown as DecisionEventStateResponse, actor = "10000000-0000-4000-8000-000000000001";
const snapshot = () => fixture.snapshot as unknown as ForecastSnapshot;
const read = (s = snapshot(), enabled = true) => readRegisteredForecastComparisonV1(state, s, actor, enabled, new AbortController().signal);
const response = (s = snapshot()) => ({ version: "series-forecast-baseline-read-v1", actorId: actor, clubId: s.club_id,
  eventId: s.event_id, snapshotId: s.id, horizon: s.horizon });
const reply = (data: unknown, error: unknown = null) => mocks.rpc.mockReturnValue({ abortSignal: async () => ({ data, error }) });
beforeEach(async () => { mocks.rpc.mockReset(); mocks.pair.mockResolvedValue(await normalizeForecastEvaluationRowsV1(fixture));
  mocks.current.mockReset(); mocks.current.mockResolvedValue({ ok: true, value: state }); });

async function registered(count: number | null, timing: "ON_TIME" | "LATE_WITHIN_ALLOWED_WINDOW" = "ON_TIME") {
  const s = { ...snapshot() }, event: SeriesEvent = { event_id: s.event_id, clubId: s.club_id, source: "native",
    event_name: "Main Event", event_date: s.target_event_ts, buy_in: 100, fee: 0, serviceFeeAmount: 0,
    gtd: null, prize_pool_actual: null, total_entries: null, unique_entries: null, reentries: null, missingFields: [] };
  const history: SeriesEvent[] = count === null ? [] : [{ ...event, event_id: "past", event_date: "2026-11-01T00:00:00Z",
    outcome_available_at: "2026-11-02T00:00:00Z", total_entries: count }];
  s.forecast_input_payload = buildForecastInputPayloadV1(event, history, {});
  const baseline = await prepareRegisteredForecastBaselineV1({ payload: s.forecast_input_payload, asOfTs: s.as_of_ts,
    issuedAt: s.forecast_issued_at, horizon: "T-0" });
  const data = { ...response(s), status: "registered", baseline, policy: await registeredComparisonPolicyV1(timing), registeredAt: s.created_at };
  return { s, data };
}

describe("exact-snapshot registered comparator read", () => {
  it("matches the pinned native comparison policy hash", async () => {
    expect((await registeredComparisonPolicyV1("ON_TIME")).policyHash).toBe("70a20673709e73cbd2605e5c21b62dc4ac5ea7d57404f16e61326cc826057d99");
  });
  it("does not request a baseline when off or when the pair is not verified", async () => {
    expect(await read(snapshot(), false)).toMatchObject({ ok: true, comparison: { status: "off" } });
    expect(mocks.rpc).not.toHaveBeenCalled(); mocks.pair.mockResolvedValue({ ok: false, reason: "unverified_or_unavailable" });
    expect(await read()).toMatchObject({ ok: false }); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("keeps genuine zero separate from unavailable history", async () => {
    const zero = await registered(0); reply(zero.data);
    expect(await read(zero.s)).toMatchObject({ ok: true, comparison: { status: "pair", estimate: "0", absoluteError: "0", primaryTimingEligible: true } });
    const empty = await registered(null); reply(empty.data);
    expect(await read(empty.s)).toMatchObject({ ok: true, comparison: { status: "missing_history" } });
  });
  it("distinguishes old unregistered and old unqualified policy without retrofitting either", async () => {
    reply({ ...response(), status: "unavailable", reason: "no_registered_baseline" });
    expect(await read()).toMatchObject({ ok: true, comparison: { status: "unavailable" } });
    reply({ ...response(), status: "unqualified", reason: "unverified_horizon_registration" });
    expect(await read()).toMatchObject({ ok: true, comparison: { status: "unqualified" } });
  });
  it("drops the earlier pair on denied, malformed, mismatched or changed-current reads", async () => {
    const v = await registered(5);
    for (const data of [null, { ...v.data, actorId: "other" }, { ...v.data, snapshotId: "other" },
      { ...v.data, policy: { ...v.data.policy, minimumDistinctTargets: 1 } },
      { ...v.data, baseline: { ...v.data.baseline, estimate: 999 } }]) {
      reply(data); expect(await read(v.s)).toMatchObject({ ok: false });
    }
    reply(null, { code: "42501" }); expect(await read(v.s)).toMatchObject({ ok: false });
    reply(v.data); mocks.current.mockResolvedValue({ ok: true, value: { ...state, scoring: { ...state.scoring, candidateActualRevisionId: "newer" } } });
    expect(await read(v.s)).toMatchObject({ ok: false });
  });
  it("reports late pairs descriptively without marking them eligible for the primary cohort", async () => {
    const v = await registered(5, "LATE_WITHIN_ALLOWED_WINDOW"); reply(v.data);
    expect(await read(v.s)).toMatchObject({ ok: true, comparison: { status: "pair", estimate: "5", absoluteError: "5", primaryTimingEligible: false } });
  });
});
