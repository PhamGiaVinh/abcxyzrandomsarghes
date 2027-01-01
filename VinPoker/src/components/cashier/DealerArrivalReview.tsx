import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ScheduleArrival } from "@/components/dealer-app/day/ScheduleArrival";
import { usePublishedDealerSchedule } from "@/hooks/usePublishedDealerSchedule";
import { localTodayDate } from "@/lib/dealerApp/clock";
import { formatArrivalTime, formatShiftTimestamp } from "@/lib/dealerApp/selectors";

export function DealerArrivalReview({ clubId }: { clubId: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => localTodayDate());
  return (
    <section className="rounded-xl border p-3 text-sm">
      <Button type="button" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        Đối chiếu giờ vào ca
      </Button>
      {open && (
        <div className="mt-3 space-y-3">
          <label className="flex flex-wrap items-center gap-2">
            Ngày theo lịch
            <input className="rounded-md border bg-background px-2 py-1" type="date" value={date}
              onChange={event => setDate(event.target.value)} />
          </label>
          {date && <ArrivalRows key={date} clubId={clubId} date={date} />}
        </div>
      )}
    </section>
  );
}

function ArrivalRows({ clubId, date }: { clubId: string; date: string }) {
  const { daysByDate, error, loading, refetch } = usePublishedDealerSchedule(clubId, [date]);
  const rows = daysByDate[date]?.assignments;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground">Số phút muộn tính từ đầu ca theo lịch. Giờ bắt đầu công chỉ hiện khi đối chiếu được ca đang mở.</p>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={refetch}>Tải lại</Button>
      </div>
      {loading ? <p role="status">Đang tải lịch…</p>
        : error ? <p role="alert">{error}</p>
        : !rows?.length ? <p>Không có ca đã phát hành cho ngày này.</p>
        : rows.map(row => (
          <div key={row.id} className="grid gap-2 border-t pt-3 tabular-nums sm:grid-cols-3">
            <div className="break-words"><strong>{row.dealerName}</strong> · Ca {formatArrivalTime(row.scheduledStartAt)}</div>
            <ScheduleArrival scheduledStartAt={row.scheduledStartAt} checkedInAt={row.arrivalAt} />
            <span>Bắt đầu công <b>{row.payrollStartAt ? formatShiftTimestamp(row.payrollStartAt, row.scheduledStartAt) : "—"}</b></span>
          </div>
        ))}
    </>
  );
}
