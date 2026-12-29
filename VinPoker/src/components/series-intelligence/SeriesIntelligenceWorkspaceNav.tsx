import { useTranslation } from "react-i18next";
import { BarChart3, MapPinned } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { FEATURES } from "@/lib/featureFlags";
import { cn } from "@/lib/utils";

type SeriesIntelligenceWorkspace = "operations" | "market";

export function SeriesIntelligenceWorkspaceNav({
  active,
}: {
  active: SeriesIntelligenceWorkspace;
}) {
  const { t } = useTranslation();
  const marketEnabled =
    FEATURES.seriesMarketVerifiedJeju || FEATURES.seriesMarketVietnamSupply;

  return (
    <nav
      aria-label={t("seriesNav.workspace")}
      className="min-w-0"
      data-testid="series-intelligence-workspace-nav"
    >
      <div className={cn("grid gap-1 rounded-xl border border-border/70 bg-card p-1", marketEnabled && "grid-cols-2")}>
        <Button
          asChild
          size="sm"
          variant={active === "operations" ? "secondary" : "ghost"}
          className={cn("h-auto min-h-11 min-w-0 gap-1.5 whitespace-normal rounded-lg px-1.5 py-2 text-center text-sm leading-tight [overflow-wrap:anywhere]", active === "operations" && "bg-[#841226] text-white hover:bg-[#711021] hover:text-white")}
        >
          <Link
            to="/club/admin/series-intelligence"
            aria-current={active === "operations" ? "page" : undefined}
          >
            <BarChart3 className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
            {t("seriesNav.operations")}
          </Link>
        </Button>

        {marketEnabled && (
          <Button
            asChild
            size="sm"
            variant={active === "market" ? "secondary" : "ghost"}
            className={cn("h-auto min-h-11 min-w-0 gap-1.5 whitespace-normal rounded-lg px-1.5 py-2 text-center text-sm leading-tight [overflow-wrap:anywhere]", active === "market" && "bg-[#841226] text-white hover:bg-[#711021] hover:text-white")}
          >
            <Link
              to="/club/admin/market-intelligence"
              aria-current={active === "market" ? "page" : undefined}
            >
              <MapPinned className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
              {t("seriesNav.market")}
            </Link>
          </Button>
        )}
      </div>
    </nav>
  );
}
