import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: { id: "actor-a" } as { id: string } | null, read: vi.fn(), inventoryRead: vi.fn(), subscription: vi.fn(), callbacks: [] as Array<() => void> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock("@/lib/featureFlags", async importOriginal => ({
  FEATURES: { ...(await importOriginal<typeof import("@/lib/featureFlags")>()).FEATURES, floorTableControlV3: true },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (_name: string, args: { p_club_id: string }) => ({ abortSignal: (signal: AbortSignal) => state.inventoryRead(args.p_club_id, signal) }),
  from: () => {
    let ids: string[] = [];
    let selection = "";
    const filters: Array<[string, string, unknown]> = [];
    const query = {
      select: (value: string) => { selection = value; return query; },
      eq: (column: string, value: unknown) => { filters.push([column, "eq", value]); return query; }, is: () => query,
      in: (_column: string, values: string[]) => { ids = values; return query; },
      gte: () => query, neq: () => query,
      not: (column: string, operator: string, value: unknown) => { filters.push([column, "not." + operator, value]); return query; },
      order: () => query,
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve(state.read(ids, { selection, filters })).then(resolve, reject),
    };
    return query;
  },
  channel: () => {
    const tables: string[] = [];
    const channel = {
      on: (_kind: string, filter: { table: string }, callback: () => void) => { tables.push(filter.table); state.callbacks.push(callback); return channel; },
      subscribe: (listener: (status: string) => void) => { state.subscription(listener, tables); return channel; },
    };
    return channel;
  },
  removeChannel: vi.fn(),
} }));

import { useActiveAssignmentsWithTimeline, useCheckedInDealers, useDealerOperationalTables, useSwingConfigs, useTodayCheckedOutDealers } from "./useDealerSwing";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}
function rows(id: string) {
  return { data: [{ id, dealer_id: id, check_in_time: "2026-10-10T00:00:00Z" }], error: null };
}

describe("Dealer production read scope", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  beforeEach(() => {
    state.user = { id: "actor-a" };
    state.read.mockReset();
    state.callbacks = [];
    state.read.mockImplementation((ids: string[]) => rows(ids[0]));
  });

  it("excludes actively checked-in dealers from checkout history using a valid club-scoped embedded read", async () => {
    state.read.mockImplementation((_ids, query) => {
      const active = query.filters.some(([column, operator, value]: [string, string, unknown]) =>
        column === "status" && operator === "eq" && value === "checked_in");
      if (active && !query.selection.includes("dealers!inner(club_id)")) {
        return { data: null, error: { code: "PGRST108", message: "dealers is not an embedded resource in this request" } };
      }
      if (active) return { data: [{ dealer_id: "active-dealer" }], error: null };
      expect(query.filters).toContainEqual(["dealer_id", "not.in", "(active-dealer)"]);
      return rows("checked-out-dealer");
    });
    const hook = renderHook(() => useTodayCheckedOutDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("checked-out-dealer"));
    expect(hook.result.current.error).toBeNull();
  });

  it("surfaces an active-attendance read error without treating it as no active dealers", async () => {
    state.read.mockResolvedValue({ data: null, error: { message: "active attendance unavailable" } });
    const hook = renderHook(() => useTodayCheckedOutDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.error).toBe("active attendance unavailable"));
    expect(state.read).toHaveBeenCalledOnce();
    expect(hook.result.current.data).toEqual([]);
  });

  it("keeps inventory events and polling active when session tables are unavailable", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    state.inventoryRead.mockReset().mockResolvedValue({ data: [], error: null });
    state.subscription.mockClear();
    const hook = renderHook(() => useDealerOperationalTables(["club-a"], true));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const channels = state.subscription.mock.calls;
    expect(channels.map(([, tables]) => tables)).toEqual([
      ["dealer_assignments"], ["game_tables"], ["table_sessions"], ["tournament_tables"],
    ]);
    await act(async () => {
      for (const [notify, [table]] of channels) {
        notify(["game_tables", "dealer_assignments"].includes(table) ? "SUBSCRIBED" : "CHANNEL_ERROR");
      }
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(state.inventoryRead).toHaveBeenCalledTimes(2);
    for (const callback of state.callbacks.slice(0, 2)) {
      await act(async () => { callback(); await vi.advanceTimersByTimeAsync(100); });
    }
    expect(state.inventoryRead).toHaveBeenCalledTimes(4);
    await act(async () => { await vi.advanceTimersByTimeAsync(1700); });
    expect(state.inventoryRead).toHaveBeenCalledTimes(5);
    hook.unmount();
    await act(async () => { state.callbacks[0](); await vi.advanceTimersByTimeAsync(2100); });
    expect(state.inventoryRead).toHaveBeenCalledTimes(5);
  });

  it("bounds a stalled Swing inventory read and resumes reconciliation after backoff", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    state.inventoryRead.mockReset()
      .mockImplementationOnce((_clubId: string, signal: AbortSignal) => new Promise(resolve => {
        signal.addEventListener("abort", () => resolve({ data: null, error: { message: "inventory timed out" } }), { once: true });
      }))
      .mockResolvedValue({ data: [], error: null });
    const hook = renderHook(() => useDealerOperationalTables(["club-a"], true));
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(state.inventoryRead).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(hook.result.current.error).toBe("inventory timed out");
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(state.inventoryRead).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(state.inventoryRead).toHaveBeenCalledTimes(2);
    expect(hook.result.current.error).toBeNull();
    hook.unmount();
  });

  it("reports a config refresh failure without silently replacing known config with defaults", async () => {
    const hook = renderHook(() => useSwingConfigs(["club-a"]));
    await waitFor(() => expect(hook.result.current.data?.[0]?.id).toBe("club-a"));
    state.read.mockResolvedValue({ data: null, error: { message: "503 config" } });
    await act(async () => { await hook.result.current.refetch(); });
    expect(hook.result.current.error).toBe("503 config");
    expect(hook.result.current.data?.[0]?.id).toBe("club-a");
    expect(hook.result.current.loading).toBe(false);
  });

  it("ignores an old config response after changing clubs", async () => {
    const old = deferred<unknown>();
    state.read.mockImplementationOnce(() => old.promise);
    const hook = renderHook(({ ids }) => useSwingConfigs(ids), { initialProps: { ids: ["club-a"] } });
    await waitFor(() => expect(state.read).toHaveBeenCalledOnce());
    hook.rerender({ ids: ["club-b"] });
    await waitFor(() => expect(hook.result.current.data?.[0]?.id).toBe("club-b"));
    await act(async () => { old.resolve(rows("obsolete-a")); });
    expect(hook.result.current.data?.[0]?.id).toBe("club-b");
  });

  it("hides config across actor changes and clears it on logout", async () => {
    const hook = renderHook(() => useSwingConfigs(["club-a"]));
    await waitFor(() => expect(hook.result.current.data?.[0]?.id).toBe("club-a"));
    const next = deferred<unknown>();
    state.read.mockImplementation(() => next.promise);
    state.user = { id: "actor-b" };
    hook.rerender();
    expect(hook.result.current.data).toEqual([]);
    expect(hook.result.current.loading).toBe(true);
    await act(async () => { next.resolve(rows("actor-b-config")); });
    expect(hook.result.current.data[0]?.id).toBe("actor-b-config");
    const count = state.read.mock.calls.length;
    state.user = null;
    hook.rerender();
    expect(hook.result.current.data).toEqual([]);
    expect(hook.result.current.loading).toBe(false);
    expect(state.read).toHaveBeenCalledTimes(count);
  });

  it("keeps config reads on demand without creating subscriptions or polling", async () => {
    renderHook(() => useSwingConfigs(["club-a"]));
    await waitFor(() => expect(state.read).toHaveBeenCalledOnce());
    expect(state.callbacks).toEqual([]);
    vi.useFakeTimers();
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(state.read).toHaveBeenCalledOnce();
  });

  it("hides a prior actor snapshot even when the club selection is unchanged", async () => {
    const pending = deferred<unknown>();
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    state.read.mockImplementation(() => pending.promise);
    state.user = { id: "actor-b" };
    hook.rerender();
    expect(hook.result.current.data).toEqual([]);
    expect(hook.result.current.loading).toBe(true);
    await act(async () => { pending.resolve(rows("actor-b")); });
    expect(hook.result.current.data[0]?.id).toBe("actor-b");
  });

  it("hides club A rows while club B is awaiting its authoritative snapshot", async () => {
    const pending = deferred<unknown>();
    const hook = renderHook(({ ids }) => useCheckedInDealers(ids), { initialProps: { ids: ["club-a"] } });
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("club-a"));
    state.read.mockImplementation(() => pending.promise);
    hook.rerender({ ids: ["club-b"] });
    expect(hook.result.current.data).toEqual([]);
    expect(hook.result.current.loading).toBe(true);
    await act(async () => { pending.resolve(rows("club-b")); });
    expect(hook.result.current.data[0]?.id).toBe("club-b");
  });

  it("keeps a same-club snapshot and error on a failed refresh", async () => {
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("club-a"));
    state.read.mockResolvedValue({ data: null, error: { message: "503 TEST" } });
    await act(async () => { await hook.result.current.refetch(); });
    expect(hook.result.current.data[0]?.id).toBe("club-a");
    expect(hook.result.current.error).toBe("503 TEST");
    expect(hook.result.current.loading).toBe(false);
  });

  it("does not turn a verified same-scope background refresh into initial loading", async () => {
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    const pending = deferred<unknown>();
    state.read.mockImplementation(() => pending.promise);
    act(() => { hook.result.current.refetch(); });
    expect(hook.result.current.loading).toBe(false);
    expect(hook.result.current.data[0]?.id).toBe("club-a");
    await act(async () => { pending.resolve(rows("club-a")); });
  });

  it("does not refetch from a removed subscription after unmount", async () => {
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    const callback = state.callbacks[0];
    const count = state.read.mock.calls.length;
    hook.unmount();
    await act(async () => { callback(); });
    expect(state.read).toHaveBeenCalledTimes(count);
  });

  it("rejects a late snapshot across club A to B to A incarnations", async () => {
    const old = deferred<unknown>();
    state.read.mockImplementationOnce(() => old.promise);
    const hook = renderHook(({ ids }) => useCheckedInDealers(ids), { initialProps: { ids: ["club-a"] } });
    await waitFor(() => expect(state.read).toHaveBeenCalledOnce());
    hook.rerender({ ids: ["club-b"] });
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("club-b"));
    hook.rerender({ ids: ["club-a"] });
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("club-a"));
    await act(async () => { old.resolve(rows("obsolete-a")); });
    expect(hook.result.current.data[0]?.id).toBe("club-a");
  });

  it("clears data and ignores old subscription events after logout", async () => {
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    const callback = state.callbacks[0];
    const count = state.read.mock.calls.length;
    state.user = null;
    hook.rerender();
    expect(hook.result.current.data).toEqual([]);
    expect(hook.result.current.loading).toBe(false);
    await act(async () => { callback(); });
    expect(state.read).toHaveBeenCalledTimes(count);
  });

  it("rejects the first StrictMode lifetime read after the replacement lifetime loads", async () => {
    const old = deferred<unknown>();
    state.read.mockImplementationOnce(() => old.promise);
    const hook = renderHook(() => useCheckedInDealers(["club-a"]), {
      wrapper: ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>,
    });
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("club-a"));
    await act(async () => { old.resolve(rows("obsolete-lifetime")); });
    expect(hook.result.current.data[0]?.id).toBe("club-a");
    expect(hook.result.current.loading).toBe(false);
  });

  it("settles a pending read after unmount without enabling its old event callback", async () => {
    const pending = deferred<unknown>();
    state.read.mockImplementation(() => pending.promise);
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(state.read).toHaveBeenCalledOnce());
    const callback = state.callbacks[0];
    hook.unmount();
    await act(async () => { pending.resolve(rows("after-unmount")); callback(); });
    expect(state.read).toHaveBeenCalledOnce();
  });

  it("coalesces a burst of Realtime invalidations into one trailing authoritative read", async () => {
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    state.read.mockImplementation(() => rows("after-burst"));
    await act(async () => { for (let index = 0; index < 10; index += 1) state.callbacks[0](); });
    await waitFor(() => expect(hook.result.current.data[0]?.id).toBe("after-burst"));
    expect(state.read).toHaveBeenCalledTimes(2);
  });

  it("pauses fallback polling while hidden and refreshes once when visible again", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("visible");
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await waitFor(() => expect(hook.result.current.data).toHaveLength(1));
    vi.useFakeTimers();
    // Recreate this subscription with the timer clock controlled by the test.
    hook.unmount();
    state.read.mockClear();
    const current = renderHook(() => useCheckedInDealers(["club-a"]));
    await act(async () => { await Promise.resolve(); });
    expect(state.read).toHaveBeenCalledOnce();
    visibility.mockReturnValue("hidden");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(120_000); });
    expect(state.read).toHaveBeenCalledOnce();
    visibility.mockReturnValue("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(150); });
    expect(state.read).toHaveBeenCalledTimes(2);
    current.unmount();
  });

  it("pauses background reads offline and coalesces online resume events", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.useFakeTimers();
    const hook = renderHook(() => useCheckedInDealers(["club-a"]));
    await act(async () => { await Promise.resolve(); });
    expect(state.read).toHaveBeenCalledOnce();
    online.mockReturnValue(false);
    await act(async () => { state.callbacks[0](); await vi.advanceTimersByTimeAsync(120_000); });
    expect(state.read).toHaveBeenCalledOnce();
    online.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(state.read).toHaveBeenCalledTimes(2);
    hook.unmount();
    await act(async () => { window.dispatchEvent(new Event("online")); await vi.advanceTimersByTimeAsync(150); });
    expect(state.read).toHaveBeenCalledTimes(2);
  });
});

it("refreshes a disconnected assignment feed after checkout and stops fast polling on reconnect", async () => {
  vi.useFakeTimers();
  try {
    state.user = { id: "actor-a" };
    state.read.mockReset().mockReturnValueOnce({ data: [{ id: "old", table_id: "t" }], error: null })
      .mockReturnValue({ data: [], error: null });
    const view = renderHook(() => useActiveAssignmentsWithTimeline(["club-a"]));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(view.result.current.data).toHaveLength(1);
    const notify = state.subscription.mock.calls.at(-1)![0];
    act(() => notify("CHANNEL_ERROR"));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(view.result.current.data).toEqual([]);
    act(() => notify("SUBSCRIBED"));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const reads = state.read.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(state.read).toHaveBeenCalledTimes(reads);
    view.unmount();
  } finally { vi.useRealTimers(); }
});

it("fences a delayed assignment feed across clubs and avoids overlapping fallback reads", async () => {
  vi.useFakeTimers();
  try {
    state.user = { id: "actor-a" };
    const old = deferred<ReturnType<typeof rows>>();
    state.read.mockReset().mockReturnValueOnce(old.promise).mockReturnValue({ data: [], error: null });
    const view = renderHook((club: string) => useActiveAssignmentsWithTimeline([club]), { initialProps: "a" });
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(state.read).toHaveBeenCalledTimes(1);
    const obsolete = state.subscription.mock.calls.at(-1)![0];
    view.rerender("b");
    await act(async () => { old.resolve(rows("a")); obsolete("SUBSCRIBED"); });
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(state.read.mock.calls.map(([ids]) => ids)).toEqual([["a"], ["b"], ["b"]]);
    expect(view.result.current.data).toEqual([]);
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(state.read).toHaveBeenCalledTimes(3);
  } finally { vi.useRealTimers(); }
});
