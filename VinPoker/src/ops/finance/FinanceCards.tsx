import { financeFreshMs } from "./useFinanceExport";
import { Fragment, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ChevronDown } from "lucide-react";
import { MetricValue } from "@/components/ui/MetricValue";
import { formatVND } from "@/lib/format";
import { margin, formatPct } from "@/lib/clubFinance";

type Props = {
  scope: string;
  onShowRake?: () => void;
  updatedAt?: number;
  summary: {
    revenue: { total: number; rake: number; serviceFee: number | null; stakingFees: number; payoutFees: number; fnb: number | null };
    cost: { payrollNet: number; fnbCogs: number | null; compCogs: number | null; clubExpenses?: number | null };
    net: number;
    fnbAvailable?: boolean;
  };
  recordedCost: number | null;
};

export function FinanceCards(props: Props) {
  return <ScopedCards key={props.scope} {...props} />;
}

function ScopedCards({ summary, recordedCost, scope, updatedAt, onShowRake }: Props) {
  const { live } = useReportStatus(updatedAt);
  const { t } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const id = useId();
  const { revenue, cost, net } = summary;
  const income = t("liveFinance.income");
  const expense = t("liveFinance.expense");
  const result = t("liveFinance.net");
  const cards = [
    { label: income, amount: revenue.total, hint: t("liveFinance.pending"),
      skin: "vb-report-red" },
    { label: expense, amount: recordedCost, hint: t("liveFinance.costHint"),
      skin: "vb-report-black-red" },
    { label: result, amount: net, hint: !Number.isSafeInteger(net) || !Number.isSafeInteger(revenue.total)
        ? t("liveFinance.unknown") : revenue.total > 0
        ? t("liveFinance.margin", { value: formatPct(margin(net, revenue.total)) }) : t("liveFinance.noMargin"),
      skin: "vb-report-gold" },
  ];
  const hasFood = summary.fnbAvailable !== false;
  const costs: CostRow[] = [
    [t("liveFinance.payroll"), cost.payrollNet], [t("opsReport.food"), hasFood ? cost.fnbCogs : null],
    [t("opsReport.comp"), hasFood ? cost.compCogs : null], [t("liveFinance.operations"), cost.clubExpenses ?? null],
  ];
  const steps = open === 2 ? costSteps(revenue.total, recordedCost, net, costs) : null;
  const rows: [string, number | null][] = open === 0 ? [
    ["Rake", revenue.rake], [t("liveFinance.service"), revenue.serviceFee],
    [t("opsReport.staking"), revenue.stakingFees], [t("opsReport.payout"), revenue.payoutFees], ["F&B", hasFood ? revenue.fnb : null],
  ] : open === 1 ? costs : [[income, revenue.total], [expense, recordedCost], [result, net]];
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
    {cards.map(({ label, amount, hint, skin }, i) =>
      <Fragment key={skin}>
        <button type="button" aria-expanded={open === i} aria-controls={`${id}-rows-${i}`} aria-describedby={`${id}-value-${i} ${id}-hint-${i}`} aria-label={label}
          onClick={() => setOpen(open === i ? null : i)}
          className={`vb-report-card vb-panel bg-card relative min-w-0 text-left sm:col-span-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${skin}`}>
          <span className="pe-6 text-sm font-semibold">{label}</span>
          <ChevronDown aria-hidden className={`absolute start-[7%] top-4 h-5 w-5 ${i === 2 ? "text-[#391502]" : "text-[#fff1ce]"} ${open === i ? "rotate-180" : ""}`}/>
          <span id={`${id}-value-${i}`} className="mt-1 w-full text-xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">
            {amount === null || !Number.isSafeInteger(amount) ? t("liveFinance.unknown") : !live ?
              <><span className="tabular-nums">{formatVND(amount)}</span><span className="block min-h-5" /></> :
              <MetricValue value={formatVND(amount)} live={{ scope, amount, expense: i === 1, format: formatVND, reserveLine: true }} />}
          </span>
          <span id={`${id}-hint-${i}`} className="text-xs leading-5">{hint}</span>
        </button>
        <section id={`${id}-rows-${i}`} aria-label={label} hidden={open !== i}
          className="vb-report-detail min-w-0 rounded-xl border border-[#bd975d]/40 bg-[#201519] p-4 text-sm text-[#ffefd9] sm:order-last sm:col-span-6">
          {open === i && (steps ? <CostWaterfall income={revenue.total} result={net} steps={steps}/> : <>
            {i === 2 && <p role="status" className="mb-3 text-xs text-[#ffda94]">{t("liveFinance.noBreakdown")}</p>}
            <dl className="space-y-3 [overflow-wrap:anywhere]">{rows.map(([name, value]) =>
              <div key={name} className="flex flex-wrap justify-between gap-x-3"><dt>{name}</dt>
                <dd className="font-semibold tabular-nums">{value === null || !Number.isSafeInteger(value) ? t("liveFinance.unknown") : formatVND(value)}</dd></div>)}</dl>
            {i === 0 && onShowRake && <button type="button" onClick={onShowRake}
              className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 border-t border-[#bd975d]/40 pt-2 text-left font-semibold text-[#ffda94]">
              {t("rakePanel.title")}<ArrowDown aria-hidden className="size-4 shrink-0" />
            </button>}
          </>)}
        </section>
      </Fragment>)}
  </div>;
}

type CostRow = [string, number | null];

function costSteps(income: number, expense: number | null, result: number, costs: CostRow[]) {
  if (expense === null || ![income, expense, result].every(Number.isSafeInteger)
    || income - expense !== result) return null;
  let balance = income;
  const steps = [];
  for (const [label, amount] of costs) {
    if (amount === null || !Number.isSafeInteger(amount)) return null;
    const after = balance - amount;
    if (!Number.isSafeInteger(after)) return null;
    steps.push({ label, change: -amount || 0, before: balance, after });
    balance = after;
  }
  return balance === result ? steps : null;
}

function CostWaterfall({ income, result, steps }: {
  income: number; result: number; steps: NonNullable<ReturnType<typeof costSteps>>;
}) {
  const { t } = useTranslation();
  const points = [0, income, ...steps.map(step => step.after)];
  const low = Math.min(...points);
  const span = Math.max(...points) - low || 1;
  const x = (v: number) => ((v - low) / span * 100) + "%";
  function bar(before: number, after: number, tone: string) {
    return <span aria-hidden className="relative mt-1.5 block h-2 rounded-sm bg-white/10">
      <span data-finance-bar="" className={"absolute inset-y-0 rounded-sm " + tone}
        style={{left:x(Math.min(before, after)),width:Math.abs(after-before)/span*100+"%"}}/>
      {low < 0 && <span className="absolute -inset-y-0.5 w-px bg-white/80" style={{left:x(0)}}/>}
    </span>;
  }
  function total(label: string, value: number) {
    return <div className="py-2 font-semibold">
      <div className="flex flex-wrap justify-between gap-x-3"><span>{label}</span><span>{formatVND(value)}</span></div>
      {bar(0,value,"bg-[#efd197]")}
    </div>;
  }
  return <div className="min-w-0 tabular-nums [overflow-wrap:anywhere]">
    {total(t("liveFinance.income"),income)}
    {steps.map(({label,change,before,after})=>
      <details key={label} className="group border-b border-white/10">
        <summary className="min-h-11 cursor-pointer list-none py-2 focus-visible:outline focus-visible:outline-amber-300 [&::-webkit-details-marker]:hidden">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span><ChevronDown aria-hidden className="me-1 inline size-4 group-open:rotate-180"/>{label}</span>
            <span className={change < 0 ? "text-[#ffaca6]" : "text-[#ffdf9b]"}>{change>0?"+":""}{formatVND(change)}</span>
          </span>
          {bar(before,after,change < 0 ? "bg-[#ef817d]" : "bg-[#efd197]")}
        </summary>
        <dl className="mb-2 grid gap-1 rounded-lg bg-black/25 p-3 text-xs sm:grid-cols-2">
          <div><dt className="text-[#d4bbb1]">{t("liveFinance.beforeCost")}</dt><dd>{formatVND(before)}</dd></div>
          <div><dt className="text-[#d4bbb1]">{t("liveFinance.afterCost")}</dt><dd>{formatVND(after)}</dd></div>
        </dl>
      </details>)}
    {total(t("liveFinance.net"),result)}
  </div>;
}

function useReportStatus(updatedAt?: number) {
  // Keep the drill-down open, but discard the animation baseline on interruption.
  const [interruption, setInterruption] = useState<{ at: number }>();
  const now = Date.now();
  const online = navigator.onLine;
  const stale = updatedAt !== undefined && now - updatedAt >= financeFreshMs;
  useEffect(() => {
    const interrupt = () => setInterruption({ at: Date.now() });
    const delay = updatedAt === undefined ? 0 : updatedAt + financeFreshMs - Date.now();
    const timer = delay > 0 ? window.setTimeout(interrupt, delay) : undefined;
    window.addEventListener("online", interrupt);
    window.addEventListener("offline", interrupt);
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", interrupt);
      window.removeEventListener("offline", interrupt);
      document.removeEventListener("visibilitychange", interrupt);
    };
  }, [updatedAt]);
  const live = online && !document.hidden && !stale && updatedAt !== undefined &&
    updatedAt <= now && (!interruption || updatedAt > interruption.at);
  return { online, stale, live };
}

export function ReportFreshness({ loading, updatedAt }: { loading: boolean; updatedAt?: number }) {
  const { t, i18n } = useTranslation();
  const { online, stale } = useReportStatus(updatedAt);
  return <p className="text-xs tabular-nums">
    {!online ? t("liveFinance.offline") : stale ? t("liveFinance.stale") : loading ? t("liveFinance.sync") : t("liveFinance.received")}
    {updatedAt !== undefined && " · " + new Date(updatedAt).toLocaleTimeString(i18n.language)}
  </p>;
}
