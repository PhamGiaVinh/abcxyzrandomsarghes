import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "./__fixtures__/forecastEvaluationNative.json";
import type { ForecastSnapshot } from "./captureTypes";
import type { SeriesEvent } from "./nativeData";
import { buildForecastInputPayloadV1 } from "./forecastInputV1";
import { prepareRegisteredForecastBaselineV1 } from "./registeredForecastBaselineV1";
import { registeredComparisonPolicyV1 } from "./registeredForecastComparisonV1";
import { normalizeForecastEvaluationRowsV1 } from "./forecastEvaluationRowsV1";
import { readRegisteredForecastCohortV1, readRegisteredCohortSourceTokenV1 } from "./registeredForecastCohortReadV1";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), user: vi.fn(), current: vi.fn(), pair: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc, auth: { getUser: mocks.user } } }));
vi.mock("./decisionPacketRpc", () => ({ getDecisionEventState: mocks.current }));
vi.mock("./forecastEvaluationReadV1", () => ({ readForecastEvaluationV1: mocks.pair }));
const actor = "10000000-0000-4000-8000-000000000001", club = fixture.snapshot.club_id;
let store: Record<string, Record<string, unknown>[]>;
let truncate = false, changeOnGetter = false;
const ranges: { table: string; offset: number }[] = [];
function query(table: string) {
  let columns = "*", head = false, start = 0, end = 199, mode = "list";
  let signal: AbortSignal | null = null;
  const filters: [string, unknown][] = [];
  const chain = { select(c: string, options?: { head?: boolean }) { columns = c; head = !!options?.head; return chain; },
    eq(k: string, v: unknown) { filters.push([k, v]); return chain; }, order() { return chain; },
    range(a: number, b: number) { start = a; end = b; ranges.push({ table, offset: a }); return chain; },
    maybeSingle() { mode = "one"; return chain; }, single() { mode = "one"; return chain; },
    abortSignal(value: AbortSignal) { signal = value; return chain; },
    then(resolve, reject) { return execute().then(resolve, reject); } };
  async function execute() {
      if (signal?.aborted) return { error: { message: "aborted" }, data: null, count: null };
      const all = (store[table] ?? []).filter(row => filters.every(([k, v]) => row[k] === v));
      const selected = all.slice(start, end + 1).map(row => columns === "*" ? row : Object.fromEntries(columns.split(",").map(k => [k, row[k] ?? null])));
      if (truncate && table === "series_forecast_snapshots" && !head) selected.pop();
      return { data: head ? null : mode === "one" ? selected[0] ?? null : selected, error: null, count: all.length };
    }
  return chain;
}
async function setupSnapshots(n: number, registered = true) {
  const source = { ...fixture.snapshot } as unknown as ForecastSnapshot;
  const event: SeriesEvent = { event_id: source.event_id, clubId: club, source: "native", event_name: "Main Event",
    event_date: source.target_event_ts, buy_in: 100000, fee: 0, serviceFeeAmount: 0, gtd: 0, prize_pool_actual: null,
    total_entries: null, unique_entries: null, reentries: null, missingFields: [] };
  const history: SeriesEvent[] = [{ ...event, event_id: "history", event_date: "2026-11-01T00:00:00Z", outcome_available_at: "2026-11-02T00:00:00Z", total_entries: 0 }];
  const rows = Array.from({ length: n }, (_, index) => ({ ...source,
    id: index === 0 ? source.id : `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    created_at: new Date(Date.parse(source.created_at) + index).toISOString(), forecast_input_payload: buildForecastInputPayloadV1(event, history, {}) }));
  store.series_forecast_snapshots = rows as unknown as Record<string, unknown>[];
  store.tournaments = [{ id: source.event_id, club_id: club, status: "completed", start_time: source.target_event_ts, updated_at: source.created_at }];
  mocks.rpc.mockImplementation((_fn, args) => ({ abortSignal: async () => {
    if (changeOnGetter) { changeOnGetter = false; store.tournaments[0] = { ...store.tournaments[0], updated_at: "2027-01-01T00:00:00Z" }; }
    const row = rows.find(s => s.id === args.p_snapshot_id)!;
    return { error: null, data: { version: "series-forecast-baseline-read-v1", actorId: actor, clubId: club,
      snapshotId: row.id, eventId: row.event_id, horizon: row.horizon,
      ...(registered ? { status: "registered", registeredAt: row.created_at, policy: await registeredComparisonPolicyV1("ON_TIME"),
        baseline: await prepareRegisteredForecastBaselineV1({ payload: row.forecast_input_payload, asOfTs: row.as_of_ts, issuedAt: row.forecast_issued_at, horizon: "T-0" }) }
        : { status: "unavailable", reason: "no_registered_baseline" }) } };
  } }));
  return rows;
}
beforeEach(async () => {
  mocks.from.mockReset(); mocks.rpc.mockReset(); mocks.user.mockReset(); mocks.current.mockReset(); mocks.pair.mockReset();
  ranges.length = 0; truncate = false; changeOnGetter = false;
  store = { clubs: [{ id: club, owner_id: actor }], series_decision_packets_v1: [], series_event_actual_revisions_v1: [], tournaments: [], series_forecast_snapshots: [] };
  mocks.from.mockImplementation(query); mocks.user.mockResolvedValue({ data: { user: { id: actor } }, error: null });
  mocks.current.mockResolvedValue({ ok: true, value: fixture.state }); mocks.pair.mockResolvedValue(await normalizeForecastEvaluationRowsV1(fixture));
});
const read = (enabled = true) => readRegisteredForecastCohortV1(club, actor, enabled, new AbortController().signal);

describe("complete owner cohort read", () => {
  it("does nothing when OFF and refuses an actor/session mismatch even for an empty club", async () => {
    expect(await read(false)).toEqual({ ok: false, reason: "disabled" }); expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.user).not.toHaveBeenCalled();
    mocks.user.mockResolvedValue({ data: { user: { id: "other" } }, error: null });
    expect(await read()).toMatchObject({ ok: false }); expect(mocks.from).not.toHaveBeenCalled();
  });
  it("reads all pages and keeps201 old unregistered snapshots visible in the accounting", async () => {
    await setupSnapshots(201, false); const r = await read();
    expect(r).toMatchObject({ ok: true, report: { snapshotRows: 201, selectedForecasts: 0, pairedPredictions: 0 } });
    expect(ranges.filter(x => x.table === "series_forecast_snapshots").map(x => x.offset)).toEqual([0, 200]);
    expect(mocks.rpc).toHaveBeenCalledTimes(201); expect(mocks.pair).not.toHaveBeenCalled();
  });
  it("selects the first registration before seeing that a later packet has an available outcome", async () => {
    const rows = await setupSnapshots(2);
    mocks.current.mockResolvedValue({ ok: true, value: { ...fixture.state, decisionPackets: fixture.state.decisionPackets.map(p => ({ ...p, forecastSnapshotId: rows[1].id })) } });
    const r = await read(); expect(r).toMatchObject({ ok: true, report: { snapshotRows: 2, selectedForecasts: 1, pairedPredictions: 0, missingPairs: 1 } });
    expect(mocks.current).toHaveBeenCalledOnce(); expect(mocks.pair).not.toHaveBeenCalled();
  });
  it("verifies a selected pair against full saved input and the current pointer", async () => {
    await setupSnapshots(1); const r = await read();
    expect(r).toMatchObject({ ok: true, report: { pairedPredictions: 1, distinctTargets: 1, missingPairs: 0 } });
    if (r.ok) expect(r.report.groups[0]).toMatchObject({ model: { mae: { numerator: "1", denominator: 1 } }, baseline: { mae: { numerator: "0", denominator: 1 } } });
    expect(mocks.pair).toHaveBeenCalledOnce();
  });
  it("refuses truncated pages, failed getters or a source changed during grading instead of calling them missing samples", async () => {
    await setupSnapshots(2, false); truncate = true; expect(await read()).toMatchObject({ ok: false });
    truncate = false; mocks.rpc.mockReturnValue({ abortSignal: async () => ({ data: null, error: { code: "42501" } }) }); expect(await read()).toMatchObject({ ok: false });
    await setupSnapshots(1); changeOnGetter = true; expect(await read()).toMatchObject({ ok: false });
  });
  it("changes its source token when an existing draft freezes or a tournament status changes", async () => {
    await setupSnapshots(0); store.series_decision_packets_v1 = [{ id: "packet", event_id: fixture.snapshot.event_id, club_id: club,
      packet_state: "draft", frozen_at: null, content_hash: "a", forecast_snapshot_id: null }];
    const first = await readRegisteredCohortSourceTokenV1(club, actor, new AbortController().signal);
    store.series_decision_packets_v1[0] = { ...store.series_decision_packets_v1[0], packet_state: "frozen", frozen_at: "2026-12-01T00:00:00Z" };
    const frozen = await readRegisteredCohortSourceTokenV1(club, actor, new AbortController().signal); expect(frozen.token).not.toBe(first.token);
    store.tournaments[0] = { ...store.tournaments[0], status: "cancelled" };
    const changed = await readRegisteredCohortSourceTokenV1(club, actor, new AbortController().signal); expect(changed.token).not.toBe(frozen.token);
  });
});
