import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({
  data: null as any,
  loading: false,
  error: null as string | null,
  available: true,
  load: vi.fn(),
}));
vi.mock(
  "@/hooks/useScheduledRotationForecast",
  () => ({ useScheduledRotationForecast: () => f }),
);
import { ScheduledRotationForecastCard } from "./ScheduledRotationForecastCard";
const row = (incoming: any, name: string | null) => ({
  targetTableId: "table",
  previewRound: 0,
  outgoing: { kind: "attendance", attendanceId: "out" },
  incoming,
  incomingName: name,
  plannedReliefAtMs: 1000,
  announceAtMs: 0,
  delayed: false,
  tierMatched: true,
});
beforeEach(() => {
  f.data = null;
  f.loading = false;
  f.error = null;
  f.available = true;
  f.load.mockReset();
});
afterEach(cleanup);
it("requires one club and announces loading/errors without empty-success text", () => {
  f.available = false;
  const h = render(
    <ScheduledRotationForecastCard clubId={null} nowMs={1000} />,
  );
  expect(screen.getByText(/Chọn một CLB/)).toBeTruthy();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  f.available = true;
  f.loading = true;
  h.rerender(<ScheduledRotationForecastCard clubId="club" nowMs={1000} />);
  expect(screen.getByRole("status").textContent).toContain("Đang tải");
  f.loading = false;
  f.error = "Chưa tải được dự báo.";
  h.rerender(<ScheduledRotationForecastCard clubId="club" nowMs={1000} />);
  expect(screen.getByRole("alert").textContent).toContain(f.error);
  expect(screen.queryByText(/Chưa có bàn cần đổi/)).toBeNull();
});
it("shows conditional comparison, age, unchanged CHOT, late arrival and actual vacancy", () => {
  f.data = {
    forecast: {
      snapshotAtMs: 100,
      partial: true,
      baselineRows: [row(null, null)],
      ifArrivalsOnTimeRows: [
        row({
          kind: "scheduled_arrival",
          dealerId: "future",
          scheduleAssignmentId: "schedule",
          expectedArrivalAtMs: 200,
          requiresCheckIn: true,
        }, "Dealer Theo Lịch"),
      ],
      retainedLockedTableIds: ["locked"],
      excluded: [{
        scheduleAssignmentId: "late",
        dealerId: "late-dealer",
        reason: "late_unverified",
      }],
    },
    tableNames: { table: "Bàn 1", locked: "Bàn 2" },
    attendanceNames: { out: "Dealer Đang Deal" },
    scheduledArrivals: [{
      assignmentId: "schedule",
      dealerId: "future",
      fullName: "Dealer Theo Lịch",
      startAtMs: 200,
      endAtMs: 9999,
      state: "confirmed",
      late: false,
      eligibility: { state: "eligible_at" },
    }, {
      assignmentId: "late",
      dealerId: "late-dealer",
      fullName: "Dealer Đến Muộn",
      startAtMs: 200,
      endAtMs: 9999,
      state: "confirmed",
      late: true,
      eligibility: { state: "blocked" },
    }],
    unassignedTables: [{
      id: "vacant",
      table_session_id: "session",
      table_name: "Bàn Trống",
    }],
  };
  render(<ScheduledRotationForecastCard clubId="club" nowMs={120100} />);
  expect(screen.getByText("Nguồn hiện tại")).toBeTruthy();
  expect(screen.getByText("Nếu đến đúng giờ")).toBeTruthy();
  expect(screen.getByText(/2 phút trước/)).toBeTruthy();
  expect(screen.getByText(/Đã CHỐT/)).toBeTruthy();
  expect(screen.getByText(/Dealer Đến Muộn/)).toBeTruthy();
  expect(screen.getByText(/Bàn Trống/)).toBeTruthy();
  expect(screen.getAllByText(/Dealer Đang Deal/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Vẫn cần check-in/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Gán|Xếp ngay|Chốt/i }))
    .toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: /Tải dự báo|Cập nhật dự báo/ }),
  );
  expect(f.load).toHaveBeenCalledTimes(1);
});
