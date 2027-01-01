import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { formatHm } from "@/lib/dealerApp/selectors";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useTableArrival } from "@/hooks/dealer/useTableArrival";

function ArrivalTime({ value }: { value: string }) {
  if (!Number.isFinite(Date.parse(value))) return null;
  return <time className="font-medium tabular-nums" dateTime={value}>{formatHm(value)}</time>;
}

export function TableArrivalCard({ dealerId, clubId, actor, dispatchKey }: {
  dealerId?: string; clubId?: string; actor?: string | null; dispatchKey?: string;
}) {
  const { t } = useTranslation();
  const { live, access, query, acknowledge, confirm } = useTableArrival(dealerId, clubId);
  // Navigation is a focus hint only. Never render a notice as a live assignment.
  const selected = dispatchKey ? query.data?.rows.find(row => JSON.stringify([
    actor, clubId, dealerId, row.assignment_id, row.table_session_id, row.attendance_id,
    row.dispatch_at, row.incoming,
  ]) === dispatchKey) : undefined;
  const destination = useRef<HTMLDivElement>(null);
  const focused = useRef<string>();
  useEffect(() => {
    if (!dispatchKey || focused.current === dispatchKey || !destination.current) return;
    focused.current = dispatchKey;
    destination.current.scrollIntoView?.({ block: "center" });
    destination.current.focus({ preventScroll: true });
  });
  if (!live || !access.visible) return null;
  if (!access.online) return <Card className="my-3 p-4"><p role="alert" className="text-sm">{t("dealer.arrival.offline")}</p></Card>;
  if (query.isLoading) return <p role="status" className="my-3 text-sm text-muted-foreground">{t("dealer.arrival.loading", "Đang tải phân công bàn…")}</p>;
  if (query.isError || query.isPaused) return (
    <Card className="my-3 p-4">
      <p role="alert" className="text-sm">{t("dealer.arrival.loadFailed", "Chưa tải được phân công bàn.")}</p>
      <Button variant="outline" className="mt-2" onClick={() => void query.refetch()}>{t("common.retry", "Thử lại")}</Button>
    </Card>
  );
  if (!query.data) return null;
  const { rows, duty, observed } = query.data;
  const changed = dispatchKey && !selected ? (
    <div ref={destination} tabIndex={-1} role="status" className="my-3 rounded-xl border border-primary/40 bg-card p-4 text-sm">
      {t("dispatch.changed")}
    </div>
  ) : null;
  if (!rows.length && !duty) return changed;
  const submitted = acknowledge.variables;
  const target = rows.find(row => !row.acknowledged_at && row.assignment_id === submitted?.assignment_id &&
    row.table_session_id === submitted.table_session_id && row.attendance_id === submitted.attendance_id &&
    row.dispatch_at === submitted.dispatch_at);
  const timer = duty && observed && (
    <dl className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
      <div>
        <dt className="text-sm font-semibold">{t("dealer.duty." + duty.kind)}</dt>
        <dd className="text-xs text-muted-foreground">
          <ArrivalTime value={duty.started} /> – <ArrivalTime value={observed} />
        </dd>
      </div>
      <div>
        <dt className="sr-only">{t("dealer.duty.elapsed")}</dt>
        <dd className="text-xl font-bold tabular-nums">{t("dealer.duty.minutes", { count: duty.minutes })}</dd>
      </div>
    </dl>
  );
  if (!rows.length) return <>{changed}<Card className="my-3 px-4 pb-4 [&>dl]:border-0">{timer}</Card></>;
  return (
    <div className="my-3 space-y-2">
      {changed}
      {rows.map((arrival) => (
        <Card key={`${arrival.assignment_id}:${arrival.attendance_id}:${arrival.dispatch_at}`} ref={arrival === selected ? destination : undefined}
          tabIndex={arrival === selected ? -1 : undefined}
          className={"p-4 space-y-2 break-words" + (arrival === selected ? " ring-2 ring-primary" : "")}>
          {arrival === selected && <p className="text-sm font-semibold text-primary">{t("dispatch.selected")}</p>}
          <h2 className="text-lg font-bold">{arrival.table_name}</h2>
          {arrival.incoming ? <p className="text-sm">{t("dealer.arrival.upcoming", "Phân công tiếp theo")}</p> : (
            <p className="text-sm">{t("dealer.arrival.current", "Phân công hiện tại")}</p>
          )}
          <p className="text-sm text-muted-foreground">{t("dealer.arrival.dispatched", "Điều phối")} · <ArrivalTime value={arrival.dispatch_at} /></p>

          {arrival.acknowledged_at ? (
            <p role="status" className="text-sm font-semibold"><span>{t("dealer.arrival.confirmed", "Đã xác nhận đến bàn")}</span> · <ArrivalTime value={arrival.acknowledged_at} /></p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">{t("dealer.arrival.hint", "Bấm khi bạn đã đến bàn. Bàn giao vẫn theo lịch xoay.")}</p>
              <Button className="h-auto min-h-11 w-full whitespace-normal" disabled={acknowledge.isPending || query.isFetching}
                onClick={() => { void confirm(arrival); }}>
                {acknowledge.isPending && arrival === target ? t("dealer.arrival.sending", "Đang xác nhận…") : t("dealer.arrival.ready", "Sẵn sàng — đã đến bàn")}
              </Button>
              {acknowledge.isError && arrival === target && <p role="alert" className="text-sm text-destructive">
                {t("dealer.arrival.failed", "Chưa xác nhận được. Kiểm tra lại phân công rồi thử lại.")}
              </p>}
            </div>
          )}
          {duty?.assignment === arrival.assignment_id && timer}
        </Card>
      ))}
    </div>
  );
}
