import { expect, it } from "vitest";
import type { SeriesEvent } from "./nativeData";
import { buildProspectiveEngineSnapshotV1 } from "./prospectiveResearchCohortV1";
import { replayForecastInputV1 } from "./forecastInputReplayV1";
const event: SeriesEvent = { event_id: "future", event_name: "Main", event_date: "2026-09-01T12:00:00.000Z", buy_in: 100000, fee: null, serviceFeeAmount: null, gtd: null, prize_pool_actual: null, total_entries: null, unique_entries: null, reentries: null, capacity: null, source: "native", clubId: "club", missingFields: [] };
const history = [1, 2, 3].map((n): SeriesEvent => ({ ...event, event_id: `past-${n}`, event_date: `2026-07-0${n}T12:00:00.000Z`, total_entries: 10 * n, outcome_available_at: `2026-07-0${n}T13:00:00.000Z` }));
const SHA = "b9e75c1e2a89b5b652a85d92d13aab548ae61879";
const capture = () => buildProspectiveEngineSnapshotV1({ event, history, horizon: "T-7", capturedAt: "2026-08-25T12:00:00.000Z", codeSha: SHA, options: { calendarFeatures: true, censoring: true } });
it("saves exact isolated point-in-time inputs with the prospective snapshot", async () => {
  const result = await capture();
  expect(result.ok).toBe(true);
  if (result.ok === false) throw Error(result.reason);
  expect((result.insert as unknown as Record<string, unknown>).forecast_input_payload).toMatchObject({ version: "series-forecast-input-v1", history: history.map(e => ({ event_id: e.event_id, total_entries: e.total_entries })), options: { calendarFeatures: true, censoring: true } });
});

it("replays serialized saved input independently of current history", async () => {
  const result = await capture();
  if (result.ok === false) throw Error(result.reason);
  const saved = JSON.parse(JSON.stringify(result.insert));
  const replay = await replayForecastInputV1(saved, SHA);
  expect(replay.ok).toBe(true);
  if (replay.ok) expect(replay.inputContentHash).toBe(saved.input_content_hash);
});

it("copies inputs rather than freezing or retaining mutable source objects", async () => {
  const source = structuredClone(history);
  const result = await buildProspectiveEngineSnapshotV1({ event, history: source, horizon: "T-7", capturedAt: "2026-08-25T12:00:00.000Z", codeSha: SHA });
  if (result.ok === false) throw Error(result.reason);
  source[0].total_entries = 9999;
  source[0].missingFields.push("late change");
  expect(await replayForecastInputV1(result.insert, SHA)).toMatchObject({ ok: true });
});

it("accepts equivalent PostgREST timestamp offsets and refuses sub-millisecond drift", async () => {
  const result = await capture();
  if (result.ok === false) throw Error(result.reason);
  const row = { ...result.insert, forecast_issued_at: "2026-08-25T19:00:00+07:00", as_of_ts: "2026-08-25T12:00:00.000000+00:00", target_event_ts: "2026-09-01T19:00:00+07:00" };
  expect(await replayForecastInputV1(row, SHA)).toMatchObject({ ok: true });
  expect(await replayForecastInputV1({ ...row, as_of_ts: "2026-08-25T12:00:00.000001Z" }, SHA)).toMatchObject({ ok: false });
});

it("refuses edited history, options, timing or saved outputs", async () => {
  const result = await capture();
  if (result.ok === false) throw Error(result.reason);
  for (const edit of [
    (s: typeof result.insert) => { (s.forecast_input_payload as { history: { total_entries: number }[] }).history[0].total_entries = 9999; },
    (s: Record<string, unknown>) => { s.forecast_base = 9999; },
    (s: Record<string, unknown>) => { s.as_of_ts = "2026-08-26T12:00:00.000Z"; },
    (s: Record<string, unknown>) => { s.input_content_hash = "0".repeat(64); },
    (s: typeof result.insert) => { (s.forecast_input_payload as { options: { censoring: boolean } }).options.censoring = false; },
  ]) {
    const edited = JSON.parse(JSON.stringify(result.insert));
    edit(edited);
    expect(await replayForecastInputV1(edited, SHA)).toMatchObject({ ok: false });
  }
});

it("keeps legacy/manual inputs and different code versions unavailable", async () => {
  const result = await capture();
  if (result.ok === false) throw Error(result.reason);
  expect(await replayForecastInputV1({ ...result.insert, forecast_input_payload: null }, SHA)).toEqual({ ok: false, reason: "input_unavailable" });
  expect(await replayForecastInputV1({ ...result.insert, provenance_kind: "manual" }, SHA)).toEqual({ ok: false, reason: "input_unavailable" });
  expect(await replayForecastInputV1(result.insert, "abcdef1")).toEqual({ ok: false, reason: "code_version_unavailable" });
  expect(await replayForecastInputV1(result.insert, null)).toEqual({ ok: false, reason: "code_version_unavailable" });
});
