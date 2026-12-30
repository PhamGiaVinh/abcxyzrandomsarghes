import { useTranslation } from "react-i18next";
import { formatHm } from "@/lib/dealerApp/selectors";
import type { DealerShiftView } from "@/types/dealerApp";

export function AttendanceTimes({ shift }: { shift: DealerShiftView }) {
  const { t } = useTranslation();
  const markers = [
    [t("dealer.home.clockIn"), shift.checkedInAt],
    [t("dealer.home.clockOut"), shift.checkedOutAt],
  ] as const;
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {markers.map(([label, at]) => at && Number.isFinite(Date.parse(at)) ?
        <div key={label} className="mt-2 flex items-baseline gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd><time className="font-semibold tabular-nums" dateTime={at}>{formatHm(at)}</time></dd>
        </div> : null)}
    </dl>
  );
}
