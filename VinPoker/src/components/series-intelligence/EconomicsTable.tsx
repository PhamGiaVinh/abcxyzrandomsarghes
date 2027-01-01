import { useTranslation } from "react-i18next";
import { TableProperties } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { EventEconomicsRow } from "@/lib/series-intelligence/commandCenter";

export function EconomicsTable({ rows }: { rows: EventEconomicsRow[] }) {
  const { t, i18n } = useTranslation();
  const money = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "VND" });
  const count = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const columns = [
    { key: "buy_in", label: "Buy-in", format: money.format },
    { key: "fee", label: t("seriesTable.fee"), format: money.format },
    { key: "serviceFeeAmount", label: t("seriesTable.service"), format: money.format },
    { key: "total_entries", label: t("seriesTable.entries"), format: count.format },
    { key: "unique_entries", label: t("seriesTable.players"), format: count.format },
    { key: "reentries", label: t("seriesTable.repeat"), format: count.format },
    { key: "prize_pool_actual", label: t("seriesMetrics.pool"), format: money.format },
    { key: "gtd", label: "GTD", format: money.format },
    { key: "rakeYieldPct", label: t("seriesTable.yield"), format: (n: number) => percent.format(n) + "%" },
  ] as const;

  return (
    <Card className="gradient-card min-w-0 space-y-3 border-primary/40 p-4">
      <h3 className="flex items-center gap-2 font-display text-base">
        <TableProperties className="h-4 w-4 text-primary" aria-hidden />
        {t("seriesTable.title")}
      </h3>
      <Table aria-label={t("seriesTable.title")} className="text-xs max-lg:block">
        <TableHeader className="max-lg:sr-only">
          <TableRow>
            <TableHead scope="col">{t("seriesTable.event")}</TableHead>
            {columns.map(({ key, label }) => (
              <TableHead key={key} scope="col" className="h-auto px-2 py-2 text-right">{label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className="max-lg:block">
          {rows.map((row) => (
            <TableRow key={row.event_id} className="max-lg:grid max-lg:grid-cols-3 max-lg:gap-2 max-lg:py-3 max-[480px]:grid-cols-2">
              <TableCell className="col-span-full p-0 lg:min-w-32 lg:p-2">
                <div className="font-medium [overflow-wrap:anywhere]">{row.event_name ?? "—"}</div>
                <div className="text-muted-foreground">{row.event_date?.slice(0, 10) || "—"}</div>
              </TableCell>
              {columns.map(({ key, label, format }) => {
                const value = row[key];
                return (
                  <TableCell key={key} className="p-0 tabular-nums [overflow-wrap:anywhere] lg:whitespace-nowrap lg:p-2 lg:text-right">
                    <span aria-hidden className="block text-muted-foreground lg:hidden">{label}</span>
                    {value !== null ? format(value) : key === "gtd"
                      ? <span className="text-warning">{t("seriesTable.noGuarantee")}</span>
                      : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t("seriesTable.note")} <span className="text-warning">{t("seriesTable.poolNote")}</span>
      </p>
    </Card>
  );
}
