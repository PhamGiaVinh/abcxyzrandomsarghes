import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RegisteredForecastCohortPanelV1 } from "./RegisteredForecastCohortPanelV1";

const mocks = vi.hoisted(() => ({ enabled: true, read: vi.fn(), current: vi.fn(),
  auth: { user: { id: "owner-a" }, session: { access_token: "fixture-session" }, loading: false } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { get seriesProspectiveResearchCohortV1() { return mocks.enabled; } } }));
vi.mock("@/lib/series-intelligence/registeredForecastCohortReadV1", () => ({ readRegisteredForecastCohortV1: mocks.read, isRegisteredCohortStillCurrentV1: mocks.current }));
const report = { version: "series-registered-cohort-v1", policyHash: "a".repeat(64), unit: "entries", snapshotRows: 8,
  selectedForecasts: 2, pairedPredictions: 1, distinctTargets: 1, missingPairs: 1,
  groups: [{ key: "group", config: { clubId: "club-a", eventType: "main", horizon: "T-0", engineVersion: "turnout-ridge-2", codeSha: "b".repeat(40), modelConfigHash: "c".repeat(64) },
    selectedForecasts: 2, pairedTargets: 1, missingTargets: 1, missingBaseline: 0, missingCurrentPair: 1, hypothesis: true,
    model: { mae: { numerator: "1", denominator: 1 }, bias: { numerator: "1", denominator: 1 }, wape: null },
    baseline: { mae: { numerator: "0", denominator: 1 }, bias: { numerator: "0", denominator: 1 }, wape: null },
    band: { coverage: { numerator: "0", denominator: 1 }, meanWidth: { numerator: "0", denominator: 1 } },
    quality: { sampleReady: false, protectedGroupsReady: false, protectedNoRegression: false, lowerMaeObserved: false, mayClaimObservedImprovement: false, automaticPromotion: false }, snapshotIds: ["first-a", "first-b"] }],
  rows: [{ snapshotId: "first-a", disposition: "paired" }, { snapshotId: "first-b", disposition: "missing_pair" },
    ...Array.from({ length: 6 }, (_, n) => ({ snapshotId: `old-${n}`, disposition: "unregistered" }))] };
const value = () => ({ ok: true, report, sourceToken: "source", checkedAt: "2026-12-02T00:00:00Z", registrationProbe: null });
beforeEach(() => { mocks.enabled = true; mocks.read.mockReset(); mocks.current.mockReset(); mocks.current.mockResolvedValue(true);
  mocks.auth.user = { id: "owner-a" }; mocks.auth.session = { access_token: "fixture-session" }; });
afterEach(cleanup);

it("waits for explicit action, shows paired exact metrics and preserves missing/zero/sample limits", async () => {
  mocks.read.mockResolvedValue(value()); render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
  expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.current).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Đối chiếu nhóm đã đăng ký" }));
  await waitFor(() => expect(screen.getByTestId("cohort-paired")).toHaveTextContent("1"));
  expect(screen.getByTestId("cohort-missing")).toHaveTextContent("1");
  const cells = within(screen.getByRole("row", { name: /MAE/ })).getAllByRole("cell"); expect(cells[0]).toHaveTextContent("1,00"); expect(cells[1]).toHaveTextContent("0,00");
  expect(screen.getByText("Giả thuyết")).toBeInTheDocument(); expect(screen.getByText("Chưa đủ mẫu.")).toBeInTheDocument();
  expect(screen.getByText(/WAPE chưa tính vì tổng actual bằng 0/)).toBeInTheDocument();
  expect(screen.getByText("Chưa đăng ký baseline: 6")).toBeInTheDocument();
});

it("discards the previous report when authority, current actual or another source version is no longer verified", async () => {
  mocks.read.mockResolvedValue(value()); render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
  fireEvent.click(screen.getByRole("button", { name: "Đối chiếu nhóm đã đăng ký" }));
  await waitFor(() => expect(screen.getByTestId("cohort-paired")).toBeInTheDocument());
  mocks.current.mockResolvedValue(false); fireEvent(window, new Event("focus"));
  await waitFor(() => expect(screen.queryByTestId("cohort-paired")).toBeNull());
  expect(screen.getByRole("status")).toHaveTextContent("Chưa có kết luận");
});

it("does not display a delayed old caller report after a session or club switch", async () => {
  let finish: (v: ReturnType<typeof value>) => void;
  mocks.read.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
  fireEvent.click(screen.getByRole("button", { name: "Đối chiếu nhóm đã đăng ký" }));
  await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce());
  mocks.auth.user = { id: "owner-b" }; mocks.auth.session = { access_token: "other-fixture-session" };
  view.rerender(<RegisteredForecastCohortPanelV1 clubId="club-b" />);
  await act(async () => { finish(value()); });
  expect(screen.queryByTestId("cohort-paired")).toBeNull(); expect(mocks.current).not.toHaveBeenCalled();
});

it("hides the whole report and makes no reads when OFF", () => {
  mocks.enabled = false; const view = render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
  expect(view.container).toBeEmptyDOMElement(); expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.current).not.toHaveBeenCalled();
});

it("conceals a cohort until fresh authority is confirmed and ignores a late pre-hide response", async () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  let old!: (ok: boolean) => void, fresh!: (ok: boolean) => void;
  try {
    mocks.read.mockResolvedValue(value());
    mocks.current.mockImplementationOnce(() => new Promise(r => { old = r; }))
      .mockImplementationOnce(() => new Promise(r => { fresh = r; }));
    render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Đối chiếu nhóm đã đăng ký" }));
    await screen.findByTestId("cohort-paired");
    visibility.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.queryByTestId("cohort-paired")).toBeNull();
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    await act(async () => old(true));
    expect(screen.queryByTestId("cohort-paired")).toBeNull();
    await act(async () => fresh(false));
    expect(screen.queryByTestId("cohort-paired")).toBeNull();
    expect(mocks.read).toHaveBeenCalledTimes(1);
  } finally { visibility.mockRestore(); }
});

it("conceals a cohort on cached page restoration and resumes only after verification", async () => {
  mocks.read.mockResolvedValue(value());
  render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
  fireEvent.click(screen.getByRole("button", { name: "Đối chiếu nhóm đã đăng ký" }));
  await screen.findByTestId("cohort-paired");
  let confirm!: (ok: boolean) => void;
  mocks.current.mockImplementationOnce(() => new Promise(r => { confirm = r; }));
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  expect(screen.queryByTestId("cohort-paired")).toBeNull();
  expect(screen.getByTestId("registered-cohort-v1")).not.toHaveAttribute("data-policy-hash");
  await act(async () => confirm(true));
  expect(screen.getByTestId("cohort-paired")).toHaveTextContent("1");
  expect(mocks.read).toHaveBeenCalledTimes(1);
});

it("distinguishes forecast groups by predictor and feature schema even with the same engine and horizon", async () => {
  const first = report.groups[0];
  const identities = [
    ["d".repeat(64), "features-v1"],
    ["e".repeat(64), "features-v1"],
    ["d".repeat(64), "features-v2"],
  ];
  const groups = identities.map(([predictorId, featureSchemaVersion], i) => ({
    ...first, key: String(i), config: { ...first.config, predictorId, featureSchemaVersion },
  }));
  mocks.read.mockResolvedValue({ ...value(), report: { ...report, groups } });
  render(<RegisteredForecastCohortPanelV1 clubId="club-a" />);
  fireEvent.click(screen.getByRole("button", { name: "Đối chiếu nhóm đã đăng ký" }));
  const cards = await screen.findAllByTestId("registered-cohort-group");
  expect(cards).toHaveLength(3);
  cards.forEach((card, i) => {
    const group = within(card);
    fireEvent.click(group.getByText("Phiên bản và nguồn"));
    expect(group.getByText("Mã bộ dự báo").nextElementSibling?.textContent).toBe(identities[i][0]);
    expect(group.getByText("Phiên bản dữ liệu đầu vào").nextElementSibling?.textContent).toBe(identities[i][1]);
  });
});
