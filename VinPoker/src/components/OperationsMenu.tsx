import { BarChart3, ClipboardList, Coins, Landmark, LayoutGrid, Megaphone, PanelsTopLeft, Radio, Spade, Table2, UtensilsCrossed, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useOperationalCapabilities } from "@/hooks/useOperationalCapabilities";
import { FEATURES } from "@/lib/featureFlags";
import { canShowOwnerDailyDigestMenu } from "@/ops/digest/ownerDailyDigestMenuGate";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Navigation only. The destination still verifies the actor and club.
export function OperationsMenu() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { isAdmin, isClubAdmin, isClubOwner, isDealer } = useAuth();
  const access = useOperationalCapabilities();
  const canFnb = (FEATURES.fnbCounter && access.hasFacet("can_fnb_cashier"))
    || (FEATURES.fnbKitchen && access.hasFacet("can_fnb_kitchen"))
    || (FEATURES.fnbGuestOrder && (access.hasFacet("can_fnb_server") || access.hasFacet("can_fnb_cashier")))
    || ((FEATURES.fnbModule || FEATURES.fnbDemo) && (isClubOwner || isAdmin));
  const digest = canShowOwnerDailyDigestMenu({
    isAdmin, isClubAdmin, isClubOwner, featureEnabled: FEATURES.ownerDailyDigestWebReport,
  });

  const groups = [
    { title: t("opsMenu.play"), entries: [
      { to: "/tracker", icon: Radio, title: "Tracker", enabled: access.allows("tracker"), hint: t("opsMenu.hands") },
      { to: "/floor", icon: LayoutGrid, title: "Floor", enabled: access.allows("floor") },
      { to: "/dealer-swing", icon: Table2, title: "Dealer Swing", enabled: access.allows("dealer-control") },
      { to: "/chip-ops", icon: Coins, title: "Chip Master", enabled: FEATURES.chipOps && access.allows("chip-ops") },
      { to: "/dealer", icon: Spade, title: "Dealer App", enabled: isDealer || isAdmin || isClubOwner },
    ] },
    { title: t("opsMenu.service"), entries: [
      { to: "/cashier", icon: Wallet, title: t("opsMenu.cashier"), enabled: access.allows("cashier") },
      { to: "/fnb/hub", root: "/fnb", icon: UtensilsCrossed, title: "F&B", enabled: canFnb },
      { to: "/marketing", icon: Megaphone, title: t("marketing.navTitle"), enabled: FEATURES.marketingModule && access.allows("marketing") },
    ] },
    { title: t("opsMenu.management"), entries: [
      { to: "/club/admin/daily-digest", icon: ClipboardList, title: t("opsMenu.daily"), enabled: digest },
      { to: "/club/admin/series-intelligence", icon: BarChart3, title: "Series Intelligence", enabled: FEATURES.clubSeriesIntelligence && access.allows("series") },
      { to: "/finance", icon: Landmark, title: t("financeWorkspace.title"), enabled: access.allows("finance") },
      { to: "/accountant", icon: ClipboardList, title: t("opsMenu.accounting"), enabled: access.allows("accountant") },
    ] },
  ].map(group => ({ ...group, entries: group.entries.filter(entry => entry.enabled) }))
    .filter(group => group.entries.length);
  if (!groups.length) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={t("layout.operations")}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-2 text-xs font-bold text-primary hover:bg-primary/20">
          <PanelsTopLeft className="size-[18px] shrink-0" aria-hidden />
          <span className="hidden min-[520px]:inline">{t("layout.operationsShort")}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} aria-label={t("layout.operations")}
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-[min(20rem,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-xl border-border bg-popover p-1.5">
        {groups.map(group => (
          <DropdownMenuGroup key={group.title} aria-label={group.title} className="border-t first:border-t-0">
            <DropdownMenuLabel className="px-3 pt-3 text-xs font-semibold text-primary">{group.title}</DropdownMenuLabel>
            {group.entries.map(entry => {
              const { to, icon: Icon, title } = entry;
              const root = "root" in entry && entry.root || to;
              const active = pathname === root || pathname.startsWith(root + "/");
              const hint = "hint" in entry && entry.hint;
              return (
                <DropdownMenuItem key={to} asChild className="min-h-11 cursor-pointer gap-3 rounded-lg px-3 py-2 aria-[current=page]:bg-[#841226] aria-[current=page]:text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                  <Link to={to} aria-current={active ? "page" : undefined} aria-label={title}>
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {title}
                      {hint && <span className="block text-xs opacity-85">{hint}</span>}
                    </span>
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
