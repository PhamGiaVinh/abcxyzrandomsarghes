import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
const text = z.string().min(1), time = z.number().finite().nonnegative();
const participant = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("attendance"), attendanceId: text }),
  z.object({
    kind: z.literal("scheduled_arrival"),
    dealerId: text,
    scheduleAssignmentId: text,
    expectedArrivalAtMs: time,
    requiresCheckIn: z.literal(true),
  }),
]);
const row = z.object({
  targetTableId: text,
  previewRound: z.number().int().min(0).max(2),
  outgoing: participant.nullable(),
  incoming: participant.nullable(),
  incomingName: text.nullable(),
  plannedReliefAtMs: time.nullable(),
  announceAtMs: time.nullable(),
  delayed: z.boolean(),
  tierMatched: z.boolean(),
});
const reason = z.enum([
  "closed",
  "shift_ended",
  "already_checked_in",
  "waiting_for_pool",
  "late_unverified",
  "outside_horizon",
  "multiple_schedule_windows",
  "eligibility_blocked",
  "eligibility_unavailable",
]);
const packet = z.object({
  kind: z.literal("scheduled_rotation_forecast_v1"),
  actorId: z.string().uuid(),
  clubId: z.string().uuid(),
  requestId: z.string().uuid(),
  forecast: z.object({
    kind: z.literal("conditional_scheduled_arrivals"),
    executable: z.literal(false),
    snapshotAtMs: time,
    horizonAtMs: time,
    baselineRows: z.array(row),
    ifArrivalsOnTimeRows: z.array(row),
    retainedLockedTableIds: z.array(text),
    excluded: z.array(
      z.object({ scheduleAssignmentId: text, dealerId: text, reason }),
    ),
    partial: z.boolean(),
  }),
  tableNames: z.record(text),
  attendanceNames: z.record(text),
  scheduledArrivals: z.array(z.object({
    assignmentId: text,
    dealerId: text,
    fullName: text,
    startAtMs: time,
    endAtMs: time,
    state: z.enum(["published", "confirmed", "checked_in", "closed"]),
    late: z.boolean(),
    eligibility: z.object({
      state: z.enum(["eligible_at", "blocked", "unavailable"]),
    }),
  })),
  unassignedTables: z.array(
    z.object({ id: text, table_session_id: text, table_name: text }),
  ),
  completedAtMs: time,
}).refine((data) => {
  const f = data.forecast;
  return data.completedAtMs >= f.snapshotAtMs &&
    f.horizonAtMs >= f.snapshotAtMs &&
    [...f.baselineRows, ...f.ifArrivalsOnTimeRows].every((r) =>
      !!data.tableNames[r.targetTableId]
    ) &&
    f.retainedLockedTableIds.every((id) => !!data.tableNames[id]) &&
    [...f.baselineRows, ...f.ifArrivalsOnTimeRows].every((r) =>
      (r.incoming === null) === (r.incomingName === null) &&
      [r.incoming, r.outgoing].every((p) =>
        p === null ||
        (p.kind === "attendance"
          ? !!data.attendanceNames[p.attendanceId]
          : data.scheduledArrivals.some((a) =>
            a.assignmentId === p.scheduleAssignmentId &&
            a.dealerId === p.dealerId
          ))
      )
    ) &&
    f.excluded.every((e) =>
      data.scheduledArrivals.some((a) =>
        a.assignmentId === e.scheduleAssignmentId && a.dealerId === e.dealerId
      )
    );
});
export type ScheduledForecastPacket = z.infer<typeof packet>;
interface ReadState {
  generation: number;
  loading: boolean;
  error: string | null;
  data: ScheduledForecastPacket | null;
}
const UNAVAILABLE = "Chưa tải được dự báo. Vui lòng thử lại.";
export function useScheduledRotationForecast(clubId: string | null) {
  const { user, session, loading: authLoading } = useAuth();
  const actorId = user?.id, token = session?.access_token;
  const key = JSON.stringify([
    actorId ?? null,
    sessionReadEpoch(session),
    clubId,
  ]);
  const scope = useRef({ key, generation: 0 });
  if (scope.current.key !== key) {
    scope.current = { key, generation: scope.current.generation + 1 };
  }
  const generation = scope.current.generation;
  const pending = useRef<
    | { generation: number; requestId: string; controller: AbortController }
    | null
  >(null);
  const [state, setState] = useState<ReadState>({
    generation: -1,
    loading: false,
    error: null,
    data: null,
  });
  useEffect(() => () => {
    if (pending.current?.generation === generation) {
      pending.current.controller.abort();
    }
  }, [generation]);
  const available = !!actorId && !!token && !!clubId && !authLoading;
  const load = async () => {
    if (!available) return;
    pending.current?.controller.abort();
    const requestId = crypto.randomUUID(), controller = new AbortController();
    pending.current = { generation, requestId, controller };
    const current = () =>
      scope.current.generation === generation &&
      pending.current?.requestId === requestId && !controller.signal.aborted;
    setState({ generation, loading: true, error: null, data: null });
    try {
      const { data, error } = await supabase.functions.invoke(
        "scheduled-rotation-forecast",
        {
          body: {
            kind: "scheduled_rotation_forecast_v1",
            expected_actor_id: actorId,
            expected_club_id: clubId,
            request_id: requestId,
          },
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        },
      );
      if (!current()) return;
      if (error) throw error;
      const parsed = packet.safeParse(data);
      if (
        !parsed.success || parsed.data.actorId !== actorId ||
        parsed.data.clubId !== clubId || parsed.data.requestId !== requestId
      ) throw new Error("forecast_scope_invalid");
      setState({ generation, loading: false, error: null, data: parsed.data });
    } catch (error) {
      if (!current()) return;
      const status = error && typeof error === "object" && "context" in error &&
          error.context instanceof Response
        ? error.context.status
        : null;
      setState({
        generation,
        loading: false,
        data: null,
        error: status === 401 || status === 403
          ? "Phiên đăng nhập hoặc quyền CLB đã thay đổi. Vui lòng kiểm tra lại."
          : UNAVAILABLE,
      });
    }
  };
  const visible = state.generation === generation && available;
  return {
    available,
    load,
    data: visible ? state.data : null,
    loading: visible && state.loading,
    error: visible ? state.error : null,
  };
}
