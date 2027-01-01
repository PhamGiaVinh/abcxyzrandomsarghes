import { useTranslation } from "react-i18next";
import { AttendanceReadError, Duration, useAttendanceOnline } from "./AttendanceDetails";
import { CalendarDays, Clock3 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTime } from "@/lib/format";
import { useStaffLink } from "@/hooks/staff/useStaffLink";
import { useStaffAttendance } from "@/hooks/staff/useStaffAttendance";
import { StaffNotLinkedScreen } from "../StaffNotLinkedScreen";

export function StaffAttendanceScreen() {
  const { t, i18n } = useTranslation();
  const online = useAttendanceOnline();
  const { staff, isStaff, loading } = useStaffLink();
  const { rows, isLoading, isError, isPaused, scopeError, refetch, isFetching } = useStaffAttendance(staff);

  if (loading || isLoading) return <AttendanceSkeleton />;
  if (!isStaff || !staff) return <StaffNotLinkedScreen />;
  if (isError || scopeError || isPaused || !online) {
    return <AttendanceReadError scope={scopeError} retry={refetch} busy={isFetching} offline={isPaused || !online} />;
  }

  const formatShortDate = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, {
    timeZone: "Asia/Ho_Chi_Minh", month: "2-digit", day: "2-digit",
  });

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-display font-bold text-foreground">{t("staffNav.attendance")}</h1>
        <p className="text-[13px] text-muted-foreground">{t("staffTime.history")}</p>
      </div>

      {rows.length === 0 ? (
        <Card className="p-5 border-border text-center text-sm text-muted-foreground">{t("staffTime.empty")}</Card>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const open = row.status === "checked_in" && !row.checkOutTime;
            return (
              <Card key={row.id} className="p-3 border-border bg-card">
                <div className="flex items-start gap-3">
                  <span className="grid place-items-center w-10 h-10 rounded-xl bg-muted text-muted-foreground shrink-0">
                    <CalendarDays className="w-5 h-5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-foreground">{formatShortDate(row.checkInTime)}</div>
                      <span className={open ? "text-[11px] font-bold text-primary" : "text-[11px] text-muted-foreground"}>
                        {t(open ? "staffTime.open" : "staffTime.closed")}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <Clock3 className="w-3.5 h-3.5" />
                        <time dateTime={row.checkInTime}>{formatTime(row.checkInTime)}</time>
                        {row.checkOutTime && <>– <time dateTime={row.checkOutTime}>
                          {formatTime(row.checkOutTime)}
                          {formatShortDate(row.checkOutTime) !== formatShortDate(row.checkInTime)
                            && " · " + formatShortDate(row.checkOutTime)}
                        </time></>}
                      </span>
                      {!open && <span><Duration minutes={row.totalWorkedMinutesToday} /></span>}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AttendanceSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-12 w-36 rounded-lg" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-20 rounded-xl" />
      ))}
    </div>
  );
}
