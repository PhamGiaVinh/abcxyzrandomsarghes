import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MessageCircle, Home, CalendarDays, User, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { FEATURES } from "@/lib/featureFlags";

type DealerTab = { to: string; end: boolean; icon: LucideIcon; key: string; fallback: string };

const BASE_TABS: DealerTab[] = [
  { to: "/dealer", end: true, icon: Home, key: "home", fallback: "Trang chủ" },
  { to: "/dealer/day", end: false, icon: CalendarDays, key: "schedule", fallback: "Lịch làm" },
  { to: "/dealer/account", end: false, icon: User, key: "account", fallback: "Tài khoản" },
];

const SALARY_TAB: DealerTab = { to: "/dealer/salary", end: false, icon: Wallet, key: "salary", fallback: "Lương" };

export function DealerBottomNav() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const tabs = [BASE_TABS[0], {
    ...BASE_TABS[1], to: pathname === "/dealer/week" ? pathname : "/dealer/day",
  }, ...(FEATURES.workChat ? [{to:"/dealer/messages",end:true,icon:MessageCircle,key:"messages",fallback:"Tin nhắn"}] : []), ...(FEATURES.dealerSelfSalary ? [SALARY_TAB] : []), BASE_TABS[2]];
  const colsClass = tabs.length === 5 ? "grid-cols-5" : tabs.length === 4 ? "grid-cols-4" : "grid-cols-3";
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-border/60 bg-background/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <div className={cn("mx-auto grid h-[64px] max-w-md items-stretch", colsClass)}>
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cn(
                "flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors",
                isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    "flex items-center justify-center w-11 h-7 rounded-full transition-colors",
                    isActive && "bg-primary/15"
                  )}
                >
                  <tab.icon className={cn("w-5 h-5", isActive && "drop-shadow-[0_0_6px_hsl(var(--primary)/0.7)]")} />
                </span>
                <span className="font-medium leading-tight">{tab.key==="messages"?t("workChat.title"):t(`dealer.nav.${tab.key}`, tab.fallback)}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
