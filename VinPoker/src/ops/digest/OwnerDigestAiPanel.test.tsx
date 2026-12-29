import { OwnerDailyDigestView } from "./OwnerDailyDigestView";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerDigestAiPanel } from "./OwnerDigestAiPanel";
import { OwnerDigestAiError, type OwnerDigestAiInput, type OwnerDigestAiState } from "./ownerDigestAiSource";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A } from "./ownerDailyDigestFixtures";
import { parseOwnerDailyDigestArtifact } from "./ownerDailyDigestReadAdapter";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
const absent: OwnerDigestAiState = { status: "absent", leaseUntil: null, finishedAt: null, modelId: null, observations: [] };
const ready: OwnerDigestAiState = { ...absent, status: "ready", modelId: "test-pinned-model", finishedAt: "2026-12-07T01:00:00Z", observations: [{ text: "SOURCE BOUND OBSERVATION", citations: ["registrations"] }] };
async function setup() {
  const report = parseOwnerDailyDigestArtifact(await ownerDailyDigestFixtureSource.getLatest({ clubId: OWNER_DIGEST_TEST_CLUB_A }));
  report.sourceSha256 = "a".repeat(64);
  const query = vi.fn<(input: OwnerDigestAiInput) => Promise<OwnerDigestAiState>>().mockResolvedValue(absent);
  const props = { report, authContext: {}, loadSource: async () => ({ query }) };
  return { props, query };
}
it("reads on mount and never generates until explicit intent; double-click starts one inference", async () => {
  const { props, query } = await setup();
  let finish!: (value: OwnerDigestAiState) => void;
  query.mockResolvedValueOnce(absent).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<OwnerDigestAiPanel {...props} />);
  const generate = await screen.findByRole("button", { name: "Tạo nhận xét AI" });
  expect(query.mock.calls.map(([input]) => input.action)).toEqual(["read"]);
  fireEvent.click(generate); fireEvent.click(generate);
  await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
  expect(query.mock.calls[1][0].action).toBe("generate");
  await act(async () => finish(ready));
  expect(screen.getByText("SOURCE BOUND OBSERVATION")).toBeTruthy();
  expect(screen.getByRole("link")).toHaveAttribute("href", "#owner-digest-metric-registrations");
});
it("requires a read after an ambiguous generate ACK and recovers without another inference", async () => {
  const { props, query } = await setup();
  query.mockResolvedValueOnce(absent).mockRejectedValueOnce(new OwnerDigestAiError("DIGEST_AI_UNAVAILABLE")).mockResolvedValueOnce(ready);
  render(<OwnerDigestAiPanel {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Tạo nhận xét AI" }));
  await screen.findByText("Chưa đọc được kết quả AI. Kiểm tra kết quả đã lưu trước khi thử tạo lại.");
  expect(screen.queryByRole("button", { name: "Thử tạo lại" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Kiểm tra kết quả đã lưu" }));
  await screen.findByText("SOURCE BOUND OBSERVATION");
  expect(query.mock.calls.map(([input]) => input.action)).toEqual(["read", "generate", "read"]);
  expect(query.mock.calls[2][0].requestId).toBe(query.mock.calls[1][0].requestId);
});
it("retires a delayed old source result before showing the next artifact", async () => {
  const { props, query } = await setup();
  let finish!: (value: OwnerDigestAiState) => void;
  query.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const mounted = render(<OwnerDigestAiPanel {...props} />);
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
  const signal = query.mock.calls[0][0].signal;
  mounted.rerender(<OwnerDigestAiPanel {...props} report={{ ...props.report, digestId: "b0000000-0000-4000-8000-000000000002", sourceSha256: "b".repeat(64) }} />);
  await screen.findByRole("button", { name: "Tạo nhận xét AI" });
  await act(async () => finish(ready));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText("SOURCE BOUND OBSERVATION")).toBeNull();
});
it("retires the displayed result when the credential context changes for the same actor", async () => {
  const { props, query } = await setup();
  query.mockResolvedValueOnce(ready).mockResolvedValueOnce(absent);
  const mounted = render(<OwnerDigestAiPanel {...props} />);
  await screen.findByText("SOURCE BOUND OBSERVATION");
  mounted.rerender(<OwnerDigestAiPanel {...props} authContext={{ refreshed: true }} />);
  expect(screen.queryByText("SOURCE BOUND OBSERVATION")).toBeNull();
  await screen.findByRole("button", { name: "Tạo nhận xét AI" });
});
it("does not call the backend for legacy reports with no verified hash", async () => {
  const { props, query } = await setup();
  render(<OwnerDigestAiPanel {...props} report={{ ...props.report, sourceSha256: null }} />);
  await screen.findByText("Báo cáo này chưa có mã kiểm chứng nguồn để tạo nhận xét AI.");
  expect(query).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});
it("hides inference controls after access loss", async () => {
  const { props, query } = await setup();
  query.mockRejectedValue(new OwnerDigestAiError("DIGEST_AI_FORBIDDEN"));
  render(<OwnerDigestAiPanel {...props} />);
  await screen.findByText("Nguồn hoặc quyền truy cập đã thay đổi. Hãy tải lại báo cáo.");
  expect(screen.queryByRole("button")).toBeNull();
});
it("uses a new explicit request identity after a terminal failed attempt", async () => {
  const { props, query } = await setup();
  query.mockResolvedValueOnce({ ...absent, status: "failed" }).mockResolvedValueOnce(ready);
  render(<OwnerDigestAiPanel {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Thử tạo lại" }));
  await screen.findByText("SOURCE BOUND OBSERVATION");
  expect(query.mock.calls[1][0].requestId).not.toBe(query.mock.calls[0][0].requestId);
});
it("polls a running result only while visible, then stops after ready", async () => {
  const { props, query } = await setup();
  let visibility: DocumentVisibilityState = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  query.mockResolvedValueOnce({ ...absent, status: "running", leaseUntil: "2026-12-07T01:01:00Z" }).mockResolvedValueOnce(ready);
  vi.useFakeTimers();
  render(<OwnerDigestAiPanel {...props} />);
  await act(async () => { await Promise.resolve(); });
  expect(query).toHaveBeenCalledTimes(1);
  visibility = "hidden";
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await act(async () => { vi.advanceTimersByTime(10_000); });
  expect(query).toHaveBeenCalledTimes(1);
  visibility = "visible";
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(screen.getByText("SOURCE BOUND OBSERVATION")).toBeTruthy();
  await act(async () => { vi.advanceTimersByTime(10_000); });
  expect(query.mock.calls.map(([input]) => input.action)).toEqual(["read", "read"]);
});
it("aborts an in-flight read when unmounted without generating or publishing its late result", async () => {
  const { props, query } = await setup();
  let finish!: (value: OwnerDigestAiState) => void;
  query.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const mounted = render(<OwnerDigestAiPanel {...props} />);
  await waitFor(() => expect(query).toHaveBeenCalledTimes(1));
  mounted.unmount();
  expect(query.mock.calls[0][0].signal.aborted).toBe(true);
  await act(async () => finish(ready));
  expect(query).toHaveBeenCalledTimes(1);
});
it("revalidates a ready result on foreground return and hides stale prose while current access is checked", async () => {
  const { props, query } = await setup();
  let visibility: DocumentVisibilityState = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  let rejectRead!: (error: Error) => void;
  query.mockResolvedValueOnce(ready).mockImplementationOnce(() => new Promise((_, reject) => { rejectRead = reject; }));
  render(<OwnerDigestAiPanel {...props} />);
  await screen.findByText("SOURCE BOUND OBSERVATION");
  visibility = "hidden";
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  visibility = "visible";
  act(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
  expect(screen.queryByText("SOURCE BOUND OBSERVATION")).toBeNull();
  await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
  await act(async () => rejectRead(new OwnerDigestAiError("DIGEST_AI_FORBIDDEN")));
  await screen.findByText("Nguồn hoặc quyền truy cập đã thay đổi. Hãy tải lại báo cáo.");
  expect(query.mock.calls.map(([input]) => input.action)).toEqual(["read", "read"]);
});

it.each(["DIGEST_AI_FORBIDDEN", "DIGEST_AI_UNAUTHENTICATED", "DIGEST_AI_PROVIDER_TIMEOUT"] as const)("handles %s during generation before focus changes", async code => {
  const { props, query } = await setup();
  query.mockResolvedValueOnce(absent).mockRejectedValueOnce(new OwnerDigestAiError(code));
  const { container } = render(<OwnerDailyDigestView clubName="TEST" state={{ kind: "ready", report: props.report }}
    refreshing={false} onRefresh={vi.fn()} ai={props} />);
  const generate = await screen.findByRole("button", { name: "Tạo nhận xét AI" });
  const count = container.querySelectorAll("dd").length;
  expect(count).toBeGreaterThan(0);
  await act(async () => fireEvent.click(generate));
  expect(query).toHaveBeenCalledTimes(2);
  const denied = code !== "DIGEST_AI_PROVIDER_TIMEOUT";
  expect(container.querySelectorAll("dd")).toHaveLength(denied ? 0 : count);
  if (denied) expect(container.querySelector('a[href*="admin/finance"]')).toBeNull();
});
