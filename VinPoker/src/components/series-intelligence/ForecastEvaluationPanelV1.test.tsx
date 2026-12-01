import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import fixture from "@/lib/series-intelligence/__fixtures__/forecastEvaluationNative.json";
import type { ForecastSnapshot } from "@/lib/series-intelligence/captureTypes";
import type { DecisionEventStateResponse } from "@/lib/series-intelligence/decisionPacketRuntimeTypes";
import { normalizeForecastEvaluationRowsV1 } from "@/lib/series-intelligence/forecastEvaluationRowsV1";

const auth = vi.hoisted(() => ({ user: { id: "owner" }, session: null, loading: false }));
const read = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/series-intelligence/forecastEvaluationReadV1", () => ({ readForecastEvaluationV1: read }));
import { ForecastEvaluationPanelV1 } from "./ForecastEvaluationPanelV1";
const state = fixture.state as unknown as DecisionEventStateResponse;
const snapshot = fixture.snapshot as unknown as ForecastSnapshot;
afterEach(() => { cleanup(); vi.clearAllMocks(); auth.user = { id: "owner" }; });

it("shows exact native pair metrics and honest zero-denominator/small-sample wording", async () => {
  read.mockResolvedValue(await normalizeForecastEvaluationRowsV1(fixture));
  render(<ForecastEvaluationPanelV1 state={state} snapshots={[snapshot]} />);
  await waitFor(() => expect(screen.getByTestId("evaluation-point")).toHaveTextContent("1 entry"));
  expect(screen.getByTestId("evaluation-actual")).toHaveTextContent("0 entry");
  expect(screen.getByTestId("forecast-evaluation-v1")).toHaveAttribute("data-evaluation-id", fixture.expectedEvaluationId);
  expect(screen.getByTestId("evaluation-absolute")).toHaveTextContent("1 entry");
  expect(screen.getByTestId("evaluation-wape")).toHaveTextContent("Chưa tính vì số entry thực tế bằng 0");
  expect(screen.getByText(/Chỉ mô tả 1 cặp/)).toBeInTheDocument();
  expect(screen.getByText(/Chưa có baseline được ghi trước/)).toBeInTheDocument();
});

it("clears prior metrics when a fresh owner read is denied", async () => {
  read.mockResolvedValueOnce(await normalizeForecastEvaluationRowsV1(fixture)).mockResolvedValue({ ok: false, reason: "unverified_or_unavailable" });
  render(<ForecastEvaluationPanelV1 state={state} snapshots={[snapshot]} />);
  await waitFor(() => expect(screen.getByTestId("evaluation-point")).toBeInTheDocument());
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(screen.queryByTestId("evaluation-point")).toBeNull());
  expect(screen.getByRole("status")).toHaveTextContent("Chưa xác minh được đầy đủ");
});

it("does not reveal a delayed response after the actor changes", async () => {
  const good = await normalizeForecastEvaluationRowsV1(fixture);
  let finish!: (value: typeof good) => void;
  read.mockReturnValueOnce(new Promise<typeof good>(resolve => { finish = resolve; })).mockResolvedValue({ ok: false, reason: "unverified_or_unavailable" });
  const view = render(<ForecastEvaluationPanelV1 state={state} snapshots={[snapshot]} />);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  auth.user = { id: "different-actor" };
  view.rerender(<ForecastEvaluationPanelV1 state={state} snapshots={[snapshot]} />);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await act(async () => { finish(good); });
  expect(screen.queryByTestId("evaluation-point")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Chưa xác minh được đầy đủ");
});
