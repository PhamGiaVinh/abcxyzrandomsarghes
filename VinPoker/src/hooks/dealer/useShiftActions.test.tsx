import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { dealerKeys } from "@/lib/dealerApp/queryKeys";
import type { DealerShiftView } from "@/types/dealerApp";
import { useShiftActions } from "./useShiftActions";

const h = vi.hoisted(() => ({ rpc: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/lib/dealerApp/dataSource", () => ({ dealerDataSource: () => "live" }));
vi.mock("sonner", () => ({ toast: h }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const shift: DealerShiftView = {
  id: "shift-a", dealerId: "dealer-a", clubId: "club-a", workDate: "2026-12-30",
  scheduledStartAt: "2026-12-30T01:00:00Z", scheduledEndAt: "2026-12-30T09:00:00Z",
  role: "Dealer", status: "confirmed",
};
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it.each(["error", "reject"])("reads the schedule before allowing another check-in after %s", async mode => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = dealerKeys.today(shift.dealerId, shift.workDate);
  client.setQueryData(key, shift);
  const lost = new Error("reply lost");
  if (mode === "error") h.rpc.mockResolvedValue({ error: lost });
  else h.rpc.mockRejectedValue(lost);
  let finish!: (next: DealerShiftView) => void;
  const read = vi.fn(() => new Promise<DealerShiftView>(resolve => { finish = resolve; }));
  const { result } = renderHook(() => ({
    actions: useShiftActions(),
    day: useQuery({ queryKey: key, queryFn: read, staleTime: Infinity }),
  }), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });

  act(() => result.current.actions.checkIn(shift));
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  expect(result.current.actions.isPending).toBe(true);
  expect(result.current.day.data).toEqual(shift);
  const saved = mode === "error" ? { ...shift, status: "checked_in" as const, checkedInAt: "2026-12-30T01:10:00Z" } : shift;
  finish(saved);
  await waitFor(() => expect(result.current.actions.isPending).toBe(false));
  expect(result.current.day.data).toEqual(saved);
  expect(h.rpc).toHaveBeenCalledOnce();
  expect(h.rpc).toHaveBeenCalledWith("dealer_check_in", { p_assignment_id: shift.id });
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith("dealer.toast.checkInUnknown");
  client.clear();
});
