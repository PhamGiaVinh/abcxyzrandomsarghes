import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useShiftPlanner } from "@/hooks/useShiftPlanner";
import { generateDailyDraft } from "../shiftPlanner/generateDailyDraft";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from, rpc: async () => ({ data: [] }) },
}));

const sunday = "2026-06-14";
const local = (day: number, time: string) => `2026-06-${day}T${time}:00+07:00`;

it.each([
  ["01:00", "published", false],
  ["12:59", "confirmed", false],
  ["13:00", "published", true],
  ["01:00", "cancelled", true],
  ["01:00", "no_show", true],
] as const)("plans Sunday 21–03 before Monday %s (%s)", async (start, status, eligible) => {
  const shift = (day: number, clock: string, state: string) => ({
    dealer_id: "d", scheduled_start_at: local(day, clock), scheduled_end_at: local(day, "20:00"), status: state,
  });
  const rows = [shift(16, "10:00", "published"), shift(15, start, status), shift(15, "19:00", "draft")];
  from.mockImplementation((table: string) => {
    const data = table === "dealers" ? [{ id: "d", club_id: "c", full_name: "TEST", tier: "B", status: "active" }]
      : table === "dealer_shift_templates" ? [{
        id: "night", club_id: "c", label: "Night", scheduled_start_at: local(13, "21:00"),
        scheduled_end_at: local(14, "03:00"), default_hours: 6, need_count: 1, needs_lead: false, required_skills: [],
      }] : [];
    return {
      data, select() { return this; }, in() { return this; }, is() { return this; }, eq() { return this; }, order() { return this; },
      gte() { return this; },
      lt(_: string, high: string) {
        return { data: rows.filter(row => Date.parse(row.scheduled_start_at) < Date.parse(high)) };
      },
    };
  });
  const { result } = renderHook(() => useShiftPlanner({ clubIds: ["c"], workDate: sunday, mode: "live" }));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBeNull();
  const data = result.current.data!;
  expect(data.draft.assignments).toHaveLength(eligible ? 1 : 0);
  expect(data.dealers[0].assignedHoursThisWeek).toBe(0);
  expect(data.dealers[0].nightShiftsThisWeek).toBe(0);
  const pinned = generateDailyDraft({ ...data, finalDesignations: { night: ["d"] } });
  expect(pinned.assignments).toHaveLength(eligible ? 1 : 0);
  if (!eligible) expect(pinned.finalShortages?.[0].reason).toBe("insufficient_rest");

  // A kept row stays in place, but its rest warning must survive regeneration.
  const previous = generateDailyDraft({ ...data, dealers: data.dealers.map(d => ({ ...d, nextShiftStartAt: null })) });
  const kept = generateDailyDraft({ ...data, keepAssignments: previous.assignments });
  expect(kept.assignments).toHaveLength(1);
  expect(kept.warnings.filter(w => w.kind === "insufficient_rest")).toHaveLength(eligible ? 0 : 1);
});
