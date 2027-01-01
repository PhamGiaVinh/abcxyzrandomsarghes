import { useTranslation } from "react-i18next";
import { useClubFinanceSummary } from "@/hooks/useClubFinanceSummary";
import { financeBusinessToday } from "@/lib/financeSummaryRead";
import { ReportFreshness } from "@/ops/finance/FinanceCards";
import { MoneyCard } from "../shared/MoneyCard";
import { NotWiredState } from "../shared/Notices";
import { TabShell } from "../shared/TabShell";

export function FnbFinanceTab({ live = false }: { live?: boolean }) {
  const { t } = useTranslation();
  return (
    <TabShell title={t("financeDetails.food")} question={t("foodReport.scope")}>
      {live ? <PostedFoodCosts /> : (
        <NotWiredState
          title={t("foodReport.disconnected")}
          detail={t("foodReport.noEstimate")}
          willShow={[t("financeDetails.afterRefund"), t("financeDetails.cogs"), t("financeDetails.comp")]}
        />
      )}
    </TabShell>
  );
}

function PostedFoodCosts() {
  const { t } = useTranslation();
  const to = financeBusinessToday();
  const from = `${to.slice(0, 7)}-01`;
  const { loading, error, errorKey, updatedAt, summary } =
    useClubFinanceSummary({ from, to, clubFilter: "all" });
  const sales = summary?.revenue.fnb;
  const cost = summary?.cost.fnbCogs;
  const comp = summary?.cost.compCogs;
  const verified = summary?.fnbAvailable === true && sales != null && cost != null && comp != null
    && [sales, cost, comp, sales - cost].every(Number.isSafeInteger);

  return (
    <>
      <p className="text-sm font-medium">{t("financeDetails.range", { from, to })}</p>
      {!error && (loading || verified) && <ReportFreshness loading={loading} updatedAt={updatedAt} />}
      {error ? (
        <p role="alert" className="text-sm text-destructive">{t(errorKey ?? "financeRead.unavailable")}</p>
      ) : loading ? (
        <p role="status">{t("accountingControl.loading")}</p>
      ) : !verified ? (
        <p role="status">{t("financeDetails.foodMissing")}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <MoneyCard label={t("financeDetails.afterRefund")} amount={sales} state="provisional" kind="revenue" />
            <MoneyCard label={t("financeDetails.cogs")} amount={cost} state="provisional" kind="cost" />
            <MoneyCard label={t("financeDetails.foodMargin")} amount={sales - cost} state="provisional" />
            <MoneyCard label={t("financeDetails.comp")} amount={comp} state="provisional" kind="cost"
              sub={t("foodReport.separate")} />
          </div>
          {sales === 0 && cost === 0 && comp === 0 && (
            <p role="status" className="text-sm text-muted-foreground">{t("foodReport.empty")}</p>
          )}
        </>
      )}
    </>
  );
}
