import { describe, expect, it } from "vitest";
import { calculateLiveWorkedMinutes } from "./dealerWorkedMinutes";
import type { DealerAttendance, DealerAssignment } from "@/hooks/useDealerSwing";

const NOW = Date.parse("2026-12-05T06:00:00Z");
const dealer = (minutes: number, state: DealerAttendance["current_state"] = "available"): DealerAttendance => ({
  id: "attendance", dealer_id: "dealer", shift_date: "2026-12-05", status: "checked_in",
  check_in_time: "2026-12-05T01:00:00Z", check_out_time: null, overtime_minutes: 0,
  current_state: state, worked_minutes_since_last_break: minutes, priority_break_flag: false,
  last_released_at: "2026-12-05T05:50:00Z",
  dealers: { full_name: "TEST", tier: "B", club_id: "club" },
});
const assignment = (status: DealerAssignment["status"]): DealerAssignment => ({
  id: "assignment", attendance_id: "attendance", table_id: "table", table_session_id: "session",
  assigned_at: "2026-12-05T04:59:30Z", released_at: null, status, version: 1,
  updated_at: "2026-12-05T04:59:30Z", last_swing_attempted_at: null, swing_in_progress: false,
  swing_processed_at: null, swing_due_at: "2026-12-05T06:00:00Z", pre_assigned_attendance_id: null,
  pre_assigned_at: null, overtime_started_at: null, pre_assign_status: "none",
  game_tables: { id: "table", table_name: "TEST", table_type: "tournament", status: "active" },
  dealer_attendance: { current_state: "assigned", dealers: { full_name: "TEST" } },
});

describe("recorded dealer work is not proof of recovery", () => {
  for (const minutes of [180, 181, 240]) it(`preserves ${minutes} recorded minutes when no active assignment exists`, () => {
    expect(calculateLiveWorkedMinutes([dealer(minutes)], [], NOW).attendance).toBe(minutes);
  });
  for (const state of ["on_break", "pre_assigned"] as const) it(`does not infer a completed rest from state ${state}`, () => {
    expect(calculateLiveWorkedMinutes([dealer(240, state)], [], NOW).attendance).toBe(240);
  });
  it("uses the explicit server value after a recorded reset", () => {
    expect(calculateLiveWorkedMinutes([dealer(0)], [], NOW).attendance).toBe(0);
  });
  it("retains the current active-session elapsed-minute contract", () => {
    expect(calculateLiveWorkedMinutes([dealer(240, "assigned")], [assignment("assigned")], NOW).attendance).toBe(60);
  });
  it("does not let completed or on-break assignment history replace recorded work", () => {
    expect(calculateLiveWorkedMinutes([dealer(240)], [assignment("completed"), assignment("on_break")], NOW).attendance).toBe(240);
  });
});
