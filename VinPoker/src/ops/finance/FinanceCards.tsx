import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { MetricValue } from "@/components/ui/MetricValue";
import { formatVND } from "@/lib/format";
import { margin, formatPct } from "@/lib/clubFinance";
import lotus from "@/components/tracker/lotus/lotus/lotus-flourish.webp";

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
      skin: "from-[#ad192b] via-[#710915] to-[#38040d] text-[#fff0cd]" },
    { label: expense, amount: recordedCost, hint: t("liveFinance.costHint"),
      skin: "from-[#322225] via-[#191317] to-[#090809] text-[#fff3df]" },
    { label: result, amount: net, hint: revenue.total > 0
        ? t("liveFinance.margin", { value: formatPct(margin(net, revenue.total)) }) : t("liveFinance.noMargin"),
      skin: "from-[#fff0c8] via-[#efcd8e] to-[#c79251] text-[#381508]" },
  ];
  const hasFood = summary.fnbAvailable !== false;
  const rows: [string, number | null][] = open === 0 ? [
    ["Rake", revenue.rake], [t("liveFinance.service"), revenue.serviceFee],
    ["Staking", revenue.stakingFees], ["Payout", revenue.payoutFees], ["F&B", hasFood ? revenue.fnb : null],
  ] : open === 1 ? [
    [t("liveFinance.payroll"), cost.payrollNet], ["F&B · COGS", hasFood ? cost.fnbCogs : null],
    ["COMP · COGS", hasFood ? cost.compCogs : null], [t("liveFinance.operations"), cost.clubExpenses ?? null],
  ] : [[income, revenue.total], [expense, recordedCost], [result, net]];
  const bridge = open === 2 && recordedCost !== null && revenue.total - recordedCost === net;
  const low = Math.min(0, revenue.total, net);
  const scale = Math.max(0, revenue.total, net) - low;
  return <div className="space-y-2">
    <div className="grid gap-3 md:grid-cols-3">
      {cards.map(({ label, amount, hint, skin }, i) =>
        <button key={i} type="button" aria-expanded={open === i} aria-controls={id} aria-label={label}
          onClick={() => setOpen(open === i ? null : i)}
          className={`relative isolate flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#d5b479]/45 bg-gradient-to-br p-4 text-left shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${skin}`}>
          <img alt="" src={lotus} className={`pointer-events-none absolute -right-2 -top-3 -z-10 h-36 w-48 object-contain [mask-image:linear-gradient(to_left,black,transparent)] ${i === 1 ? "opacity-40 hue-rotate-[-45deg] saturate-200" : i === 2 ? "opacity-40 mix-blend-multiply" : "opacity-30"}`}/>
          <span className="pe-6 text-sm font-semibold">{label}</span>
          <ChevronDown aria-hidden className={`absolute end-4 top-4 h-5 w-5 ${open === i ? "rotate-180" : ""}`}/>
          <span className="mt-2 mb-1 w-full text-2xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">
            {amount === null || !Number.isSafeInteger(amount) ? t("liveFinance.unknown") :
              <MetricValue value={formatVND(amount)} live={{ scope, amount, expense: i === 1, format: formatVND, reserveLine: true }} />}
          </span>
          <span className="mt-auto text-xs leading-5">{hint}</span>
        </button>)}
    </div>
    <div id={id} hidden={open === null} className="rounded-xl border border-[#bd975d]/40 bg-[#201519] p-4 text-sm text-[#ffefd9]">
      {open !== null && <dl className="space-y-3">{rows.map(([label, value], i) => {
        const start = i === 1 ? revenue.total : 0;
        const end = i === 0 ? revenue.total : net;
        return <div key={label}>
          <div className="flex flex-wrap justify-between gap-x-3"><dt>{label}</dt>
            <dd className="font-semibold tabular-nums">{value === null || !Number.isSafeInteger(value) ? t("liveFinance.unknown") : formatVND(value)}</dd></div>
          {bridge && scale > 0 && <div aria-hidden className="mt-1 h-2 rounded bg-white/10">
            <div className={`h-full rounded ${i === 1 ? "bg-[#ef817d]" : "bg-[#efd197]"}`}
              style={{ marginLeft: (Math.min(start, end) - low) / scale * 100 + "%", width: Math.abs(end-start) / scale * 100 + "%" }}/>
          </div>}
        </div>;
      })}</dl>}
    </div>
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
