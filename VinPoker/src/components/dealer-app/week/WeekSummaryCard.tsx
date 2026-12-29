import { useTranslation } from "react-i18next";
import type { WeekSummaryView } from "@/types/dealerApp";

export function WeekSummaryCard({ summary }: { summary: WeekSummaryView }) {
  const { t } = useTranslation();
  return (
    <dl className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-card p-4 mb-3">
      {[
        [t("dealer.week.totalHours"), summary.totalHours],
        [t("dealer.week.days"), summary.daysWorked],
        [t("dealer.home.statNight"), summary.nightShifts],
      ].map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col justify-between gap-1">
          <dt className="break-words text-xs text-muted-foreground">{label}</dt>
          <dd className="text-xl font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
