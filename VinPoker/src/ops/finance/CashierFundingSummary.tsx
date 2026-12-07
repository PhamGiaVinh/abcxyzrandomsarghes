import { useTranslation } from "react-i18next";
import type { CashierFundingSummaryData } from "./cashierFundingContract";

export default function CashierFundingSummary({ data }: { data: CashierFundingSummaryData }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || "vi";
  const money = (value: number) => `${new Intl.NumberFormat(locale).format(value)} VND`;
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date(data.as_of));
  const values = [
    ["cash", data.unapplied_cash_at_end],
    ["bank", data.unapplied_bank_at_end],
    ["waiting", data.paid_waiting_at_end],
  ] as const;
  return <section aria-label={t("cashierFunding.title")} className="mt-3 rounded-xl border border-white/10 p-3">
    <h3 className="text-sm font-semibold text-white">{t("cashierFunding.title")}</h3>
    <p className="mt-1 text-xs text-[#9fb1a6]">{t("cashierFunding.asOf", { time })}</p>
    <dl className="mt-3 grid gap-3 sm:grid-cols-3">
      {values.map(([key, value]) => <div key={key}>
        <dt className="text-xs text-[#9fb1a6]">{t(`cashierFunding.${key}`)}</dt>
        <dd className="mt-1 break-words font-mono text-sm text-amber-200">{money(value)}</dd>
      </div>)}
    </dl>
    <p className="mt-3 text-xs text-[#9fb1a6]">{t("cashierFunding.note")}</p>
  </section>;
}
