import { useTranslation } from "react-i18next";
import { FinanceCards, ReportFreshness } from "@/ops/finance/FinanceCards";
import { MetricValue } from "@/components/ui/MetricValue";
import { AlertTriangle, Calculator, RefreshCw, Scale, ShieldCheck } from "lucide-react";
import type { FinanceRange, FinanceSummaryRead } from "@/ops/finance/financeReadAdapter";

export function FinanceWorkspaceView({
  clubName,
  updatedAt,
  range,
  summary,
  loading,
  blockedReason,
  onRefresh,
  onShowRake,
}: {
  clubName: string;
  updatedAt?: number;
  range: FinanceRange;
  summary: FinanceSummaryRead | null;
  loading: boolean;
  blockedReason: string | null;
  onRefresh: () => void;
  onShowRake?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <header className="vb-masthead vb-work flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#d8bc85]">
            <Scale className="h-4 w-4" /> {t("opsReport.report")}
          </div>
          <h1 className="mt-2 text-3xl font-bold tracking-[-0.02em] text-white">{t("financeWorkspace.title")}</h1>
          <p className="mt-1 text-sm text-[#c7b4aa]">{clubName} · {formatRange(range)} · {t("opsReport.provisional")}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-[#e6c084]">{t("opsReport.readOnly")}</span>
          <button
            type="button"
            data-ops-action="finance.refresh"
            onClick={onRefresh}
            disabled={loading}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-[#fff2dc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084] disabled:opacity-50"
            aria-label={t("opsReport.refresh")}
          >
            <RefreshCw className={loading ? "h-4 w-4 motion-safe:animate-spin" : "h-4 w-4"} />
          </button>
        </div>
      </header>

      <div className="text-sm leading-6 text-[#c7b4aa]">
        <ShieldCheck className="mr-2 inline h-4 w-4" />
        {t("opsReport.note")}
      </div>

      {blockedReason ? (
        <BlockedState reason={blockedReason} />
      ) : loading && !summary ? (
        <StateCard title={t("opsReport.loading")} />
      ) : !summary ? (
        <BlockedState reason="FINANCE_SUMMARY_RPC_UNAVAILABLE" />
      ) : (
        <>
          <div className="text-[#d9c3b7]"><ReportFreshness loading={loading} updatedAt={updatedAt} /></div>
          <FinanceCards updatedAt={updatedAt} onShowRake={onShowRake} scope={JSON.stringify([clubName, range.from])} summary={summary}
            recordedCost={summary.cost.payrollNet + summary.cost.fnbCogs + summary.cost.compCogs + summary.cost.clubExpenses} />
          <div className="grid gap-3 lg:grid-cols-2">
            <Breakdown title={t("opsReport.sources")} rows={[
              ["Rake", summary.revenue.rake],
              [t("liveFinance.service"), summary.revenue.serviceFee],
              [t("opsReport.staking"), summary.revenue.stakingFees],
              [t("opsReport.payout"), summary.revenue.payoutFees],
              ["F&B", summary.revenue.fnb],
            ]} />
            <Breakdown title={t("opsReport.costs")} rows={[
              [t("opsReport.wages"), summary.cost.payrollNet],
              [t("opsReport.included"), summary.cost.ptWagePaid],
              [t("opsReport.food"), summary.cost.fnbCogs],
              [t("opsReport.comp"), summary.cost.compCogs],
              [t("liveFinance.operations"), summary.cost.clubExpenses],
            ]} />
          </div>
          {summary.staffLive ? (
            <div className="space-y-2">
              <Breakdown title={t("financeDetails.staffTitle")} rows={[
                [t("financeDetails.ftGross"), summary.staffLive.ftProvisionalGross],
                [t("financeDetails.ftNet"), summary.staffLive.ftProvisionalNet],
                [t("financeDetails.ptDue"), summary.staffLive.ptUnpaidBalance],
              ]} />
              <p className="text-sm leading-6 text-[#c7b4aa]">
                {t("opsReport.staff", { period: summary.staffLive.ftPeriod })}
              </p>
            </div>
          ) : (
            <StateCard title={t("financeDetails.staffMissing")} />
          )}
          {summary.dealerFtLive ? (
            <div className="space-y-2">
              <Breakdown title={t("financeDetails.ftTitle")} rows={[
                [t("financeDetails.dealerGross"),summary.dealerFtLive.gross],
                [t("financeDetails.dealerNet"),summary.dealerFtLive.net],
              ]}/>
              <p className="text-sm leading-6 text-[#c7b4aa]">{t("financeDetails.ftNote", { period: summary.dealerFtLive.period })}</p>
            </div>
          ) : <StateCard title={t("financeDetails.ftMissing")}/>}
          {summary.dealerLive ? (
            <div className="space-y-2">
              <Breakdown title={t("financeDetails.ptTitle")} rows={[
                [t("financeDetails.activeDue"),summary.dealerLive.ptActiveUnfinalizedBalance],
                [t("financeDetails.finalDue"),summary.dealerLive.ptFinalizedUnpaidBalance],
                [t("financeDetails.totalDue"),summary.dealerLive.ptTotalUnpaid],
              ]}/>
              <p className="text-sm leading-6 text-[#c7b4aa]">{t("financeDetails.ptNote")}</p>
            </div>
          ) : <StateCard title={t("financeDetails.ptMissing")}/>}
          <div className="rounded-2xl border border-amber-300/15 bg-amber-300/8 px-4 py-3 text-sm leading-6 text-amber-100">
            <AlertTriangle className="mr-2 inline h-4 w-4" />
            {t("opsReport.liability")}
          </div>
        </>
      )}
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <section className="rounded-xl border border-[#e6c084]/15 bg-[#191215] p-4 sm:p-5">
      <h2 className="font-semibold text-white">{title}</h2>
      <div className="mt-3 divide-y divide-white/7">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 text-sm">
            <span className="text-[#c7b4aa]">{label}</span>
            <span className="ms-auto min-w-0 text-right font-medium tabular-nums text-[#fff2dc]"><MetricValue value={formatMoney(value)} /></span>
          </div>
        ))}
      </div>
    </section>
  );
}

function BlockedState({ reason }: { reason: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-64 flex-col items-center justify-center rounded-3xl border border-amber-300/20 bg-amber-300/8 px-5 text-center">
      <AlertTriangle className="h-8 w-8 text-amber-200" />
      <p className="mt-3 font-semibold text-white">{t("opsReport.blocked")}</p>
      <p className="mt-2 max-w-lg text-sm leading-6 text-[#fff2dc]">
        {reason === "FINANCE_RECEIPT_PRICE_UNAVAILABLE"
          ? t("opsReport.price")
          : t("opsReport.unavailable")}
      </p>
      <p className="mt-2 font-mono text-xs text-amber-200">{reason}</p>
    </div>
  );
}

function StateCard({ title }: { title: string }) {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center rounded-3xl border border-white/8 bg-[#191215] px-5 text-center">
      <Calculator className="h-8 w-8 text-[#c7b4aa]" />
      <p className="mt-3 font-semibold text-white">{title}</p>
    </div>
  );
}

function formatMoney(value: number): string {
  return `${value.toLocaleString("vi-VN")} ₫`;
}

function formatRange(range: FinanceRange): string {
  return `${new Date(range.from).toLocaleDateString("vi-VN",{timeZone:'Asia/Ho_Chi_Minh'})}–${new Date(range.to).toLocaleDateString("vi-VN",{timeZone:'Asia/Ho_Chi_Minh'})}`;
}
