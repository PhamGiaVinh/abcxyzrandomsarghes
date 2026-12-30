import { matchesWeek } from "@/lib/dealerApp/scheduleScope";
import { useScheduleDate } from "../DealerSchedule";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import { useWeeklySchedule } from "@/hooks/dealer/useWeeklySchedule";
import { localTodayDate, addDays } from "@/lib/dealerApp/clock";
import { weekDates, buildWeekCells, weekSummary } from "@/lib/dealerApp/selectors";
import { WeekSummaryCard } from "./WeekSummaryCard";
import { WeekShiftList } from "./WeekShiftList";
import { RequestShiftDialog } from "../RequestShiftDialog";
import { DealerNotLinkedScreen } from "../DealerNotLinkedScreen";

function dm(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function WeeklyScheduleScreen() {
  const { t } = useTranslation();
  const { dealer, isDealer, loading } = useDealerLink();
  const today = localTodayDate();
  const [anchor, setAnchor] = useScheduleDate();
  const query = useWeeklySchedule(dealer?.dealerId, anchor);

  if (loading) return <Skeleton className="h-64 w-full rounded-2xl" />;
  if (!isDealer) return <DealerNotLinkedScreen />;

  const shifts = query.data;
  const failed = query.isError || query.isPaused || (shifts && !matchesWeek(shifts, dealer, anchor));
  const dates = weekDates(anchor);
  const rangeLabel = `${dm(dates[0])} – ${dm(dates[6])}/${dates[6].slice(0, 4)}`;

  return (
    <div>
      <h1 className="text-xl font-display font-bold text-foreground mb-3">{t("dealer.week.title", "Lịch tuần")}</h1>

      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={() => setAnchor(addDays(anchor, -7))}
          aria-label={t("dealer.week.prevWeek")}
          className="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-card border border-border text-muted-foreground hover:text-primary"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 text-center bg-card border border-primary/20 rounded-xl py-2.5 font-bold text-sm">
          {rangeLabel}
        </div>
        <button
          onClick={() => setAnchor(addDays(anchor, 7))}
          aria-label={t("dealer.week.nextWeek")}
          className="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-card border border-border text-muted-foreground hover:text-primary"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {failed ? (
        <div className="rounded-xl border bg-card p-4 text-center">
          <p role="alert">{t("dealer.day.readError")}</p>
          <button type="button" className="min-h-11 px-4 font-semibold underline" disabled={query.isFetching}
            onClick={() => void query.refetch()}>{t("common.retry")}</button>
        </div>
      ) : query.isLoading || !shifts || !dealer ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <>
          <WeekSummaryCard summary={weekSummary(shifts, anchor)} />
          <WeekRequests key={[dealer.clubId, dealer.dealerId, dates[0]].join(":")}
            dealerId={dealer.dealerId} cells={buildWeekCells(shifts, dates, today)} />
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#E6B84C]/30 bg-card p-3 text-[12px] text-muted-foreground">
            <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#E6B84C]" />
            {t("dealer.week.hint", "Bấm vào một ngày để đăng ký ca mong muốn hoặc xin nghỉ.")}
          </div>
        </>
      )}
    </div>
  );
}

function WeekRequests({ dealerId, cells }: { dealerId: string; cells: ReturnType<typeof buildWeekCells> }) {
  const [date, setDate] = useState<string>();
  return <>
    <WeekShiftList cells={cells} onPickDate={setDate} />
    <RequestShiftDialog dealerId={dealerId} open={!!date}
      onOpenChange={open => { if (!open) setDate(undefined); }} initialDate={date} />
  </>;
}
