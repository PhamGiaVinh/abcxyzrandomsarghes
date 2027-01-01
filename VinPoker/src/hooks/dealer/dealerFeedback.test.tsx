import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import type { DealerShiftView } from "@/types/dealerApp";
import { useDealerPreference } from "./useDealerPreference";
import { useShiftActions } from "./useShiftActions";

const h = vi.hoisted(() => ({ rpc: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/lib/dealerApp/dataSource", () => ({ dealerDataSource: () => "live" }));
vi.mock("sonner", () => ({ toast: h }));

const shift = { id: "shift-a" } as DealerShiftView;
const choice = { dealerId: "dealer-a", preference: "som" } as const;
const query = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
function hooks() {
  return renderHook(() => ({ ...useShiftActions(), ...useDealerPreference() }), {
    wrapper: ({ children }) => <QueryClientProvider client={query}>{children}</QueryClientProvider>,
  }).result.current;
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("vi");
});
afterEach(() => { cleanup(); query.clear(); });

it.each([null, {}, { outcome: "updated" },
  { outcome: "updated", dealer_id: "dealer-b", preference: "som" },
  { outcome: "updated", dealer_id: "dealer-a", preference: "muon" },
])("does not report an unconfirmed shift preference as saved %#", async data => {
  h.rpc.mockResolvedValueOnce({ data, error: null });
  const { setPreference } = hooks();
  await act(async () => { await setPreference.mutateAsync(choice).catch(() => undefined); });
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith(i18n.t("dealer.toast.preferenceUnknown"));
  expect(h.rpc).toHaveBeenCalledTimes(1);
});

it("acknowledges the exact preference and dealer", async () => {
  h.rpc.mockResolvedValueOnce({ data: { outcome: "updated", dealer_id: "dealer-a", preference: "som" } });
  const { setPreference } = hooks();
  await act(async () => { await setPreference.mutateAsync(choice); });
  expect(h.success).toHaveBeenCalledWith(i18n.t("dealer.toast.preferenceSaved"));
});

it.each([null, {}, { outcome: "confirmed" }, { outcome: "confirmed", assignment_id: "shift-a" },
  { outcome: "checked_in", assignment_id: "shift-b" },
  { outcome: "checked_in", idempotent: true, assignment_id: "shift-b" },
  { outcome: "checked_in", assignment_id: "shift-a", pending_pool: "false" },
])("does not infer check-in from an unrelated or incomplete response %#", async data => {
  h.rpc.mockResolvedValueOnce({ data });
  const { checkIn } = hooks();
  await act(async () => { await checkIn(shift); });
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith(i18n.t("dealer.toast.shiftUnknown"));
  expect(h.rpc).toHaveBeenCalledTimes(1);
});

it.each(["2026-12-31T08:15:00+07", "2026-12-31T01:15:00+00", "2026-12-31T01:15:00Z"])("shows the server's planned pool time for %s", async pool_entry_at => {
  h.rpc.mockResolvedValueOnce({ data: { outcome: "checked_in", assignment_id: shift.id, pending_pool: true, pool_entry_at } });
  const { checkIn } = hooks();
  await act(async () => { await checkIn(shift); });
  expect(h.success).toHaveBeenCalledWith(i18n.t("dealer.pool.pendingToast", { time: "08:15" }));
});

it.each([undefined, "bad", "2026-12-31T08:15:00"])("omits an invalid or ambiguous planned time %#", async pool_entry_at => {
  h.rpc.mockResolvedValueOnce({ data: { outcome: "checked_in", assignment_id: shift.id, pending_pool: true, pool_entry_at } });
  const { checkIn } = hooks();
  await act(async () => { await checkIn(shift); });
  expect(h.success).toHaveBeenCalledWith(i18n.t("dealer.toast.checkedIn"));
});

it.each([{ outcome: "confirmed", assignment_id: shift.id }, { outcome: "confirmed", idempotent: true }])("accepts explicit confirmation or replay %#", async data => {
  h.rpc.mockResolvedValueOnce({ data });
  const { confirm } = hooks();
  await act(async () => { await confirm(shift); });
  expect(h.success).toHaveBeenCalledWith(i18n.t("dealer.toast.confirmed"));
});

it.each(["vi", "en", "ja", "ko", "zh-CN", "th"])("localizes dealer events, duty and inbox status in %s", async language => {
  const keys = [
    "dealer.duty.table", "dealer.duty.rest", "dealer.duty.meal", "dealer.pool.pendingToast", "chatInbox.unarchiving",
    ...["confirmed", "checkedIn", "checkedInLate", "checkedOut", "tooEarly", "invalidState", "preferenceSaved",
        "shiftUnknown", "preferenceUnknown"].map(k => "dealer.toast." + k),
    ...["floor", "cashier", "tracker", "service", "security"].map(k => "staffTime." + k),
    ...["new", "working", "waiting", "resolved", "closed"].map(k => "bookingSupport." + k),
  ];
  expect(keys.filter(key => !i18n.getResource(language, "translation", key)?.trim())).toEqual([]);
  const translated = i18n.getFixedT(language);
  expect(translated("dealer.pool.pendingToast", { time: "08:15" })).toContain("08:15");
  await i18n.changeLanguage(language);
  h.rpc.mockResolvedValueOnce({ data: { outcome: "checked_in", assignment_id: shift.id, late: true } });
  const { checkIn } = hooks();
  await act(async () => { await checkIn(shift); });
  expect(h.success).toHaveBeenCalledWith(translated("dealer.toast.checkedInLate"));
});

it.each(["invalid_state", "not_found", "too_early"])("keeps the existing refusal for %s", async outcome => {
  h.rpc.mockResolvedValueOnce({ data: { outcome } });
  const { checkIn } = hooks();
  await act(async () => { await checkIn(shift); });
  expect(h.error).toHaveBeenCalledTimes(1);
  expect(h.success).not.toHaveBeenCalled();
});

it.each(["confirm", "checkIn", "preference"] as const)("rechecks after a lost response for %s without submitting twice", async action => {
  const invalidate = vi.spyOn(query, "invalidateQueries");
  h.rpc.mockRejectedValueOnce(new Error("interrupted"));
  const api = hooks();
  try {
    await act(async () => {
      const request = action === "preference" ? api.setPreference.mutateAsync(choice) : api[action](shift);
      await expect(request).rejects.toBeDefined();
    });
    expect(h.error).toHaveBeenCalledWith(i18n.t(action === "preference" ? "dealer.toast.preferenceUnknown" : "dealer.toast.shiftUnknown"));
    expect(h.success).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledTimes(1);
  } finally { invalidate.mockRestore(); }
});
