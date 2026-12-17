import { afterEach, expect, it, vi } from "vitest";
import fixture from "./__fixtures__/forecastEvaluationNative.json";
import type { ForecastSnapshot } from "./captureTypes";
import type { DecisionEventStateResponse } from "./decisionPacketRuntimeTypes";
const from = vi.hoisted(() => vi.fn());
const getCurrent = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("./decisionPacketRpc", () => ({ getDecisionEventState: getCurrent }));
import { readForecastEvaluationV1, EVALUATION_ACTUAL_COLUMNS, EVALUATION_PACKET_COLUMNS } from "./forecastEvaluationReadV1";

function prepare(actualError: unknown = null, actualCount = fixture.actualCount) {
  getCurrent.mockResolvedValue({ ok: true, value: fixture.state });
  const traces: { table: string; columns: string; options: unknown; filters: [string, string][] }[] = [];
  from.mockImplementation((table: string) => ({ select: (columns: string, options: unknown) => {
    const trace = { table, columns, options, filters: [] as [string, string][] }; traces.push(trace);
    const result = table === "series_decision_packets_v1" ? { data: fixture.packet, error: null } : { data: fixture.actualRows, error: actualError, count: actualCount };
    const promise = Promise.resolve(result);
    const query = { eq: (column: string, value: string) => { trace.filters.push([column, value]); return query; },
      order: () => query, maybeSingle: () => query, abortSignal: () => query, then: promise.then.bind(promise) };
    return query;
  } }));
  return traces;
}
const state = fixture.state as unknown as DecisionEventStateResponse;
const snapshot = fixture.snapshot as unknown as ForecastSnapshot;
afterEach(() => vi.clearAllMocks());

it("reads only the exact club/event/candidate through owner RLS with exact integer projections", async () => {
  const traces = prepare();
  expect(await readForecastEvaluationV1(state, snapshot, new AbortController().signal)).toMatchObject({ ok: true, evaluation: { evaluationId: fixture.expectedEvaluationId } });
  expect(traces).toHaveLength(2);
  for (const trace of traces) {
    expect(trace.filters).toContainEqual(["club_id", state.event.clubId]);
    expect(trace.filters).toContainEqual(["event_id", state.event.eventId]);
  }
  expect(traces[0].columns).toBe(EVALUATION_PACKET_COLUMNS);
  expect(traces[0].filters).toContainEqual(["id", state.scoring.candidatePacketId]);
  expect(traces[1].columns).toBe(EVALUATION_ACTUAL_COLUMNS);
  expect(traces[1].columns).toContain("prize_pool_amount_minor::text");
  expect(traces[1].options).toEqual({ count: "exact" });
});
it("fails closed on permission loss or truncated graph", async () => {
  prepare({ message: "permission denied" });
  expect(await readForecastEvaluationV1(state, snapshot, new AbortController().signal)).toMatchObject({ ok: false });
  prepare(null, fixture.actualCount + 1);
  expect(await readForecastEvaluationV1(state, snapshot, new AbortController().signal)).toMatchObject({ ok: false });
});
it("does not read blocked or foreign snapshot inputs", async () => {
  prepare();
  expect(await readForecastEvaluationV1({ ...state, scoring: { ...state.scoring, eligibility: "blocked" } }, snapshot, new AbortController().signal)).toMatchObject({ ok: false });
  expect(await readForecastEvaluationV1(state, { ...snapshot, club_id: "foreign" }, new AbortController().signal)).toMatchObject({ ok: false });
  expect(from).not.toHaveBeenCalled();
});
it("refuses a successor packet or changed server eligibility after the row reads", async () => {
  prepare();
  getCurrent.mockResolvedValue({ ok: true, value: { ...state, scoring: { ...state.scoring, candidatePacketId: "new-successor" } } });
  expect(await readForecastEvaluationV1(state, snapshot, new AbortController().signal)).toMatchObject({ ok: false });
  prepare();
  getCurrent.mockResolvedValue({ ok: true, value: { ...state, scoring: { ...state.scoring, eligibility: "blocked" } } });
  expect(await readForecastEvaluationV1(state, snapshot, new AbortController().signal)).toMatchObject({ ok: false });
});
