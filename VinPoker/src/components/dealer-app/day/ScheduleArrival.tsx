import { useTranslation } from "react-i18next";
import { formatHm } from "@/lib/dealerApp/selectors";

type Props = { scheduledStartAt: string; checkedInAt?: string | null };

// Elapsed time on the assignment is separate from payroll and the server's late flag.
export function ScheduleArrival({ scheduledStartAt, checkedInAt }: Props) {
  const { t } = useTranslation();
  if (!checkedInAt || !Number.isFinite(Date.parse(checkedInAt))) {
    return <span>{t("dealer.checkin.pendingArrival", "Chưa check-in theo lịch")}</span>;
  }
  const elapsed = Date.parse(checkedInAt) - Date.parse(scheduledStartAt);
  const minutes = Math.floor(elapsed / 60_000);
  return (
    <span>
      {t("dealer.checkin.arrival", "Check-in theo lịch")} <time className="font-bold" dateTime={checkedInAt}>{formatHm(checkedInAt)}</time>
      {elapsed > 0 && (
        <span className="block font-semibold text-amber-500">
          {minutes === 0
            ? t("dealer.checkin.underMinute", "Muộn dưới 1 phút")
            : t("dealer.checkin.delay", { minutes, defaultValue: "Muộn {{minutes}} phút" })}
        </span>
      )}
    </span>
  );
}
