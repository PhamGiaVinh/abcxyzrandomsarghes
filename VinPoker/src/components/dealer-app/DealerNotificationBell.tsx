import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import { useWeeklySchedule } from "@/hooks/dealer/useWeeklySchedule";
import { publishedShifts, useDispatchNotices } from "@/hooks/dealer/useDispatchNotices";
import { localTodayDate } from "@/lib/dealerApp/clock";

export function DealerNotificationBell() {
  const { t } = useTranslation();
  const { dealer, source, loading } = useDealerLink();
  const today = localTodayDate();
  const { rows, enabled, query } = useDispatchNotices(source === "live" && !loading ? dealer : null, true);
  const week = useWeeklySchedule(dealer?.dealerId, today);
  if (!dealer || loading || dealer.status !== "active") return null;
  // A published shift needs confirmation even after every table notice was read.
  const shifts = week.isSuccess && !week.isPaused && !week.isError
    ? publishedShifts(week.data, dealer, today).length : undefined;
  const unread = enabled && query.isSuccess && !query.isPaused
    ? rows.filter(row => !row.seen).length : undefined;
  const count = enabled ? unread : shifts;
  const label = enabled ? [
    t("dispatch.alerts"),
    unread !== undefined && t("dispatch.unreadTables") + " " + unread,
    shifts !== undefined && t("dispatch.weekShifts") + " " + shifts,
  ].filter(Boolean).join(" · ") : t("dealer.nav.schedule") + (shifts ? " (" + shifts + ")" : "");

  return (
    <Link to={enabled ? "/dealer/messages?view=alerts" : "/dealer/week"}
      aria-label={label} title={label}
      className="relative grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-primary">
      <Bell className="size-[18px]" aria-hidden />
      {count !== undefined && count > 0 && <span aria-hidden className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
        {count > 9 ? "9+" : count}
      </span>}
      {enabled && !!shifts && <span aria-hidden className="absolute bottom-1 right-1 size-2 rounded-full bg-primary ring-2 ring-card" />}
    </Link>
  );
}
