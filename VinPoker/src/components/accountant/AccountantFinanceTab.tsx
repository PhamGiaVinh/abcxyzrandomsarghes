import { FinanceCards, ReportFreshness } from "@/ops/finance/FinanceCards";
import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, ReceiptText } from "lucide-react";
import { formatVND } from "@/lib/format";
import { useFinanceSummaryRpcOnly } from "@/hooks/accountant/useFinanceSummaryRpcOnly";
import { PtCashSources } from './PtCashSources';
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { financeReadErrorKey, financeBusinessToday } from "@/lib/financeSummaryRead";
import { useTranslation } from "react-i18next";

function currentYM(): { year: number; month: number } {
  const date=financeBusinessToday();
  return { year:Number(date.slice(0,4)),month:Number(date.slice(5,7)) };
}

function shiftYM(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

/**
 * Báo cáo — read-only monthly P&L for the accountant (Tạm tính view of the same
 * calendar-date finance RPC the owner cockpit reads; includes the clubExpenses cost line).
 * No write controls; numbers of an un-closed period are provisional by doctrine.
 */
export function AccountantFinanceTab({ clubId, cashActor }: { clubId: string | null; cashActor?:string }) {
  const { t } = useTranslation();
  const [ym, setYM] = useState(currentYM);
  const { from, to } = useMemo(() => {
    const month=String(ym.month).padStart(2,'0');
    const last=new Date(Date.UTC(ym.year,ym.month,0)).toISOString().slice(0,10);
    return { from:`${ym.year}-${month}-01`,to:last };
  }, [ym]);
  const q = useFinanceSummaryRpcOnly(clubId, from, to);
  const s = q.data;
  // A legacy response may omit cost lines. Never present the partial sum as a total.
  const recordedCost = s && s.cost.fnbCogs != null && s.cost.compCogs != null && s.cost.clubExpenses != null
    ? s.cost.payrollNet + s.cost.fnbCogs + s.cost.compCogs + s.cost.clubExpenses
    : null;

  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-muted-foreground">
          {t("accountMonth.note")}
        </p>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" className="size-11 shrink-0" onClick={() => setYM((s0) => shiftYM(s0.year, s0.month, -1))} aria-label={t("accountMonth.previous")}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div className="h-9 min-w-24 rounded-md border border-border bg-card px-3 inline-flex items-center justify-center text-sm font-bold tabular-nums">
            {String(ym.month).padStart(2, "0")}/{ym.year}
          </div>
          <Button variant="outline" size="icon" className="size-11 shrink-0" onClick={() => setYM((s0) => shiftYM(s0.year, s0.month, 1))} aria-label={t("accountMonth.next")}>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {cashActor && clubId && <PtCashSources actor={cashActor} club={clubId} month={from.slice(0,7)}/>}
      {q.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : q.isError ? (
        <Card role="alert" className="p-5 border-destructive/40 bg-destructive/10 text-[13px] text-destructive">
          {t(financeReadErrorKey(q.error))}
        </Card>
      ) : s ? (
        <>
          <ReportFreshness loading={q.isFetching} updatedAt={q.dataUpdatedAt} />
          <FinanceCards updatedAt={q.dataUpdatedAt} scope={JSON.stringify([clubId, from, to])} summary={s}
            recordedCost={recordedCost} />

          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="p-4 border-border bg-card space-y-2">
              <h3 className="text-sm font-bold text-foreground">{t("opsReport.sources")}</h3>
              <Line label={t("financeDetails.rake")} value={s.revenue.rake} />
              <Line label={t("financeDetails.service")} value={s.revenue.serviceFee} />
              <Line label={t("opsReport.staking")} value={s.revenue.stakingFees} />
              <Line label={t("accountMonth.payout")} value={s.revenue.payoutFees} />
              <Line label={t("financeDetails.foodIncome")} value={s.revenue.fnb} />
            </Card>
            <Card className="p-4 border-border bg-card space-y-2">
              <h3 className="text-sm font-bold text-foreground inline-flex items-center gap-1.5">
                <ReceiptText className="w-4 h-4 text-primary" />
                {t("liveFinance.expense")}
              </h3>
              <Line label={t("opsReport.wages")} value={s.cost.payrollNet} />
              <Line label={t("accountMonth.partTime")} value={s.cost.ptWagePaid} muted />
              <Line label={t("opsReport.food")} value={s.cost.fnbCogs} />
              <Line label={t("opsReport.comp")} value={s.cost.compCogs} />
              <Line label={t("accountMonth.ledger")} value={s.cost.clubExpenses} />
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Line({ label, value, muted }: { label: string; value: number | null; muted?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
      <span className={muted ? "text-muted-foreground/70" : "text-muted-foreground"}>{label}</span>
      <span className={`ms-auto text-end font-bold tabular-nums ${muted ? "text-muted-foreground" : "text-foreground"}`}>{value == null ? t("liveFinance.unknown") : formatVND(value)}</span>
    </div>
  );
}
