import { useTranslation } from "react-i18next";
import { NavLink } from "react-router-dom";
import { MessageCircle, Home, Timer, User, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { FEATURES } from "@/lib/featureFlags";

type StaffTab = { to: string; end: boolean; icon: LucideIcon; label: string };

const BASE_TABS: StaffTab[] = [
  { to: "/staff", end: true, icon: Home, label: "Trang chủ" },
  { to: "/staff/attendance", end: false, icon: Timer, label: "Chấm công" },
  { to: "/staff/account", end: false, icon: User, label: "Tài khoản" },
];

const SALARY_TAB: StaffTab = { to: "/staff/salary", end: false, icon: Wallet, label: "Lương" };

export function StaffBottomNav() {
  const { t } = useTranslation();
  const tabs = [BASE_TABS[0],BASE_TABS[1],...(FEATURES.workChat?[{to:"/staff/messages",end:true,icon:MessageCircle,label:"Tin nhắn"}]:[]),...(FEATURES.staffSelfSalary?[SALARY_TAB]:[]),BASE_TABS[2]];
  const colsClass = tabs.length === 5 ? "grid-cols-5" : tabs.length === 4 ? "grid-cols-4" : "grid-cols-3";

  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-border/60 bg-background/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <div className={cn("mx-auto grid min-h-[64px] max-w-md items-stretch", colsClass)}>
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            onClick={tab.to === "/staff/messages" ? event => {
              // Navigating to the bare route would discard the open view and workVisit.
              if (event.currentTarget.getAttribute("aria-current") === "page" &&
                !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) event.preventDefault();
            } : undefined}
            className={({ isActive }) =>
              cn(
                "flex min-w-0 flex-col items-center justify-center gap-0.5 py-1 text-[0.6875rem] transition-colors",
                isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className={cn("flex items-center justify-center w-11 max-w-full h-7 shrink-0 rounded-full transition-colors", isActive && "bg-primary/15")}>
                  <tab.icon className="w-5 h-5" />
                </span>
                <span className="max-w-full text-center [overflow-wrap:anywhere] font-medium leading-tight">
                  {t(tab.to === "/staff/messages" ? "workChat.title" : tab.to === "/staff" ? "staffNav.home" : "staffNav." + tab.to.split("/").pop(), { context: "nav", defaultValue: tab.label })}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
