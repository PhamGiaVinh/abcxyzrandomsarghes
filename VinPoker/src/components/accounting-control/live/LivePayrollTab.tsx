import { useClubFinanceSummary } from "@/hooks/useClubFinanceSummary";
import { useTranslation } from "react-i18next";
import { PayrollCostTab, type LivePayrollData } from "../tabs/PayrollCostTab";
import { financeBusinessToday } from "@/lib/financeSummaryRead";
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * W4 live wrapper — mounted ONLY when `accountingControlLivePayroll` is ON. Read-only; maps the
 * club finance summary's cost + per-period payroll into the real "Lương" view. No sample breakdowns.
 */
export function LivePayrollTab() {
  const { t } = useTranslation();
  const to = financeBusinessToday();
  const from = `${to.slice(0, 7)}-01`;
  const { loading, error, errorKey, summary } = useClubFinanceSummary({ from, to, clubFilter: "all" });

  const data: LivePayrollData | null = summary
    ? {
        periodLabel: t("accountingControl.period", { from: dm(from), to: dm(to) }),
        payrollNet: summary.cost.payrollNet,
        payrollGross: summary.cost.payrollGross,
        adjustments: summary.cost.adjustments,
        unpaidTotal: summary.unpaidTotal,
        reconciledTotal: summary.reconciledTotal,
        perPeriod: summary.perPeriod,
      }
    : null;

  return <PayrollCostTab live={{ active: true, loading, error, errorKey, data }} />;
}
