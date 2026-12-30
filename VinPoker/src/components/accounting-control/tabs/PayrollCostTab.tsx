import type { ClubFinanceSummary } from "@/hooks/useClubFinanceSummary";
import { useTranslation } from "react-i18next";
import { ShieldCheck, TriangleAlert, PlugZap } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatVND } from "@/lib/format";
import { MOCK_PAYROLL, MOCK_TABLE_HOUR } from "../mock/mockData";
import type { PayrollLineFixture } from "../mock/types";
import { DataStateBadge } from "../shared/DataStateBadge";
import { MoneyCard } from "../shared/MoneyCard";
import { TabShell } from "../shared/TabShell";

/** Số thật (read-only) từ get_club_finance_summary — tổng lương, chưa tách theo vai trò. */
export interface LivePayrollData {
  periodLabel: string;
  payrollNet: number; // tổng lương đã lưu (net) — đã gồm PT sau #656 R2
  payrollGross: number;
  adjustments: number;
  unpaidTotal: number;
  reconciledTotal: number;
  perPeriod: ClubFinanceSummary["perPeriod"];
}

export interface LivePayrollState {
  active: boolean;
  loading: boolean;
  error: string | null;
  errorKey?: string;
  data: LivePayrollData | null;
}

function TableHourCard({ tableHour }: { tableHour: typeof MOCK_TABLE_HOUR }) {
  const { t } = useTranslation();
  return (
    <Card className="p-3 md:p-4 gradient-card">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
          {t("payrollCosts.tableHour")}
        </span>
        <DataStateBadge state="provisional" />
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-lg md:text-xl font-semibold tabular-nums text-foreground">
          ~{formatVND(tableHour.costPerTableHour)}
        </span>
        <span className="text-[12px] text-muted-foreground tabular-nums">
          {t("payrollCosts.hours", { amount: formatVND(tableHour.staffCost), hours: tableHour.tableHours })}
        </span>
      </div>
      {tableHour.missingCheckouts > 0 && (
        <span className="mt-2 inline-flex w-fit items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full border border-amber-500/40 text-amber-400 bg-amber-500/10">
          <TriangleAlert className="w-3 h-3 shrink-0" />
          {t("payrollCosts.checkouts", { n: tableHour.missingCheckouts })}
        </span>
      )}
    </Card>
  );
}

export function PayrollCostTab({
  lines = MOCK_PAYROLL,
  tableHour = MOCK_TABLE_HOUR,
  live,
}: {
  lines?: PayrollLineFixture[];
  tableHour?: typeof MOCK_TABLE_HOUR;
  live?: LivePayrollState;
}) {
  const { t } = useTranslation();
  const isLive = !!live?.active;
  const d = live?.data ?? null;
  const showLiveNumbers = isLive && !live?.loading && !live?.error && !!d;

  return (
    <TabShell
      title={t("payrollCosts.title")}
      question={t("payrollCosts.question")}
      doctrine={isLive ? undefined : [t("payrollCosts.missing")]}
    >
      <p className="text-xs leading-relaxed text-muted-foreground">{t("payrollCosts.accrual")}</p>

      {showLiveNumbers && (
        <div className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2.5">
          <PlugZap className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
          <p className="text-[12px] leading-relaxed text-foreground/85">
            {t("financeRead.payrollLimit")}
          </p>
        </div>
      )}

      {isLive && live?.error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5">
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0 text-destructive" />
          <p className="text-[12px] text-foreground/85">{t(live.errorKey ?? "financeRead.unavailable")}</p>
        </div>
      )}

      {showLiveNumbers && d ? (
        <>
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
            {d.periodLabel}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <MoneyCard label={t("payrollCosts.total")} amount={d.payrollNet} state="provisional" kind="cost" />
            <MoneyCard label={t("payrollCosts.gross")} amount={d.payrollGross} state="provisional" kind="neutral" />
            <MoneyCard label={t("payrollCosts.adjustments")} amount={d.adjustments} state="provisional" kind="neutral" />
            <MoneyCard
              label={t("payrollCosts.unpaid")}
              amount={d.unpaidTotal}
              state="provisional"
              kind={d.unpaidTotal > 0 ? "cost" : "neutral"}
            />
          </div>
          <Card className="overflow-hidden">
            <h3 className="border-b border-border/50 px-3 py-2 text-sm font-semibold">{t("payrollCosts.periods")}</h3>
            {d.perPeriod.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">{t("financeDetails.noPeriods")}</p>
            ) : (
              <ul className="divide-y divide-border/50">
                {d.perPeriod.map(p => (
                  <li key={p.id} className="grid gap-3 p-3 sm:grid-cols-2 sm:items-center">
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <p className="font-medium text-sm">{p.clubName}</p>
                        <p className="text-xs text-muted-foreground">{p.periodKey}</p>
                      </div>
                      <span className="rounded-full border border-border bg-muted/50 px-2 py-1 text-xs font-medium">
                        {t(`financeDetails.${p.status}`)}
                      </span>
                    </div>
                    <dl className="grid gap-1 text-sm tabular-nums">
                      <div className="flex flex-wrap justify-between gap-x-2 text-muted-foreground">
                        <dt>{t("payrollCosts.gross")}</dt>
                        <dd>{formatVND(p.gross)}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                        <dt>{t("payrollCosts.net")}</dt>
                        <dd>{formatVND(p.net)}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : isLive ? <div role="status" className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
        {t(live?.loading ? "payrollCosts.loading" : "payrollCosts.unverified")}
      </div> : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {lines.map(line => {
            const sample = lines === MOCK_PAYROLL;
            const amount = sample && line.category === "pt" && typeof line.amount !== "number"
              ? { ...line.amount, baselineNote: t("payrollCosts.estimate") } : line.amount;
            const note = sample && line.category === "dealer" ? t("payrollCosts.sampleNote")
              : sample && line.category === "pt" ? t("payrollCosts.ptNote") : line.note;
            return (
              <div key={line.category} className={line.missing ? "[&>div]:border-amber-500/50" : undefined}>
                <MoneyCard label={sample ? t(`payrollCosts.${line.category}`) : line.label}
                  amount={amount} state={line.state} kind="cost" sub={note}
                  footer={line.missing && <span className="text-xs text-amber-500">{t("payrollCosts.sampleAlert")}</span>} />
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-lg border border-border p-3 text-xs leading-relaxed">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        <p>{t("payrollCosts.rule")}</p>
      </div>
      {!isLive && <TableHourCard tableHour={tableHour} />}
    </TabShell>
  );
}
