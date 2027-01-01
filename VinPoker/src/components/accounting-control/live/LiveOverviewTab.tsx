import { useState } from "react";
import { Link } from "react-router-dom";
import { ReportFreshness } from "@/ops/finance/FinanceCards";
import { useTranslation } from "react-i18next";
import { useClubFinanceSummary } from "@/hooks/useClubFinanceSummary";
import { OverviewTab, type LiveOverviewData } from "../tabs/OverviewTab";
import { financeBusinessToday } from "@/lib/financeSummaryRead";
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// Mounted only for the live overview. The server supplies the authorized club roster.
export function LiveOverviewTab({ onNavigate }: { onNavigate: (id: string) => void }) {
  const { t } = useTranslation();
  const to = financeBusinessToday();
  const from = `${to.slice(0, 7)}-01`;
  const [clubFilter, setClubFilter] = useState("all");
  const { loading, error, errorKey, summary, clubs = [], updatedAt, reload } =
    useClubFinanceSummary({ from, to, clubFilter });
  const inScope = clubFilter === "all" || clubs.some(club => club.id === clubFilter);
  const params = new URLSearchParams({ from, to, club: clubFilter });

  const data: LiveOverviewData | null = inScope && summary
    ? {
        periodLabel: t("accountingControl.period", { from: dm(from), to: dm(to) }),
        retainedRevenue: summary.revenue.total,
        directCosts: summary.cost.payrollNet,
        contribution: summary.net,
      }
    : null;

  return <>
    <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3">
      <label className="min-w-0 flex-auto text-xs text-muted-foreground">
        {t("financeFilters.club")}
        <select value={inScope ? clubFilter : ""} onChange={event => setClubFilter(event.target.value)}
          className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-2 text-base text-foreground">
          {!inScope && <option disabled value="">{t(loading ? "accountingControl.loading" : "accountingControl.missing")}</option>}
          <option value="all">{t("financeFilters.all")}</option>
          {clubs.map(club => <option key={club.id} value={club.id}>{club.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={loading} onClick={() => void reload()}
        className="min-h-11 rounded-md border border-primary/40 px-3 text-sm font-medium text-primary disabled:opacity-60">
        {t("financeFilters.refresh")}
      </button>
      {data && !error && <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <ReportFreshness loading={loading} updatedAt={updatedAt} />
        <Link to={`/club/admin/finance?${params}`} className="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-2">
          {t("accountingControl.link")}
        </Link>
      </div>}
    </div>
    <OverviewTab onNavigate={onNavigate} live={{ active: true, loading, error, errorKey, data }} />
  </>;
}
