import { CalendarDays, Users, UserCheck, RefreshCw, Coins, Receipt, Trophy, ShieldAlert, Scale } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useTranslation } from "react-i18next";
import type { MetricTotal, SeriesEconomics } from "@/lib/series-intelligence/commandCenter";

/** Overlay-cost totals split BY SOURCE (never summed together): server-confirmed vs entry×buy-in estimate. */
export interface OverlayCostSummary {
  observed: number; // Σ overlay over rows resolved from the server's true prize pool ("thực thu")
  observedRows: number;
  estimated: number; // Σ overlay over rows still on the entry×buy-in estimate
  estimatedRows: number;
}

/** A single KPI tile. `partial` shows an honest "≈ một phần" hint when data was incomplete. */
function Kpi({
  icon: Icon,
  label,
  value,
  metric,
  sub,
  hero = false,
  muted = false,
  danger = false,
}: {
  icon: typeof Coins;
  label: string;
  value: string;
  metric?: MetricTotal;
  /** Localized qualifier under the value (e.g. pass-through disclaimer). */
  sub?: string;
  /** Hero = the estimated fee tile: wider + bigger + primary accent. */
  hero?: boolean;
  /** Muted = pass-through money, visually subordinate so it never reads as revenue. */
  muted?: boolean;
  /** Danger = a cost (overlay), red-tinted. */
  danger?: boolean;
}) {
  const { t } = useTranslation();
  const missing = metric?.contributingCount === 0;
  return (
    <Card
      className={
        hero
          ? "col-span-2 space-y-1 border-primary/70 bg-primary/10 p-3"
          : danger
            ? "space-y-1 border-destructive/40 bg-destructive/5 p-3"
            : "gradient-card space-y-1 border-primary/40 p-3"
      }
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className={`h-3.5 w-3.5 shrink-0 ${danger ? "text-destructive" : "text-primary"}`} aria-hidden />
        <span className="[overflow-wrap:anywhere]">{label}</span>
      </div>
      <div
        className={
          hero
            ? "font-display text-2xl tabular-nums text-primary"
            : muted
              ? "font-display text-xl tabular-nums text-muted-foreground"
              : "font-display text-xl tabular-nums"
        }
      >
        {missing ? t("liveFinance.unknown") : value}
      </div>
      {sub && <div className="text-xs leading-snug text-muted-foreground">{sub}</div>}
      {!missing && metric?.partial && (
        <div className="text-xs text-warning">
          {t("seriesMetrics.coverage", { n: metric.contributingCount, total: metric.totalCount })}
        </div>
      )}
    </Card>
  );
}

/**
 * KPI tiles with the money-truth hierarchy (framework rule: buy-in is PASS-THROUGH, not revenue):
 * the club's estimated fees (fee/rake) leads; buy-in volume + prize pool trail as clearly-labeled
 * pass-through; the observed/estimated GTD overlay cost shows as a cost, split by source (never mixed).
 */
export function OverviewCards({
  economics,
  overlayCost = null,
  avgContribution = null,
}: {
  economics: SeriesEconomics;
  overlayCost?: OverlayCostSummary | null;
  /** Biên đóng góp TB / giải đã đo (từ computeContributionByType via avgContributionPerEvent) — flag-gated. */
  avgContribution?: { value: number | null; measuredCount: number } | null;
}) {
  const { t, i18n } = useTranslation();
  const countFmt = new Intl.NumberFormat(i18n.language);
  const money = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "VND" });
  const e = economics;
  const share = e.reentryShare;
  return (
    <div className="grid [overflow-wrap:anywhere] grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      <Kpi
        icon={Receipt}
        label={t("seriesMetrics.fees")}
        value={money.format(e.totalRake.value)}
        metric={e.totalRake}
        sub={t("seriesMetrics.feesNote")}
        hero
      />
      {avgContribution && avgContribution.value !== null && (
        <Kpi
          icon={Scale}
          label={t("seriesMetrics.contribution")}
          value={money.format(Math.round(avgContribution.value))}
          sub={t("seriesMetrics.contributionNote", { n: avgContribution.measuredCount })}
          danger={avgContribution.value < 0}
        />
      )}
      <Kpi icon={CalendarDays} label={t("seriesMetrics.events")} value={countFmt.format(e.events)} />
      <Kpi icon={Users} label={t("seriesMetrics.entries")} value={countFmt.format(e.totalEntries.value)} metric={e.totalEntries} />
      <Kpi icon={UserCheck} label={t("seriesMetrics.players")} value={countFmt.format(e.uniquePlayers.value)} metric={e.uniquePlayers} sub={t("seriesMetrics.playersNote")} />
      <Kpi icon={RefreshCw} label={t("seriesMetrics.reentries")} value={countFmt.format(e.reentries.value)} metric={e.reentries} />
      {share && (
        <Card className="col-span-2 space-y-1 border-primary/40 p-3">
          <div className="text-xs text-muted-foreground">{t("seriesMetrics.share")}</div>
          <div className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
            <strong className="text-xl">
              {new Intl.NumberFormat(i18n.language, { style: "percent", maximumFractionDigits: 1 })
                .format(share.reentries / share.entries)}
            </strong>
            <span>{countFmt.format(share.reentries)} / {countFmt.format(share.entries)}</span>
          </div>
          <p className="text-xs text-muted-foreground">{t("seriesMetrics.rule")}</p>
          {share.events < e.events && (
            <p className="text-xs text-warning">
              {t("seriesMetrics.coverage", { n: share.events, total: e.events })} · {t("seriesMetrics.pair")}
            </p>
          )}
        </Card>
      )}
      {overlayCost && overlayCost.observedRows > 0 && (
        <Kpi
          icon={ShieldAlert}
          label={t("seriesMetrics.observed")}
          value={money.format(overlayCost.observed)}
          sub={t("seriesMetrics.observedNote", { n: overlayCost.observedRows })}
          danger
        />
      )}
      {overlayCost && overlayCost.estimatedRows > 0 && (
        <Kpi
          icon={ShieldAlert}
          label={t("seriesMetrics.estimate")}
          value={money.format(overlayCost.estimated)}
          sub={t("seriesMetrics.estimateNote", { n: overlayCost.estimatedRows })}
          danger
        />
      )}
      <Kpi
        icon={Coins}
        label={t("seriesMetrics.buyin")}
        value={money.format(e.totalBuyIn.value)}
        metric={e.totalBuyIn}
        sub={t("seriesMetrics.pass")}
        muted
      />
      <Kpi
        icon={Trophy}
        label={t("seriesMetrics.pool")}
        value={money.format(e.totalPrizePool.value)}
        metric={e.totalPrizePool}
        sub={t("seriesMetrics.pass")}
        muted
      />
    </div>
  );
}
