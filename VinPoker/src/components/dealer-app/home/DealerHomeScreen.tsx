import { FEATURES } from "@/lib/featureFlags";
import { DealerHomePay } from "../salary/DealerSalaryScreen";
import { publishedShifts } from "@/hooks/dealer/useDispatchNotices";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import { CalendarCheck, Clock, Moon, Bell, CalendarX2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import { useTodayShift } from "@/hooks/dealer/useTodayShift";
import { useWeeklySchedule } from "@/hooks/dealer/useWeeklySchedule";
import { localTodayDate } from "@/lib/dealerApp/clock";
import { weekSummary } from "@/lib/dealerApp/selectors";
import { matchesDealer, matchesWeek } from "@/lib/dealerApp/scheduleScope";
import { DEALER_GOLD, DEALER_TZ_OFFSET_MINUTES } from "@/lib/dealerApp/constants";
import { TodayShiftCard } from "./TodayShiftCard";
import { TableArrivalCard } from "./TableArrivalCard";
import { QuickActionGrid } from "./QuickActionGrid";
import { UpcomingShiftList } from "./UpcomingShiftList";
import { DealerNotLinkedScreen } from "../DealerNotLinkedScreen";

interface Stat {
  Icon: LucideIcon;
  value: string;
  label: string;
  gold?: boolean;
  night?: boolean;
}

function useClubDay() {
  const [today, setToday] = useState(localTodayDate);
  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      const date = localTodayDate();
      setToday(date);
      const nextDay = Date.parse(date + "T00:00:00Z") + 86_400_000 - DEALER_TZ_OFFSET_MINUTES * 60_000;
      timer = window.setTimeout(update, Math.max(1, nextDay - Date.now()));
    };
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, []);
  return today;
}

export function DealerHomeScreen({ dispatchKey }: { dispatchKey?: string }) {
  const { t } = useTranslation();
  const link = useDealerLink();
  const { dealer, isDealer, loading: linkLoading } = link;
  const today = useClubDay();
  const day = useTodayShift(dealer, today);
  const week = useWeeklySchedule(dealer, today);

  const arrival = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dispatchKey && !linkLoading && window.location.hash === "#table-arrivals") {
      arrival.current?.scrollIntoView({block:"center"});
      arrival.current?.focus({preventScroll:true});
    }
  }, [linkLoading, dispatchKey]);
  if (linkLoading) return <HomeSkeleton />;
  if (!isDealer) return <DealerNotLinkedScreen />;

  const dayFailed = day.isError || day.isPaused || (!!day.data && (!matchesDealer(day.data, dealer) || day.data.workDate !== today));
  const weekFailed = week.isError || week.isPaused || (week.data && !matchesWeek(week.data, dealer, today));
  const todayShift = dayFailed ? undefined : day.data;
  const weekShifts = weekFailed ? undefined : week.data;
  const summary = weekShifts && weekSummary(weekShifts, today);
  const notif = dealer && weekShifts ? publishedShifts(weekShifts, dealer, today).length : undefined;
  const firstName = (dealer?.fullName ?? "").trim().split(" ").slice(-1)[0] || dealer?.fullName || "";

  const stats: Stat[] = [
    { Icon: CalendarCheck, value: todayShift === undefined ? "—" : todayShift ? "1" : "0", label: t("dealer.home.statToday", "Ca hôm nay") },
    { Icon: Clock, value: summary ? String(summary.totalHours) : "—", label: t("dealer.home.statWeekHours", "Giờ tuần này") },
    { Icon: Moon, value: summary ? String(summary.nightShifts) : "—", label: t("dealer.home.statNight", "Ca đêm"), night: true },
    { Icon: Bell, value: notif === undefined ? "—" : String(notif), label: t("dispatch.shift"), gold: true },
  ];

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-xl font-display font-bold text-foreground">
          {t("dealer.home.greeting", "Chào {{name}}", { name: firstName })}
        </h1>
        <p className="text-[13px] text-muted-foreground">
          {t("dealer.home.greetingSub", "Chúc bạn một ngày làm việc hiệu quả.")}
        </p>
      </div>

      {(dayFailed || weekFailed) && <Card className="mb-3 flex flex-wrap items-center justify-between gap-2 p-3">
        <p role="alert" className="text-sm">{t("dealer.day.readError")}</p>
        <button className="min-h-11 px-2 font-semibold text-primary underline"
          disabled={!!((dayFailed && day.isFetching) || (weekFailed && week.isFetching))}
          onClick={() => {
            if (dayFailed) void day.refetch();
            if (weekFailed) void week.refetch();
          }}>{t("common.retry")}</button>
      </Card>}
      {dayFailed ? null : todayShift === undefined ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : todayShift ? (
        <TodayShiftCard shift={todayShift} />
      ) : (
        <NoShiftCard />
      )}

      <div className="grid grid-cols-2 gap-2 my-3">
        {stats.map((s, i) => (
          <div key={i} className="bg-card border border-border rounded-xl p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <s.Icon
                className={s.night ? "w-3.5 h-3.5 text-[hsl(var(--ds-active))]" : "w-3.5 h-3.5 text-primary"}
                style={s.gold ? { color: DEALER_GOLD } : undefined}
              />
              {s.label}
            </div>
            <div className="text-lg font-display font-bold text-foreground mt-1">
              {s.value}
            </div>
          </div>
        ))}
      </div>

      <div ref={arrival} id="table-arrivals" tabIndex={-1} className="scroll-mt-20">
        <TableArrivalCard dispatchKey={dispatchKey} actor={dealer?.userId} clubId={dealer?.clubId} key={dealer?.dealerId} dealerId={dealer?.dealerId} />
      </div>
      {FEATURES.dealerSelfSalary && link.source === "live" && dealer?.status === "active" && <DealerHomePay link={link} />}
      <QuickActionGrid />
      {weekShifts && <UpcomingShiftList shifts={weekShifts} today={today} />}
    </div>
  );
}

function NoShiftCard() {
  const { t } = useTranslation();
  return (
    <Card className="p-6 flex flex-col items-center text-center gap-2 border-border">
      <CalendarX2 className="w-8 h-8 text-muted-foreground" />
      <div className="text-sm font-bold text-foreground">{t("dealer.home.noShiftToday", "Hôm nay bạn không có ca")}</div>
      <p className="text-xs text-muted-foreground">
        {t("dealer.home.noShiftHint", "Kiểm tra lịch tuần để xem các ca sắp tới.")}
      </p>
    </Card>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-12 w-40 rounded-lg" />
      <Skeleton className="h-40 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
