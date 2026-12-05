import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({
  user: { id: "a1940000-0000-4000-8000-000000000001" } as { id: string } | null,
  session: { access_token: "local-a" },
  invoke: vi.fn(),
}));
vi.mock(
  "@/hooks/useAuth",
  () => ({
    useAuth: () => ({ user: f.user, session: f.session, loading: false }),
  }),
);
vi.mock(
  "@/integrations/supabase/client",
  () => ({
    supabase: {
      functions: { invoke: (...args: unknown[]) => f.invoke(...args) },
    },
  }),
);
import { useScheduledRotationForecast } from "./useScheduledRotationForecast";
const club = "a1940000-0000-4000-8000-000000000002";
function packet(body: Record<string, unknown>) {
  return {
    kind: body.kind,
    actorId: body.expected_actor_id,
    clubId: body.expected_club_id,
    requestId: body.request_id,
    forecast: {
      kind: "conditional_scheduled_arrivals",
      executable: false,
      snapshotAtMs: 100,
      horizonAtMs: 900100,
      baselineRows: [],
      ifArrivalsOnTimeRows: [],
      retainedLockedTableIds: [],
      excluded: [],
      partial: false,
    },
    tableNames: {},
    attendanceNames: {},
    scheduledArrivals: [],
    unassignedTables: [],
    completedAtMs: 101,
  };
}
beforeEach(() => {
  f.user = { id: "a1940000-0000-4000-8000-000000000001" };
  f.session = { access_token: "local-a" };
  f.invoke.mockReset();
});
afterEach(cleanup);
describe("conditional rotation read scope", () => {
  it("loads only on request using exact actor/club/request contract", async () => {
    f.invoke.mockImplementation(async (_name, { body }) => ({
      data: packet(body),
      error: null,
    }));
    const h = renderHook(() => useScheduledRotationForecast(club));
    expect(f.invoke).not.toHaveBeenCalled();
    await act(async () => h.result.current.load());
    expect(f.invoke).toHaveBeenCalledTimes(1);
    const [name, options] = f.invoke.mock.calls[0];
    expect(name).toBe("scheduled-rotation-forecast");
    expect(options.body).toMatchObject({
      kind: "scheduled_rotation_forecast_v1",
      expected_actor_id: f.user!.id,
      expected_club_id: club,
    });
    expect(h.result.current.data?.clubId).toBe(club);
  });
  it.each(["club", "actor", "session", "logout", "club-return"])(
    "discards pending projection after %s change",
    async (change) => {
      let finish!: (v: unknown) => void;
      let sent!: Record<string, unknown>;
      f.invoke.mockImplementation((_n, { body }) => {
        sent = body;
        return new Promise((r) => {
          finish = r;
        });
      });
      const h = renderHook(({ id }) => useScheduledRotationForecast(id), {
        initialProps: { id: club as string | null },
      });
      act(() => {
        void h.result.current.load();
      });
      if (change === "actor") {
        f.user = {
          id: "a1940000-0000-4000-8000-000000000003",
        };
      }
      if (change === "session") f.session = { access_token: "local-b" };
      if (change === "logout") f.user = null;
      h.rerender({ id: change.startsWith("club") ? null : club });
      if (change === "club-return") h.rerender({ id: club });
      await act(async () => finish({ data: packet(sent), error: null }));
      expect(h.result.current.data).toBeNull();
      expect(h.result.current.loading).toBe(false);
    },
  );
  it.each(["actorId", "clubId", "requestId", "executable"])(
    "rejects mismatched or executable packet %s",
    async (field) => {
      f.invoke.mockImplementation(async (_n, { body }) => {
        const data = packet(body);
        if (field === "executable") data.forecast.executable = true;
        else {(data as Record<string, unknown>)[field] =
            "a1940000-0000-4000-8000-000000000099";}
        return { data, error: null };
      });
      const h = renderHook(() => useScheduledRotationForecast(club));
      await act(async () => h.result.current.load());
      expect(h.result.current.data).toBeNull();
      expect(h.result.current.error).toBeTruthy();
    },
  );
  it("does not request without a selected club or signed-in actor", async () => {
    const h = renderHook(() => useScheduledRotationForecast(null));
    await act(async () => h.result.current.load());
    expect(f.invoke).not.toHaveBeenCalled();
    expect(h.result.current.available).toBe(false);
  });
  it("keeps only latest manual request even when old request resolves last", async () => {
    const pending: Array<() => void> = [];
    f.invoke.mockImplementation((_n, { body }) =>
      new Promise((r) =>
        pending.push(() => r({ data: packet(body), error: null }))
      )
    );
    const h = renderHook(() => useScheduledRotationForecast(club));
    act(() => {
      void h.result.current.load();
      void h.result.current.load();
    });
    await act(async () => pending[1]());
    const latest = h.result.current.data;
    await act(async () => pending[0]());
    expect(h.result.current.data).toBe(latest);
    expect(latest).not.toBeNull();
  });
});
