import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { WeeklyScheduleScreen } from "./WeeklyScheduleScreen";
import { DailyScheduleScreen } from "../day/DailyScheduleScreen";

const h = vi.hoisted(() => ({ week: vi.fn(), day: vi.fn(), retry: vi.fn(), clubId: "c" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/dealer/useDealerLink", () => ({ useDealerLink: () => ({
  dealer: { dealerId: "d", clubId: h.clubId }, isDealer: true,
}) }));
vi.mock("@/hooks/dealer/useWeeklySchedule", () => ({ useWeeklySchedule: h.week }));
vi.mock("@/hooks/dealer/useTodayShift", () => ({ useTodayShift: h.day }));
vi.mock("../DealerSchedule", () => ({ useScheduleDate: () => ["2026-12-30", vi.fn()] }));
vi.mock("../RequestShiftDialog", () => ({
  RequestShiftDialog: ({ open }: { open: boolean }) => open ? <div role="dialog" /> : null,
}));
vi.mock("../day/ShiftCard", () => ({ ShiftCard: () => <div>shift</div> }));
vi.mock("../ShiftActionButton", () => ({ ShiftActionButton: () => null }));

const shift = { id: "s", dealerId: "d", clubId: "c", status: "published", workDate: "2026-12-30",
  scheduledStartAt: "2026-12-30T01:00:00Z", scheduledEndAt: "2026-12-30T09:00:00Z" };
beforeEach(() => {
  vi.clearAllMocks();
  h.clubId = "c";
  h.week.mockReturnValue({ data: [shift], refetch: h.retry });
});

it.each([{ isError: true }, { isPaused: true }, { data: [{ ...shift, clubId: "other" }] },
  { data: [{ ...shift, dealerId: "other" }] }, { data: [{ ...shift, status: "draft" }] },
  { data: [{ ...shift, scheduledStartAt: "2026-12-01T01:00:00Z" }] }])("withholds invalid week %j", patch => {
  h.week.mockReturnValue({ data: [shift], refetch: h.retry, ...patch });
  render(<WeeklyScheduleScreen />);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByText("30/12")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(h.retry).toHaveBeenCalledOnce();
});

it("closes the request on club switch even for two valid empty weeks", () => {
  h.week.mockReturnValue({ data: [] });
  const view = render(<WeeklyScheduleScreen />);
  fireEvent.click(screen.getByText("30/12"));
  expect(screen.getByRole("dialog")).toBeVisible();
  h.clubId = "b";
  view.rerender(<WeeklyScheduleScreen />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("does not promise a default weekly target", () => {
  render(<WeeklyScheduleScreen />);
  expect(screen.queryByText(/40h/)).toBeNull();
});
it.each([{ isPaused: true }, { data: { ...shift, workDate: "2026-12-31" } },
  { data: { ...shift, clubId: "elsewhere" } }])("does not render a stale day %j", patch => {
  h.day.mockReturnValue({ data: shift, ...patch });
  render(<DailyScheduleScreen />);
  expect(screen.queryByText("shift")).toBeNull();
  expect(screen.getByRole("alert")).toBeVisible();
});

it("shows recorded times in the day timeline without fabricating a table", () => {
  const checkedInAt = "2026-12-30T01:02:00Z";
  h.day.mockReturnValue({ data: { ...shift, status: "checked_in", checkedInAt } });
  render(<DailyScheduleScreen />);
  expect(screen.getByText("08:02")).toHaveAttribute("datetime", checkedInAt);
  expect(screen.queryByText("—")).toBeNull();
});
