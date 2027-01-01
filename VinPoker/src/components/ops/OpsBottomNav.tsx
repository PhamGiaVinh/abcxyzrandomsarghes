import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import { Bell, LayoutDashboard, Layers3, UserRound, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type OpsTab = { to: string; icon: LucideIcon; label: string };

const HUB_TABS: readonly OpsTab[] = [
  { to: "/ops/select-module", icon: LayoutDashboard, label: "overview" },
  { to: "/ops/select-module?view=spaces", icon: Layers3, label: "workspaces" },
  { to: "/ops/alerts", icon: Bell, label: "alerts" },
  { to: "/ops/account", icon: UserRound, label: "account" },
];

export function OpsBottomNav() {
  const { t } = useTranslation();
  const location = useLocation();
  const spaces = new URLSearchParams(location.search).get("view") === "spaces";
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/8 bg-[#2b0b10]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
      <div className="mx-auto grid min-h-16 max-w-lg grid-cols-4">
        {HUB_TABS.map((tab) => {
          const [pathname, search = ""] = tab.to.split("?");
          const isActive = location.pathname === pathname
            && (pathname !== "/ops/select-module" || Boolean(search) === spaces);
          return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f5c570]",
              isActive ? "text-[#f5c570]" : "text-[#d8bfb0]",
            )}
          >
            <tab.icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} />
            <span className="text-center [overflow-wrap:anywhere]">{t("opsEntry." + tab.label)}</span>
          </Link>
          );
        })}
      </div>
    </nav>
  );
}
