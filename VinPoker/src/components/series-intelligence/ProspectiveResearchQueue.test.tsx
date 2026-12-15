import * as engine from "@/lib/series-intelligence/prospectiveResearchCohortV1";
import { promoteNativeEventActual } from "@/lib/series-intelligence/decisionPacketRpc";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SeriesEvent } from "@/lib/series-intelligence/nativeData";
import type { UseSeriesCapture } from "@/lib/series-intelligence/useSeriesCapture";
import { ProspectiveResearchQueue } from "./ProspectiveResearchQueue";

const mocks = vi.hoisted(() => ({ ready: true, history: { status: "loading" as "loading" | "ready" | "unavailable", result: { events: [] as unknown[] }, reason: null }, issue: vi.fn() }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { seriesProspectiveResearchCohortV1: true, seriesCalendarFeatures: false, seriesCensoring: false } }));
vi.mock("@/lib/series-intelligence/useTrustedForecastHistory", () => ({ useTrustedForecastHistory: () => mocks.history }));
vi.mock("@/lib/series-intelligence/useRegisteredForecastCapture", () => ({ useRegisteredForecastCapture: () => ({ ready: mocks.ready, pending: [], busy: false, error: "", issue: mocks.issue }) }));
vi.mock("@/lib/series-intelligence/decisionPacketRpc", () => ({ promoteNativeEventActual: vi.fn() }));
vi.mock("./RegisteredForecastCohortPanelV1", () => ({ RegisteredForecastCohortPanelV1: () => null }));

const club = "20000000-0000-4000-8000-000000000001";
const target = (): SeriesEvent => ({ event_id: "30000000-0000-4000-8000-000000000001", clubId: club, source: "native",
  event_name: "Loading history TEST", event_date: new Date(Date.now() + 300_000).toISOString(), buy_in: 100000, fee: 0,
  serviceFeeAmount: 0, gtd: 0, prize_pool_actual: null, total_entries: null, unique_entries: null, reentries: null, missingFields: [] });
function props() {
  const event = target();
  const hook = { clubId: club, reload: vi.fn(), events: [{ id: event.event_id, club_id: club, name: event.event_name, start_time: event.event_date, status: "upcoming" }], snapshots: [] } as unknown as UseSeriesCapture;
  return { hook, nativeEvents: [event] };
}
beforeEach(() => { mocks.ready = true; mocks.history.status = "loading"; mocks.history.result.events = []; mocks.issue.mockReset(); mocks.issue.mockResolvedValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("disables both capture buttons until trusted history is verified, then uses registered capture", async () => {
  const p = props(), view = render(<ProspectiveResearchQueue {...p} />);
  expect(screen.getByRole("button", { name: "Ghi ngay" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Ghi các mốc đến hạn/ })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Đang xác minh lịch sử");
  fireEvent.click(screen.getByRole("button", { name: "Ghi ngay" })); expect(mocks.issue).not.toHaveBeenCalled();
  mocks.history.status = "ready";
  mocks.history.result.events = [1, 2].map((n) => ({ ...p.nativeEvents[0], event_id: `past${n}`,
    event_date: new Date(Date.now() - n * 86_400_000).toISOString(), outcome_available_at: new Date(Date.now() - n * 86_400_000 + 1000).toISOString(), total_entries: 100 + n }));
  view.rerender(<ProspectiveResearchQueue {...p} />);
  expect(screen.getByRole("button", { name: "Ghi ngay" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Ghi ngay" }));
  await waitFor(() => expect(mocks.issue).toHaveBeenCalledOnce());
  expect(mocks.issue.mock.calls[0][0]).toMatchObject({ event_id: p.nativeEvents[0].event_id, horizon: "T-0", source_label: "engine" });
});

it("prevents new capture while trusted history is unavailable", () => {
  mocks.history.status = "unavailable"; render(<ProspectiveResearchQueue {...props()} />);
  expect(screen.getByRole("button", { name: "Ghi ngay" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Chưa xác minh được lịch sử");
  expect(within(screen.getByRole("list", { name: "Các mốc nghiên cứu" })).getAllByRole("listitem")).toHaveLength(4);
});

it("reserves the operation before building and discards a result after unmount", async () => {
  mocks.history.status = "ready";
  const p = props(), view = render(<ProspectiveResearchQueue {...p} />);
  let finish!: () => void;
  const build = vi.spyOn(engine, "buildProspectiveEngineSnapshotV1").mockImplementation(() =>
    new Promise(resolve => { finish = () => resolve({ ok: true, insert: {} } as never); }));
  const button = screen.getByRole("button", { name: "Ghi ngay" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(build).toHaveBeenCalledOnce();
  view.unmount();
  await act(async () => finish());
  expect(mocks.issue).not.toHaveBeenCalled();
});

it("retires the old club before retrying a native result or sending the next one", async () => {
  const p = props(), past = [1, 2].map(i => ({ ...p.hook.events[0], id: crypto.randomUUID(),
    status: "completed", start_time: new Date(Date.now() - i * 86400000).toISOString() }));
  let finish!: () => void;
  const promote = vi.mocked(promoteNativeEventActual).mockImplementation(() =>
    new Promise(resolve => { finish = () => resolve({ ok: false, retryable: true } as never); }));
  const view = render(<ProspectiveResearchQueue {...p} hook={{ ...p.hook, events: past } as UseSeriesCapture} />);
  fireEvent.click(screen.getByRole("button", { name: /Đưa kết quả hệ thống/ }));
  expect(promote).toHaveBeenCalledOnce();
  view.rerender(<ProspectiveResearchQueue {...p} hook={{ ...p.hook, clubId: crypto.randomUUID() }} />);
  await act(async () => finish());
  expect(promote).toHaveBeenCalledOnce();
});

it("disables capture while the session is unavailable", () => {
  mocks.ready = false;
  mocks.history.status = "ready";
  render(<ProspectiveResearchQueue {...props()} />);
  expect(screen.getByRole("button", { name: "Ghi ngay" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Ghi các mốc đến hạn/ })).toBeDisabled();
});
