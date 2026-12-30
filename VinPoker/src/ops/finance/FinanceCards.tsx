import { Fragment, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { MetricValue } from "@/components/ui/MetricValue";
import { formatVND } from "@/lib/format";
import { margin, formatPct } from "@/lib/clubFinance";

type Props = {
  scope: string;
  summary: {
    revenue: { total: number; rake: number; serviceFee: number; stakingFees: number; payoutFees: number; fnb: number };
    cost: { payrollNet: number; fnbCogs: number; compCogs: number; clubExpenses?: number };
    net: number;
    fnbAvailable?: boolean;
  };
  recordedCost: number | null;
};

export function FinanceCards(props: Props) {
  return <ScopedCards key={props.scope} {...props} />;
}

function ScopedCards({ summary, recordedCost, scope }: Props) {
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
  const rows: [string, number | null][] = open === 0 ? [
    ["Rake", revenue.rake], [t("liveFinance.service"), revenue.serviceFee],
    [t("opsReport.staking"), revenue.stakingFees], [t("opsReport.payout"), revenue.payoutFees], ["F&B", hasFood ? revenue.fnb : null],
  ] : open === 1 ? [
    [t("liveFinance.payroll"), cost.payrollNet], [t("opsReport.food"), hasFood ? cost.fnbCogs : null],
    [t("opsReport.comp"), hasFood ? cost.compCogs : null], [t("liveFinance.operations"), cost.clubExpenses ?? null],
  ] : [[income, revenue.total], [expense, recordedCost], [result, net]];
  const bridge = open === 2 && recordedCost !== null && [revenue.total, recordedCost, net].every(Number.isSafeInteger)
    && revenue.total - recordedCost === net;
  const low = Math.min(0, revenue.total, net);
  const scale = Math.max(0, revenue.total, net) - low;
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
    {cards.map(({ label, amount, hint, skin }, i) =>
      <Fragment key={skin}>
        <button type="button" aria-expanded={open === i} aria-controls={`${id}-rows-${i}`} aria-describedby={`${id}-value-${i} ${id}-hint-${i}`} aria-label={label}
          onClick={() => setOpen(open === i ? null : i)}
          className={`vb-report-card vb-panel bg-card relative min-w-0 text-left sm:col-span-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${skin}`}>
          <span className="pe-6 text-sm font-semibold">{label}</span>
          <ChevronDown aria-hidden className={`absolute start-[7%] top-4 h-5 w-5 ${i === 2 ? "text-[#391502]" : "text-[#fff1ce]"} ${open === i ? "rotate-180" : ""}`}/>
          <span id={`${id}-value-${i}`} className="mt-1 w-full text-xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">
            {amount === null || !Number.isSafeInteger(amount) ? t("liveFinance.unknown") :
              <MetricValue value={formatVND(amount)} live={{ scope, amount, expense: i === 1, format: formatVND, reserveLine: true }} />}
          </span>
          <span id={`${id}-hint-${i}`} className="text-xs leading-5">{hint}</span>
        </button>
        <section id={`${id}-rows-${i}`} aria-label={label} hidden={open !== i}
          className="vb-report-detail min-w-0 rounded-xl border border-[#bd975d]/40 bg-[#201519] p-4 text-sm text-[#ffefd9] sm:order-last sm:col-span-6">
          {open === i && <dl className="space-y-3 [overflow-wrap:anywhere]">{rows.map(([name, value], row) => {
            const start = row === 1 ? revenue.total : 0;
            const end = row === 0 ? revenue.total : net;
            return <div key={name}>
              <div className="flex flex-wrap justify-between gap-x-3"><dt>{name}</dt>
                <dd className="font-semibold tabular-nums">{value === null || !Number.isSafeInteger(value) ? t("liveFinance.unknown") : formatVND(value)}</dd></div>
              {bridge && scale > 0 && <div aria-hidden className="mt-1 h-2 rounded bg-white/10">
                <div className={`h-full rounded ${row === 1 ? "bg-[#ef817d]" : "bg-[#efd197]"}`}
                  style={{ marginLeft: (Math.min(start, end) - low) / scale * 100 + "%", width: Math.abs(end-start) / scale * 100 + "%" }}/>
              </div>}
            </div>;
          })}</dl>}
        </section>
      </Fragment>)}
  </div>;
}

export function ReportFreshness({ loading, updatedAt }: { loading: boolean; updatedAt?: number }) {
  const { t, i18n } = useTranslation();
  const [online, setOnline] = useState(navigator.onLine);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => { setOnline(navigator.onLine); setNow(Date.now()); };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const stale = updatedAt !== undefined && now - updatedAt >= 15000;
  return <p className="text-xs tabular-nums">
    {!online ? t("liveFinance.offline") : stale ? t("liveFinance.stale") : loading ? t("liveFinance.sync") : t("liveFinance.received")}
    {updatedAt !== undefined && " · " + new Date(updatedAt).toLocaleTimeString(i18n.language)}
  </p>;
}
