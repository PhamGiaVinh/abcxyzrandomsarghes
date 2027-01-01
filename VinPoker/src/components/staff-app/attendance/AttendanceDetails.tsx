import { useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";

const subscribe = (update: () => void) => onlineManager.subscribe(update);
const isOnline = () => onlineManager.isOnline();

export function useAttendanceOnline() {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}

export function Duration({ minutes }: { minutes?: number | null }) {
  const { t } = useTranslation();
  if (minutes == null) return <>{t("staffTime.pending")}</>;
  const hours = Math.floor(minutes / 60);
  return <>{hours ? t("staffTime.duration", { hours, minutes: minutes % 60 }) :
    t("staffTime.minutes", { minutes })}</>;
}

export function AttendanceReadError({ scope, retry, busy, offline }: {
  scope?: string | null; retry: () => void; busy: boolean; offline: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Card role="alert" className="p-4 space-y-2">
      <p>{t(scope ? "staffTime.scope" : offline ? "staffTime.offline" : "staffTime.error")}</p>
      {!scope && <button type="button" className="min-h-11 px-2 font-semibold underline"
        disabled={busy} onClick={() => retry()}>{t("common.retry")}</button>}
    </Card>
  );
}
