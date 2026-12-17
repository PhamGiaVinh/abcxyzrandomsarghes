import { useMemo } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  type ScheduledForecastPacket,
  useScheduledRotationForecast,
} from "@/hooks/useScheduledRotationForecast";
type ForecastRow = ScheduledForecastPacket["forecast"]["baselineRows"][number];
const reasons: Record<
  ScheduledForecastPacket["forecast"]["excluded"][number]["reason"],
  string
> = {
  closed: "Ca đã đóng",
  shift_ended: "Ca đã kết thúc",
  already_checked_in: "Đã check-in, dùng ca thực tế",
  waiting_for_pool: "Chờ xác nhận vào pool",
  late_unverified: "Chưa xác nhận đến đúng giờ",
  outside_horizon: "Ngoài khoảng dự báo",
  multiple_schedule_windows: "Có lịch ca trùng cần kiểm tra",
  eligibility_blocked: "Chưa đủ điều kiện vào pool",
  eligibility_unavailable: "Chưa đủ dữ liệu điều kiện vào pool",
};
const timeFormat = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
});
const clock = (ms: number) => timeFormat.format(new Date(ms));
export function ScheduledRotationForecastCard(
  { clubId, nowMs, inputKey }: { clubId: string | null; nowMs: number; inputKey?: string },
) {
  const read = useScheduledRotationForecast(clubId, inputKey), data = read.data;
  const tables = useMemo(() => {
    if (!data) return [];
    const group = (rows: ForecastRow[]) => {
      const m = new Map<string, ForecastRow[]>();
      for (const r of rows) {
        m.set(r.targetTableId, [...(m.get(r.targetTableId) ?? []), r]);
      }
      return m;
    };
    const baseline = group(data.forecast.baselineRows),
      conditional = group(data.forecast.ifArrivalsOnTimeRows),
      locked = new Set(data.forecast.retainedLockedTableIds);
    return [...new Set([...baseline.keys(), ...conditional.keys(), ...locked])]
      .map((id) => ({
        id,
        locked: locked.has(id),
        baseline: baseline.get(id) ?? [],
        conditional: conditional.get(id) ?? [],
      }));
  }, [data]);
  const arrivals = useMemo(
    () =>
      new Map(data?.scheduledArrivals.map((a) => [a.assignmentId, a]) ?? []),
    [data],
  );
  const outgoingName = (p: ForecastRow["outgoing"]) =>
    !p
      ? null
      : p.kind === "attendance"
      ? data?.attendanceNames[p.attendanceId]
      : arrivals.get(p.scheduleAssignmentId)?.fullName;
  const scenario = (label: string, rows: ForecastRow[]) => (
    <div className="min-w-0 rounded-lg border border-border/60 p-2.5">
      <h5 className="mb-2 text-xs font-semibold text-muted-foreground">
        {label}
      </h5>
      <ol className="space-y-2">
        {rows.map((r) => (
          <li key={r.previewRound} className="min-w-0 text-xs">
            <div className="flex flex-wrap justify-between gap-1 text-muted-foreground">
              <span>
                {r.previewRound === 0
                  ? "Tiếp theo"
                  : `Dự kiến lượt ${r.previewRound + 1}`}
              </span>
              <span className="tabular-nums">
                {r.plannedReliefAtMs === null
                  ? "—"
                  : clock(r.plannedReliefAtMs)}
              </span>
            </div>
            <p className="break-words font-medium text-foreground">
              {r.incomingName ?? "Chưa có người thay"}
            </p>
            {r.outgoing && outgoingName(r.outgoing) && (
              <p className="break-words text-muted-foreground">
                Ra: {outgoingName(r.outgoing)}
              </p>
            )}
            {r.incoming?.kind === "scheduled_arrival" && (
              <p className="text-muted-foreground">Vẫn cần check-in</p>
            )}
            {r.delayed && (
              <p className="text-muted-foreground">Dự kiến thay muộn</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
  const age = data
    ? Math.max(0, Math.floor((nowMs - data.forecast.snapshotAtMs) / 1000))
    : 0;
  return (
    <Card
      className="min-w-0 space-y-3 rounded-xl border-border/60 p-3"
      aria-label="Dự báo theo lịch dealer"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Dự báo theo lịch</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            So sánh nguồn hiện tại với lịch dealer sắp đến.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!read.available || read.loading}
          onClick={() => void read.load()}
        >
          {read.loading
            ? (
              <Loader2
                className="mr-1.5 h-3.5 w-3.5 animate-spin"
                aria-hidden="true"
              />
            )
            : <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
          {data ? "Cập nhật dự báo" : "Tải dự báo theo lịch"}
        </Button>
      </div>
      {!clubId && (
        <p className="text-xs text-muted-foreground">
          Chọn một CLB để xem dự báo theo lịch.
        </p>
      )}
      {clubId && !read.available && (
        <p className="text-xs text-muted-foreground">
          Đăng nhập để xem dự báo của CLB đã chọn.
        </p>
      )}
      {read.loading && (
        <p role="status" className="text-xs text-muted-foreground">
          Đang tải dự báo…
        </p>
      )}
      {read.error && (
        <p role="alert" className="text-xs text-destructive">{read.error}</p>
      )}
      {data && (
        <div
          role="region"
          aria-label="Kết quả dự báo"
          tabIndex={0}
          className="max-h-[36rem] space-y-3 overflow-y-auto pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <p className="text-xs text-muted-foreground">
            Dữ liệu lúc {clock(data.forecast.snapshotAtMs)} · {age < 60
              ? `${age} giây trước`
              : `${Math.floor(age / 60)} phút trước`}. Đây là phương án tham
            khảo; dealer vẫn cần check-in.
          </p>
          {data.forecast.partial && (
            <p className="text-xs text-muted-foreground">
              Một số ca chưa đủ dữ liệu; dự báo chưa bao phủ đầy đủ.
            </p>
          )}
          {!tables.length && (
            <p className="text-xs text-muted-foreground">
              Chưa có bàn cần đổi dealer.
            </p>
          )}
          <div className="space-y-3">
            {tables.map((t) => (
              <section key={t.id} className="min-w-0 space-y-2">
                <h4 className="break-words text-sm font-medium">
                  {data.tableNames[t.id]}
                </h4>
                {t.locked && (
                  <p className="text-xs font-medium">
                    Đã CHỐT · giữ lịch hiện tại
                  </p>
                )}
                {(t.baseline.length > 0 || t.conditional.length > 0) && (
                  <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
                    {scenario("Nguồn hiện tại", t.baseline)}
                    {scenario("Nếu đến đúng giờ", t.conditional)}
                  </div>
                )}
              </section>
            ))}
          </div>
          {data.scheduledArrivals.length > 0 && (
            <section className="space-y-1.5 border-t border-border/60 pt-3">
              <h4 className="text-xs font-semibold">Lịch dealer</h4>
              {data.scheduledArrivals.map((a) => {
                const excluded = data.forecast.excluded.find((e) =>
                  e.scheduleAssignmentId === a.assignmentId
                );
                const status = excluded
                  ? reasons[excluded.reason]
                  : a.eligibility.state === "eligible_at"
                  ? "Dự kiến đến đúng giờ"
                  : a.eligibility.state === "blocked"
                  ? "Chưa đủ điều kiện vào pool"
                  : "Chưa đủ dữ liệu";
                return (
                  <p
                    key={a.assignmentId}
                    className="break-words text-xs text-muted-foreground"
                  >
                    {a.fullName} · {clock(a.startAtMs)} · {status}
                  </p>
                );
              })}
            </section>
          )}
          {data.unassignedTables.length > 0 && (
            <section className="space-y-1 border-t border-border/60 pt-3">
              <h4 className="text-xs font-semibold">Bàn chưa có dealer</h4>
              {data.unassignedTables.map((t) => (
                <p
                  key={t.table_session_id}
                  className="break-words text-xs text-muted-foreground"
                >
                  {t.table_name}
                </p>
              ))}
            </section>
          )}
        </div>
      )}
    </Card>
  );
}
