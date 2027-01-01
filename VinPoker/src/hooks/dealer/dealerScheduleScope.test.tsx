import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDealerLink } from "./useDealerLink";
import { useTodayShift } from "./useTodayShift";
import { useWeeklySchedule } from "./useWeeklySchedule";

const h = vi.hoisted(() => ({
  actor: "a", session: { access_token: "fixture-first" }, source: "live", loading: false, read: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({
  user: { id: h.actor }, loading: h.loading, session: h.session,
}) }));
vi.mock("@/lib/dealerApp/dataSource", () => ({ dealerDataSource: () => h.source }));
vi.mock("@/lib/dealerApp/selectedClub", () => ({ useSelectedDealerId: () => "d", setSelectedDealerId: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const filters: Record<string, string> = {};
    let signal: AbortSignal | undefined;
    const done = (single: boolean) => Promise.resolve(h.read(table, filters, single, signal));
    const q = {
      select: () => q, order: () => q, in: () => q, is: () => q, limit: () => q, gte: () => q, lt: () => q,
      abortSignal: (s: AbortSignal) => { signal = s; return q; },
      eq: (key: string, value: string) => { filters[key] = value; return q; },
      maybeSingle: () => done(true),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => done(false).then(resolve, reject),
    };
    return q;
  },
} }));

const date = "2026-12-30";
const member = { dealerId: "d", userId: "a", clubId: "club-a", status: "active" };
const shift = { dealer_id: "d", club_id: "club-a", id: "s", work_date: date, status: "published",
  scheduled_start_at: date+"T02:00:00Z", scheduled_end_at: date+"T10:00:00Z" };
function mount<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...renderHook(hook, { wrapper: ({ children }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider> }) };
}
beforeEach(() => {
  h.source = "live"; h.actor = "a"; h.loading = false; h.session = { access_token: "fixture-first" };
  h.read.mockReset().mockImplementation((table, filters, single) => {
    if (table === "dealers") return { data: [{ id: "d", user_id: h.actor, club_id: "club-a", status: "active" }] };
    if (table === "profiles") return { data: null };
    const row = { ...shift, club_id: filters.club_id || shift.club_id };
    return { data: single ? row : [row] };
  });
});
afterEach(cleanup);

it("does not reuse linked clubs after same-account login or during auth refresh", async () => {
  const view = mount(useDealerLink);
  await waitFor(() => expect(view.result.current.dealer?.clubId).toBe("club-a"));
  h.loading = true;
  view.rerender();
  expect(view.result.current.memberships).toEqual([]);
  h.loading = false;
  h.session = { access_token: "fixture-second" };
  h.read.mockReturnValue({ data: [] });
  view.rerender();
  expect(view.result.current.dealer).toBeNull();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  expect(view.result.current.memberships).toEqual([]);
  expect(JSON.stringify(view.client.getQueryCache().getAll().map(q => q.queryKey))).not.toContain("fixture-");
});

it("distinguishes failed membership refresh from a server-confirmed empty list", async () => {
  const view = mount(useDealerLink);
  await waitFor(() => expect(view.result.current.dealer?.dealerId).toBe("d"));
  h.read.mockReturnValue({ error: new Error("connection") });
  await act(async () => { await view.client.invalidateQueries(); });
  await waitFor(() => expect(view.result.current.unavailable).toBe(true));
  expect(view.result.current.dealer).toBeNull();
  h.read.mockReturnValue({ data: [] });
  await act(async () => { await view.result.current.retry(); });
  await waitFor(() => expect(view.result.current.unavailable).toBe(false));
  expect(view.result.current.isDealer).toBe(false);
});

it("keeps demo memberships out of the live account cache", async () => {
  h.source = "mock";
  const view = mount(useDealerLink);
  await waitFor(() => expect(view.result.current.dealer?.userId).toBe("mock-user-001"));
  h.source = "live";
  view.rerender();
  expect(view.result.current.dealer).toBeNull();
  await waitFor(() => expect(view.result.current.dealer?.userId).toBe("a"));
});

it("rejects a membership returned for a different account", async () => {
  h.read.mockReturnValue({ data: [{ id: "d", user_id: "b", club_id: "club-a" }] });
  const view = mount(useDealerLink);
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  expect(view.result.current.dealer).toBeNull();
  expect(view.result.current.unavailable).toBe(true);
  expect(h.read).toHaveBeenCalledTimes(1);
});

function useSchedule(scope: typeof member) {
  const day = useTodayShift(scope, date);
  const week = useWeeklySchedule(scope, date);
  return { day, week };
}
it("requests the exact club and dealer for both schedules and rechecks a replacement session", async () => {
  const view = mount(() => useSchedule(member));
  await waitFor(() => expect(view.result.current.week.isSuccess).toBe(true));
  expect(view.result.current.day.data?.clubId).toBe("club-a");
  for (const [,filters] of h.read.mock.calls) expect(filters).toMatchObject({ dealer_id: "d", club_id: "club-a" });
  expect(h.read).toHaveBeenCalledTimes(2);
  h.session = { access_token: "fixture-second" };
  h.read.mockReturnValue({ error: new Error("unavailable") });
  view.rerender();
  expect(view.result.current.day.data).toBeUndefined();
  expect(view.result.current.week.data).toBeUndefined();
  await waitFor(() => expect(view.result.current.week.isError).toBe(true));
  expect(h.read).toHaveBeenCalledTimes(4);
});

it("aborts the old club's pending reads and ignores their late results", async () => {
  const normal = h.read.getMockImplementation()!;
  const late: Array<(v: unknown) => void> = [];
  h.read.mockImplementation(() => new Promise(done => late.push(done)));
  let scope = member;
  const view = mount(() => useSchedule(scope));
  await waitFor(() => expect(late).toHaveLength(2));
  const signals = h.read.mock.calls.map(args => args[3]);
  h.read.mockImplementation(normal);
  scope = { ...member, clubId: "club-b" };
  view.rerender();
  expect(signals.every(signal => signal?.aborted)).toBe(true);
  await waitFor(() => expect(view.result.current.week.data?.[0]?.clubId).toBe("club-b"));
  await act(async () => { late.forEach(done => done({ data: [shift] })); });
  expect(view.result.current.day.data?.clubId).toBe("club-b");
  expect(view.result.current.week.data?.[0]?.clubId).toBe("club-b");
});

it("will not query a stale dealer identity even on explicit retry", async () => {
  h.actor = "b";
  const view = mount(() => useSchedule(member));
  await act(async () => { await view.result.current.day.refetch(); await view.result.current.week.refetch(); });
  expect(h.read).not.toHaveBeenCalled();
});

it("rejects mismatched rows before any dealer surface can count them", async () => {
  h.read.mockImplementation((_, __, single) => {
    const wrong = { ...shift, club_id: "club-b" };
    return { data: single ? wrong : [wrong] };
  });
  const view = mount(() => useSchedule(member));
  await waitFor(() => expect(view.result.current.week.isFetching).toBe(false));
  expect(view.result.current.day.isError).toBe(true);
  expect(view.result.current.week.isError).toBe(true);
});
