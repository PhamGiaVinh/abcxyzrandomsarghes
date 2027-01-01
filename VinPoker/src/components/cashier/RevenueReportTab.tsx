import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { SupabaseClientProvider } from "@/integrations/supabase/SupabaseClientContext";
import { AccountantFinanceTab } from "@/components/accountant/AccountantFinanceTab";
import CashierCashflowPanel from "@/ops/finance/CashierCashflowPanel";
import { currentMonthFinanceRange } from "@/ops/finance/financeReadAdapter";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface Props { clubIds: string[]; clubs: { id: string; name: string }[]; }

export default function RevenueReportTab({ clubIds, clubs }: Props) {
  const { t } = useTranslation();
  const { isClubOwner, isAdmin, isAccountant } = useAuth();
  const [selected, setSelected] = useState<string>();
  const [range, setRange] = useState(currentMonthFinanceRange);
  const allowedClubs = clubs.filter(club => clubIds.includes(club.id));
  // Only auto-select the first time a sole authorized club becomes available.
  if (selected === undefined && allowedClubs.length) {
    setSelected(allowedClubs.length === 1 ? allowedClubs[0].id : "");
  } else if (selected && !allowedClubs.some(club => club.id === selected)) {
    setSelected("");
  }
  const clubId = allowedClubs.find(club => club.id === selected)?.id;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("cashflowReport.title")}</h2>
        <Select value={clubId ?? ""} onValueChange={setSelected}>
          <SelectTrigger aria-label={t("cashflowReport.club")} className="min-h-11 w-full min-w-0 max-w-full sm:w-64">
            <SelectValue placeholder={t("cashflowReport.choose")} />
          </SelectTrigger>
          <SelectContent>
            {allowedClubs.map(club => <SelectItem key={club.id} value={club.id}>{club.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {!clubId ? <p className="text-sm text-muted-foreground">{t("cashflowReport.select")}</p> : <>
        {(isClubOwner || isAdmin || isAccountant) && <AccountantFinanceTab key={clubId} clubId={clubId} />}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">{t("cashflowReport.period")}</span>
          <button type="button" className="min-h-11 max-w-full rounded-lg border px-3 [overflow-wrap:anywhere]" onClick={() => setRange(currentMonthFinanceRange())}>{t("cashflowReport.refresh")}</button>
        </div>
        <SupabaseClientProvider client={supabase}>
          <CashierCashflowPanel key={clubId} clubId={clubId} range={range} />
        </SupabaseClientProvider>
      </>}
    </section>
  );
}
