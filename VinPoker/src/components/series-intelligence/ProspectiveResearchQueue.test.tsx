import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SeriesEvent } from "@/lib/series-intelligence/nativeData";
import type { UseSeriesCapture } from "@/lib/series-intelligence/useSeriesCapture";
import { ProspectiveResearchQueue } from "./ProspectiveResearchQueue";

const mocks = vi.hoisted(() => ({ history: { status: "loading" as "loading" | "ready" | "unavailable", result: { events: [] as unknown[] }, reason: null }, issue: vi.fn() }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { seriesProspectiveResearchCohortV1: true, seriesCalendarFeatures: false, seriesCensoring: false } }));
vi.mock("@/lib/series-intelligence/useTrustedForecastHistory", () => ({ useTrustedForecastHistory: () => mocks.history }));
vi.mock("@/lib/series-intelligence/useRegisteredForecastCapture", () => ({ useRegisteredForecastCapture: () => ({ pending: [], busy: false, error: "", issue: mocks.issue }) }));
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
beforeEach(() => { mocks.history.status = "loading"; mocks.history.result.events = []; mocks.issue.mockReset(); mocks.issue.mockResolvedValue(true); });
afterEach(cleanup);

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
