import { useClubDay } from "@/hooks/dealer/useClubDay";
import { createContext, useContext, useState } from "react";
import { NavLink, Outlet, useMatch } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { localTodayDate } from "@/lib/dealerApp/clock";

type DateChoice = [string, (date: string) => void];
const ScheduleDate = createContext<DateChoice | null>(null);

export function useScheduleDate(): DateChoice {
  const shared = useContext(ScheduleDate);
  const local = useState(localTodayDate);
  return shared ?? local;
}

export function DealerSchedule() {
  const today = useClubDay();
  const [chosen, setChosen] = useState<string>();
  const date: DateChoice = [chosen ?? today, setChosen];
  const match = useMatch("/dealer/:period");
  const { t } = useTranslation();
  const schedule = match?.params.period === "day" || match?.params.period === "week";
  return <ScheduleDate.Provider value={date}>
    {schedule && <nav aria-label={t("dealer.nav.schedule")} className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-border bg-card p-1">
      {(["day","week"] as const).map(period => (
        <NavLink key={period} to={"/dealer/"+period} className={({isActive}) =>
          "grid min-h-11 place-items-center rounded-lg text-sm font-semibold "+(isActive?"bg-primary/15 text-primary":"text-muted-foreground")}>
          {t("dealer.nav."+period)}
        </NavLink>
      ))}
    </nav>}
    <Outlet />
  </ScheduleDate.Provider>;
}
