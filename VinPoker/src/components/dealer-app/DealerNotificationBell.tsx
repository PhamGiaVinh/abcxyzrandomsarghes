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
  const { rows, enabled } = useDispatchNotices(source === "live" && !loading ? dealer : null, true);
  const week = useWeeklySchedule(dealer?.dealerId, today);
  if (!dealer || loading || dealer.status !== "active") return null;
  const published = week.isError || week.isPaused ? 0 : publishedShifts(week.data ?? [], dealer, today).length;
  const count = published + rows.filter(n => !n.seen).length;
  return (
    <Link to={enabled ? "/dealer/messages?view=alerts" : "/dealer/week"}
      aria-label={t(enabled ? "dispatch.alerts" : "dealer.nav.schedule") + (count ? " (" + count + ")" : "")}
      className="relative grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-primary">
      <Bell className="size-[18px]" />
      {count > 0 && <span aria-hidden className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
        {count > 9 ? "9+" : count}
      </span>}
    </Link>
  );
}
