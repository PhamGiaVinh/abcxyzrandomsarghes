import { MetricValue } from "@/components/ui/MetricValue";
import { useTranslation } from "react-i18next";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { startLiveReportRefresh } from "@/lib/liveReportRefresh";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import type { FinanceRange } from "./financeReadAdapter";

const amount = z.number().refine(Number.isSafeInteger);
const cashflow = z.object({
  ok: z.literal(true),
  club_id: z.string(),
  from: z.string(),
  to: z.string(),
  cash_flow: z.object({ cash_in: amount, cash_out: amount, prize_cash_out: amount.optional(), bank_in: amount, bank_out: amount, unallocated_bank: amount }),
  unmatched_verified_bank: amount,
  entry_allocation: z.object({ prize_delta: amount, fees_delta: amount, unclassified_entries: z.number().int().nonnegative() }),
  closed_shift_variance: amount,
  drawer_adjustments: amount,
});
type Cashflow = z.infer<typeof cashflow>;

type Props = { clubId: string; range: FinanceRange; rolling?: boolean };

export default function CashierCashflowPanel(props: Props) {
  const { clubId, range, rolling } = props;
  const { t } = useTranslation();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const check = () => setOnline(navigator.onLine);
    window.addEventListener("offline", check);
    window.addEventListener("online", check);
    check();
    return () => {
      window.removeEventListener("offline", check);
      window.removeEventListener("online", check);
    };
  }, []);
  if (!online) return <p role="status" className="mt-5 text-sm">{t("cashflowReport.heading")} · {t("liveFinance.offline")}</p>;
  return <CashflowReport key={JSON.stringify([clubId, range.from, rolling ? null : range.to])} {...props} />;
}

function CashflowReport({ clubId, range, rolling }: Props) {
  const client = useSupabaseClient();
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<Cashflow | null>();
  const { from, to } = range;
  const cutoff = useRef(to);
  // Monthly summaries advance every five seconds. Finish the current read
  // against its original cutoff, then sample the latest confirmed range.
  useLayoutEffect(() => { cutoff.current = to; }, [to]);
  useEffect(() => {
    let active = true;
    setData(undefined);
    const load = async () => {
      const until = cutoff.current;
      try {
        const response = await observeTrackerContextRead(client.rpc("cashier_cashflow_range_v1" as never, {
          p_club_id: clubId, p_from: from, p_to: until,
        } as never));
        if (response.error) throw response.error;
        const result = cashflow.parse(response.data);
        if (result.club_id !== clubId || Date.parse(result.from) !== Date.parse(from)
          || Date.parse(result.to) !== Date.parse(until)) throw new Error("CASHFLOW_SCOPE_MISMATCH");
        if (active) setData(result);
      } catch {
        if (active) setData(null);
      }
    };
    const stop = startLiveReportRefresh(load, rolling ? 5_000 : 30_000);
    return () => { active = false; stop(); };
  }, [client, clubId, from, rolling]);

  const format = new Intl.NumberFormat(i18n.language);
  const groups = data ? [
    ["cash", [["cashIn", data.cash_flow.cash_in], ["cashOut", data.cash_flow.cash_out], ["prizes", data.cash_flow.prize_cash_out]]],
    ["bank", [["bankIn", data.cash_flow.bank_in], ["bankOut", data.cash_flow.bank_out], ["excess", data.cash_flow.unallocated_bank], ["unmatched", data.unmatched_verified_bank]]],
    ["allocation", [["pool", data.entry_allocation.prize_delta], ["fees", data.entry_allocation.fees_delta]]],
    ["reconcile", [["variance", data.closed_shift_variance], ["adjustments", data.drawer_adjustments]]],
  ] as const : [];

  return <section className="mt-5 min-w-0 rounded-2xl border border-[#a46142]/50 bg-card p-4 text-card-foreground [overflow-wrap:anywhere] sm:p-5">
    <h2 className="font-semibold">{t("cashflowReport.heading")}</h2>
    <p className="mt-1 text-sm text-muted-foreground">{t("cashflowReport.note")}</p>
    {data === null ? <p role="alert" className="mt-3 text-sm">{t("cashflowReport.error")}</p>
      : !data ? <p role="status" className="mt-3 text-sm">{t("cashflowReport.loading")}</p>
        : <>
          <p className="mt-2 text-xs tabular-nums">{t("cashflowReport.through")}{" "}
            <time dateTime={data.to}>{new Date(data.to).toLocaleString(i18n.language, {
              timeZone:"Asia/Ho_Chi_Minh", dateStyle:"short", timeStyle:"medium",
            })} · UTC+7</time>
          </p>
          {data.entry_allocation.unclassified_entries > 0 && <p className="mt-3 rounded-lg border border-amber-600/60 p-3 text-sm">
            {t("cashflowReport.missing", { n: data.entry_allocation.unclassified_entries })}
          </p>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {groups.map(([group, rows]) => <div key={group} className="min-w-0 rounded-xl border bg-background/50 p-3">
              <h3 className="mb-1 font-semibold">{t("cashflowReport."+group)}</h3>
              <dl className="divide-y divide-border">
                {rows.map(([label, value]) => value !== undefined && <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm">
                  <dt className="text-muted-foreground">{t("cashflowReport."+label)}</dt>
                  <dd className="max-w-full font-semibold tabular-nums"><MetricValue key={i18n.language} value={format.format(value)+" VND"} /></dd>
                </div>)}
              </dl>
            </div>)}
          </div>
        </>}
  </section>;
}
