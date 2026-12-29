import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SeriesEvent } from "./nativeData";
import { buildForecastInputPayloadV1 } from "./forecastInputV1";
import { readRegisteredForecastIntents } from "./registeredForecastIssueV1";
import { useRegisteredForecastCapture } from "./useRegisteredForecastCapture";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), enabled: true,
  auth: { user: { id: "10000000-0000-4000-8000-000000000001" }, session: { access_token: "fixture-token" }, loading: false } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { get seriesProspectiveResearchCohortV1() { return mocks.enabled; } } }));
const actor = "10000000-0000-4000-8000-000000000001", club = "20000000-0000-4000-8000-000000000001";
const event: SeriesEvent = { event_id: "30000000-0000-4000-8000-000000000001", clubId: club,
  event_name: "Main Event", event_date: "2026-12-10T12:00:00.000Z", source: "native", buy_in: 100,
  fee: 0, serviceFeeAmount: 0, gtd: null, prize_pool_actual: null, total_entries: null,
  unique_entries: null, reentries: null, missingFields: [] };
const snapshot = () => ({ event_id: event.event_id, horizon: "T-1", forecast_base: 120,
  forecast_low: 100, forecast_high: 140, source_label: "engine", forecast_issued_at: "2026-12-09T12:00:00.000Z",
  as_of_ts: "2026-12-09T12:00:00.000Z", target_event_ts: event.event_date,
  forecast_input_payload: buildForecastInputPayloadV1(event, [], {}) });
function proof(args: Record<string, unknown>, status = "issued") {
  return { data: { version: "series-forecast-issue-result-v1", actorId: actor, clubId: club,
    eventId: event.event_id, requestId: args.p_request_id, matchesIntent: true, replayed: true, status,
    snapshotId: "40000000-0000-4000-8000-000000000001", baseline: args.p_baseline,
    policy: { version: "series-baseline-mae-shadow-v1" }, registeredAt: "2026-12-09T12:00:00.001Z" }, error: null };
}
beforeEach(() => {
  vi.restoreAllMocks(); sessionStorage.clear(); mocks.rpc.mockReset(); mocks.enabled = true;
  mocks.auth.user = { id: actor }; mocks.auth.session = { access_token: "fixture-token" }; mocks.auth.loading = false;
});

describe("registered capture boundary", () => {
  it("makes no new RPC or journal access when research is off", async () => {
    mocks.enabled = false;
    const storage = vi.spyOn(Storage.prototype, "getItem"), { result } = renderHook(() => useRegisteredForecastCapture(club, vi.fn()));
    await act(async () => { expect(await result.current.issue(snapshot())).toBe(false); });
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled();
  });
  it("persists before transport, retains unknown ACK across remount, and reads exact proof", async () => {
    mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: () => {
      expect(readRegisteredForecastIntents(actor, club)[0].requestId).toBe(args.p_request_id);
      return Promise.resolve({ data: null, error: { message: "gateway timeout" } });
    } }));
    const reload = vi.fn(), first = renderHook(() => useRegisteredForecastCapture(club, reload));
    await act(async () => { expect(await first.result.current.issue(snapshot())).toBe(false); });
    const saved = readRegisteredForecastIntents(actor, club)[0], originalArgs = mocks.rpc.mock.calls[0][1];
    expect(first.result.current.error).toContain("Chưa xác minh"); first.unmount();
    const second = renderHook(() => useRegisteredForecastCapture(club, reload));
    await waitFor(() => expect(second.result.current.pending).toHaveLength(1));
    mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: async () => proof(args) }));
    await act(async () => { expect(await second.result.current.resolve(saved, "read")).toBe(true); });
    expect(mocks.rpc.mock.calls[1][1]).toEqual({ ...originalArgs, p_action: "read" });
    expect(readRegisteredForecastIntents(actor, club)).toEqual([]); expect(reload).toHaveBeenCalledOnce();
  });
  it("retains not_recorded and allows read/retry/cancel while an error message is visible", async () => {
    mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: async () => proof(args, "not_recorded") }));
    const { result } = renderHook(() => useRegisteredForecastCapture(club, vi.fn()));
    await act(async () => { await result.current.issue(snapshot()); });
    const saved = result.current.pending[0]; expect(saved).toBeDefined();
    await act(async () => { await result.current.resolve(saved, "read"); });
    expect(result.current.pending).toHaveLength(1); expect(mocks.rpc).toHaveBeenCalledTimes(2);
    mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: async () => proof(args, "cancelled") }));
    await act(async () => { await result.current.resolve(saved, "cancel"); });
    expect(mocks.rpc.mock.calls[2][1].p_request_id).toBe(saved.requestId); expect(result.current.pending).toEqual([]);
  });
  it("serializes double-clicks before asynchronous baseline preparation", async () => {
    mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: async () => proof(args) }));
    const { result } = renderHook(() => useRegisteredForecastCapture(club, vi.fn()));
    await act(async () => { const one = result.current.issue(snapshot()), two = result.current.issue(snapshot());
      expect(await two).toBe(false); expect(await one).toBe(true); });
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });
  it("does not display or clear another session's pending result after a session switch", async () => {
    let reply: (value: ReturnType<typeof proof>) => void;
    mocks.rpc.mockImplementation(() => ({ abortSignal: () => new Promise(resolve => { reply = resolve; }) }));
    const reload = vi.fn(), { result, rerender } = renderHook(() => useRegisteredForecastCapture(club, reload));
    let running: Promise<boolean>;
    act(() => { running = result.current.issue(snapshot()); });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledOnce());
    const args = mocks.rpc.mock.calls[0][1]; mocks.auth.user = { id: "10000000-0000-4000-8000-000000000002" };
    mocks.auth.session = { access_token: "other-fixture-token" }; rerender();
    await act(async () => { reply(proof(args)); expect(await running).toBe(false); });
    expect(result.current.pending).toEqual([]); expect(result.current.error).toBe("");
    expect(readRegisteredForecastIntents(actor, club)).toHaveLength(1); expect(reload).not.toHaveBeenCalled();
  });
  it("refuses any transport when durable storage cannot be written", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    const { result } = renderHook(() => useRegisteredForecastCapture(club, vi.fn()));
    await act(async () => { expect(await result.current.issue(snapshot())).toBe(false); });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

it("aborts an in-flight issue on unmount without clearing its recovery intent", async () => {
  let finish!: () => void, signal!: AbortSignal;
  mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: (s: AbortSignal) => {
    signal = s;
    return new Promise(resolve => { finish = () => resolve(proof(args)); });
  } }));
  const reload = vi.fn(), view = renderHook(() => useRegisteredForecastCapture(club, reload));
  let task!: Promise<boolean>;
  act(() => { task = view.result.current.issue(snapshot()); });
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledOnce());
  view.unmount();
  finish();
  expect(await task).toBe(false);
  expect(signal.aborted).toBe(true);
  expect(reload).not.toHaveBeenCalled();
  expect(readRegisteredForecastIntents(actor, club)).toHaveLength(1);
});
