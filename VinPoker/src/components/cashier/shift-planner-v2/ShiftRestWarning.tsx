import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { DEFAULT_POLICY } from "@/lib/shiftPlanner/liveAdapter";
import type { shiftRest } from "./shiftProposalSchema";

export function ShiftRestWarning({ rest }: { rest?: z.infer<typeof shiftRest> }) {
  const { t } = useTranslation();
  const limit = DEFAULT_POLICY.minRestHours;
  const alerts: string[] = [];
  if (!rest) alerts.push(t("ownerApproval.restUnknown"));
  else {
    if (rest.overlap) alerts.push(t("ownerApproval.restOverlap"));
    for (const [key, minutes] of [["restBefore", rest.before], ["restAfter", rest.after]] as const) {
      if (minutes !== null && minutes < limit * 60) {
        alerts.push(t(`ownerApproval.${key}`, { h: Math.floor(minutes / 60), m: minutes % 60, limit }));
      }
    }
  }
  return alerts.length ? <div className="w-full text-sm font-medium text-warning">
    {alerts.map(text => <p key={text}>{text}</p>)}
  </div> : null;
}
