import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const scrollDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
beforeAll(() => { Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() }); });
afterAll(() => {
  if (scrollDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

const getDecisionEventState = vi.hoisted(() => vi.fn());
const createDecisionPacket = vi.hoisted(() => vi.fn());
const captureData = vi.hoisted(() => ({ snapshots: [] as unknown[], events: null as null | Record<string, unknown>[] }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { seriesProspectiveResearchCohortV1: true } }));
const serverTime = vi.hoisted(() => ({ value: "2026-08-08T03:00:00.000Z" }));

vi.mock("@/lib/series-intelligence/decisionPacketRpc", () => ({
  createDecisionPacket,
  freezeDecisionPacket: vi.fn(),
  getDecisionEventState,
  promoteNativeEventActual: vi.fn(),
  reconcileEventActual: vi.fn(),
  recordEventActual: vi.fn(),
}));

vi.mock("@/lib/series-intelligence/useSeriesCapture", () => ({
  useSeriesCapture: () => ({
    loading: false,
    saving: false,
    clubs: [{ id: "club-1", name: "Club test" }],
    clubId: "club-1",
    setClubId: vi.fn(),
    events: captureData.events ?? [{ id: "event-1", name: "Main Event", club_id: "club-1", start_time: serverTime.value, status: "scheduled" }],
    snapshots: captureData.snapshots,
    decisions: [],
    campaigns: [],
    registrations: [],
    reload: vi.fn(),
    insertForecast: vi.fn(),
    insertDecision: vi.fn(),
    updateDecision: vi.fn(),
    insertCampaign: vi.fn(),
    updateCampaign: vi.fn(),
    insertRegistration: vi.fn(),
  }),
}));

import { DecisionRoomV1 } from "./DecisionRoomV1";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  serverTime.value = "2026-08-08T03:00:00.000Z";
  captureData.snapshots = [];
  captureData.events = null;
});

const state = {
  version: "series-decision-event-state-v1" as const,
  event: { eventId: "event-1", clubId: "club-1", status: "scheduled", targetEventTs: "2026-08-08T03:00:00.000Z" },
  decisionPackets: [],
  actualTruth: { state: "unavailable" as const, reason: "no_revision" as const },
  scoring: { candidatePacketId: null, candidateActualRevisionId: null, targetMetric: null, eligibility: "blocked" as const, blockReasons: ["no_actual_revision"] },
  dataQuality: { legacyActualCacheAvailable: false, d2aRevisionAvailable: false, unresolvedMismatch: false, missingFields: [], unsupportedDerivationWarnings: [] },
};

describe("DecisionRoomV1", () => {
  it("shows a selected current actual instead of claiming it is missing when reason is null", async () => {
    getDecisionEventState.mockResolvedValue({ ok: true, value: { ...state,
      actualTruth: { ...state.actualTruth, state: "current", reason: null } } });
    render(<DecisionRoomV1 />);
    const truth = await screen.findByTestId("decision-room-truth");
    await waitFor(() => expect(within(truth).getByText("Đã chọn bản kết quả hiện hành.")).toBeInTheDocument());
    expect(within(truth).queryByText("Chưa có kết quả được chọn làm sự thật hiện hành.")).toBeNull();
  });
  it("still permits native actual promotion after the event completes", async () => {
    getDecisionEventState.mockResolvedValue({ ok: true, value: { ...state, event: { ...state.event, status: "completed" },
      dataQuality: { ...state.dataQuality, legacyActualCacheAvailable: true } } });
    render(<DecisionRoomV1 />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Đưa nguồn hệ thống vào" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Đưa nguồn hệ thống vào" })).toBeEnabled();
  });
  it("keeps completed-event packets read-only instead of offering an unfreezable correction", async () => {
    getDecisionEventState.mockResolvedValue({ ok: true, value: { ...state, event: { ...state.event, status: "completed" }, decisionPackets: [{
      packetId: "packet-frozen", horizon: "T-7", targetMetric: "entries", packetState: "frozen", asOfTs: "2026-08-01T00:00:00Z",
      sourceCutoff: "2026-08-01T00:00:00Z", forecastSnapshotId: null, forecastState: "no_forecast_available",
      contentHash: "a".repeat(64), frozenAt: "2026-08-01T00:01:00Z", supersedesPacketId: null,
    }] } });
    render(<DecisionRoomV1 />);
    await waitFor(() => expect(screen.getByTestId("decision-room-correction")).toBeInTheDocument());
    expect(screen.getByTestId("decision-room-correction")).toBeDisabled();
    expect(screen.getByTestId("decision-room-create-packet")).toBeDisabled();
    expect(screen.getByText(/Giải đã kết thúc/)).toBeInTheDocument();
  });
  it("keeps the selected event when an older read returns late", async () => {
    captureData.events = [
      { id: "event-1", name: "Main Event", club_id: "club-1", start_time: serverTime.value, status: "scheduled" },
      { id: "event-2", name: "Other Event", club_id: "club-1", start_time: serverTime.value, status: "completed" },
    ];
    let resolveFirst!: (value: { ok: true; value: typeof state }) => void;
    const pending = new Promise<{ ok: true; value: typeof state }>(resolve => { resolveFirst = resolve; });
    getDecisionEventState.mockImplementation(id => id === "event-1" ? pending : Promise.resolve({ ok: true, value: { ...state, event: { ...state.event, eventId: "event-2", status: "completed" } } }));
    render(<DecisionRoomV1 />);
    await waitFor(() => expect(getDecisionEventState).toHaveBeenCalledWith("event-1"));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Chọn giải" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /Other Event/ }));
    await waitFor(() => expect(screen.getByText("completed")).toBeInTheDocument());
    await act(async () => { resolveFirst({ ok: true, value: state }); await pending; });
    expect(screen.getByText("completed")).toBeInTheDocument();
    expect(screen.queryByText("scheduled")).toBeNull();
  });
  it("offers explicit forecast attachment when an eligible saved snapshot exists", async () => {
    captureData.snapshots = [{ id: "forecast-1", club_id: "club-1", event_id: "event-1", horizon: "T-7", target_event_ts: serverTime.value,
      provenance_kind: "engine", provenance_completeness: "complete", forecast_identity_eligible: true,
      forecast_issued_at: "2026-08-01T03:00:00.000Z", as_of_ts: "2026-08-01T03:00:00.000Z",
      code_sha: "abcdef1", forecast_instance_id: "a".repeat(64), input_content_hash: "b".repeat(64), forecast_low: 80, forecast_base: 100, forecast_high: 120 }];
    getDecisionEventState.mockResolvedValue({ ok: true, value: state });
    createDecisionPacket.mockResolvedValue({ ok: true, value: { id: "packet", schema_version: "series-decision-packet-v1" } });
    render(<DecisionRoomV1 />);
    await waitFor(() => expect(screen.getByTestId("decision-room-create-packet")).toBeInTheDocument());
    expect(screen.getByRole("combobox", { name: "Dự báo gắn vào bản nháp" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Dự báo gắn vào bản nháp" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /100 entries/ }));
    fireEvent.click(screen.getByTestId("decision-room-create-packet"));
    await waitFor(() => expect(createDecisionPacket).toHaveBeenCalledWith(expect.objectContaining({ forecastSnapshotId: "forecast-1", forecastState: "forecast_identity_eligible" })));
  });
  it("normalizes a source schedule to the millisecond packet request contract", async () => {
    serverTime.value = "2026-08-08T10:00:00.123456+07:00";
    getDecisionEventState.mockResolvedValue({ ok: true, value: { ...state, event: { ...state.event, targetEventTs: serverTime.value } } });
    createDecisionPacket.mockResolvedValue({ ok: true, value: { id: "packet", schema_version: "series-decision-packet-v1" } });
    render(<DecisionRoomV1 />);
    await waitFor(() => expect(screen.getByTestId("decision-room-create-packet")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("decision-room-create-packet"));
    await waitFor(() => expect(createDecisionPacket).toHaveBeenCalledWith(expect.objectContaining({ targetEventTs: "2026-08-08T03:00:00.123Z" })));
  });

  it("renders an honest no-data state without fabricating a score or outcome", async () => {
    getDecisionEventState.mockResolvedValue({ ok: true, value: state });
    render(<DecisionRoomV1 />);

    await waitFor(() => expect(screen.getByTestId("decision-room-v1")).toBeInTheDocument());
    expect(screen.getByText("Chưa có kết quả")).toBeInTheDocument();
    expect(screen.getByText(/Chưa có bản ghi kết quả thật/)).toBeInTheDocument();
    expect(screen.getByText(/Đối chiếu chỉ để tham khảo/)).toBeInTheDocument();
    expect(screen.queryByText(/probability|khuyến nghị|tối ưu/i)).toBeNull();
  });

  it("exposes an append-only correction flow and labels superseded packets", async () => {
    const frozenPacket = {
      packetId: "packet-frozen",
      horizon: "T-7" as const,
      targetMetric: "entries" as const,
      packetState: "frozen" as const,
      asOfTs: "2026-08-07T00:00:00.000Z",
      sourceCutoff: "2026-08-06T23:59:59.000Z",
      forecastSnapshotId: null,
      forecastState: "no_forecast_available" as const,
      contentHash: "hash-frozen",
      frozenAt: "2026-08-07T00:00:01.000Z",
      supersedesPacketId: null,
    };
    const currentFrozen = {
      ...frozenPacket,
      packetId: "packet-current",
      contentHash: "hash-current",
      frozenAt: "2026-08-07T00:00:02.000Z",
      supersedesPacketId: "packet-frozen",
    };
    getDecisionEventState.mockResolvedValue({ ok: true, value: { ...state, decisionPackets: [frozenPacket, currentFrozen] } });
    createDecisionPacket.mockResolvedValue({ ok: true, value: { id: "packet-correction", schema_version: "series-decision-packet-v1" } });
    render(<DecisionRoomV1 />);

    await waitFor(() => expect(screen.getByTestId("decision-room-correction")).toBeInTheDocument());
    expect(screen.getByText("Đã được thay thế")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("decision-room-correction"));
    fireEvent.change(screen.getByTestId("decision-room-correction-reason"), { target: { value: "Sửa lại thông tin đã chốt." } });
    fireEvent.click(screen.getByTestId("decision-room-create-packet"));

    await waitFor(() => expect(createDecisionPacket).toHaveBeenCalledWith(expect.objectContaining({
      supersedesPacketId: "packet-current",
      correctionReason: "Sửa lại thông tin đã chốt.",
      horizon: "T-7",
    })));
  });
});
