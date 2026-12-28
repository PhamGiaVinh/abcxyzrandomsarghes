import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Queue from "./OwnerSupportDayQueue";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
beforeEach(() => {
  rpc.mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});
it("reads version before saving a weekly overnight schedule, requires reload on conflict", async () => {
  const rule = {
    club_id: "a",
    dept: "support",
    revision: 3,
    zone: "Asia/Ho_Chi_Minh",
    weekdays: [5],
    opens: "22:00:00",
    closes: "02:00:00",
    enabled: true,
    minutes: 90,
  };
  rpc.mockResolvedValueOnce({ data: rule }).mockResolvedValueOnce({
    error: true,
  });
  render(<Queue club="a" />);
  fireEvent.click(screen.getByText(/Cấu hình hạn/));
  fireEvent.click(screen.getByText("Đọc chính sách"));
  fireEvent.click(await screen.findByText("Lưu chính sách SLA"));
  await screen.findByText(/Chưa xác minh được chính sách/);
  expect(rpc).toHaveBeenLastCalledWith("assistant_sla_rule", {
    p_club: "a",
    p_dept: "support",
    p_expected: 3,
    p_days: [5],
    p_open: "22:00",
    p_close: "02:00",
    p_minutes: 90,
    p_enabled: true,
  });
  expect(screen.queryByText("Lưu chính sách SLA")).toBeNull();
});
it("reloads the queue after a route race and removes answered cases", async () => {
  const id = crypto.randomUUID(), asOf = "2026-12-01T10:00:00Z";
  const pending = [{
    id,
    opened_at: asOf,
    dept: "support",
    due: null,
    overdue: null,
    revision: null,
    zone: null,
    destinations: ["cashier"],
  }];
  rpc.mockResolvedValueOnce({ data: { club: "a", asOf, pending } })
    .mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ data: { club: "a", asOf, pending: [] } });
  render(<Queue club="a" />);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  fireEvent.click(await screen.findByText(/CSKH · 0 quá hạn/));
  fireEvent.click(screen.getByText("Phân SLA · Thu ngân"));
  await screen.findByText(/Chưa xác minh được phân tuyến/);
  expect(rpc.mock.calls[1]).toEqual(["assistant_sla_route", {
    p_club: "a",
    p_case: id,
    p_dept: "cashier",
  }]);
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(screen.queryByText("Phân SLA · Thu ngân")).toBeNull();
});
