import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StaffingOptimizerCard } from "./StaffingOptimizerCard";
import type { DealerAttendance, SwingConfig } from "@/hooks/useDealerSwing";

const configured40: SwingConfig = { id: "config", club_id: "club", table_type: "tournament", swing_duration_minutes: 40,
  min_inter_swing_rest_minutes: 13, break_duration_minutes: 15, warn_at_minutes: 5, crit_at_minutes: 0, break_return_policy: "pool" };

const dealer = (id: string, minutes: number): DealerAttendance => ({
  id, dealer_id: id, shift_date: "2026-12-05", status: "checked_in",
  check_in_time: "2026-12-05T01:00:00Z", check_out_time: null, overtime_minutes: 0,
  current_state: "available", worked_minutes_since_last_break: minutes, priority_break_flag: false,
  last_released_at: "2026-12-05T05:50:00Z",
  dealers: { full_name: id, tier: "B", club_id: "club" },
});

it("shows the longest recorded work first and requires an explicit checkout request", () => {
  const request = vi.fn();
  render(<StaffingOptimizerCard activeTables={1}
    dealers={[dealer("TEST-240", 240), dealer("TEST-120", 120), dealer("TEST-0", 0)]}
    assignments={[]} swingConfigs={[configured40]} nowMs={Date.parse("2026-12-05T06:00:00Z")}
    onRequestCheckout={request} onOpenCheckin={() => {}} />);
  expect(screen.getByText("TEST-240")).toBeInTheDocument();
  expect(screen.getByText("240′ · hạng B")).toBeInTheDocument();
  expect(screen.queryByText("TEST-120")).toBeNull();
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Cho 1 người về/ }));
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(["TEST-240"]);
});

it("does not recommend releasing staff needed to cover the server rest floor", () => {
  const request = vi.fn();
  render(<StaffingOptimizerCard activeTables={12}
    dealers={Array.from({ length: 17 }, (_, index) => dealer(`TEST-${index}`, 90))}
    assignments={[]} swingConfigs={[configured40]} nowMs={Date.parse("2026-12-05T06:00:00Z")}
    onRequestCheckout={request} onOpenCheckin={() => {}} />);
  expect(screen.getByText(/Cân đối/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /người về/ })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("shows the server-default shortage when no club configuration exists", () => {
  render(<StaffingOptimizerCard activeTables={12}
    dealers={Array.from({ length: 17 }, (_, index) => dealer(`TEST-${index}`, 90))}
    assignments={[]} swingConfigs={[]} nowMs={Date.parse("2026-12-05T06:00:00Z")}
    onRequestCheckout={vi.fn()} onOpenCheckin={() => {}} />);
  expect(screen.getByText("Thiếu 1")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /người về/ })).toBeNull();
});
