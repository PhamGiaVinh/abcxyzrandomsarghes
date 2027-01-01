import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { usePayrollClubSelection } from "@/hooks/usePayrollClubSelection";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Club = { id: string; name: string };

export function PayrollClubGate({ clubIds, clubs, children }: {
  clubIds: string[];
  clubs: Club[];
  children: (club: Club) => ReactNode;
}) {
  const { user, session, loading } = useAuth();
  const { t } = useTranslation();
  const scope = JSON.stringify([user?.id, sessionReadEpoch(session)]);
  const allowed = new Set(clubIds);
  const options = clubs.filter(c => allowed.has(c.id));
  // A partial directory must never make a multi-club account look unambiguous.
  const complete = options.length === allowed.size && allowed.size === new Set(options.map(c => c.id)).size;
  const { selected, choose, removed } = usePayrollClubSelection(scope, complete && user && !loading ? options : []);
  if (loading) return <p role="status">{t("common.loading")}</p>;
  if (!user || !complete) return <p role="alert">{t("accountDesk.failed")}</p>;
  if (!options.length) return <p role="status">{t("accountDesk.empty")}</p>;

  return <>
    {(!selected || options.length > 1) && (
      <div className="mb-3 space-y-2">
        {!selected && <p role="status">{t(removed ? "accountDesk.missing" : "accountDesk.pickFirst")}</p>}
        <Select key={scope} value={selected?.id ?? ""} onValueChange={choose}>
          <SelectTrigger aria-label={t("paySummary.club")} className="h-auto min-h-11 w-full text-left sm:w-56 [&>span]:line-clamp-none [&>span]:break-words">
            <SelectValue placeholder={t("paySummary.club")} />
          </SelectTrigger>
          <SelectContent>
            {options.map(c => <SelectItem key={c.id} value={c.id} className="min-h-11 [overflow-wrap:anywhere]">{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    )}
    {selected && <Fragment key={JSON.stringify([scope, selected.id])}>{children(selected)}</Fragment>}
  </>;
}
