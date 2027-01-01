import { WorkDraftScope, useWorkDraftScope } from "@/components/groups/WorkDraftScope";
import { ClubMembershipPicker } from "@/components/ClubMembershipPicker";
import { DealerSchedule } from "./DealerSchedule";
import { useTranslation } from "react-i18next";
import { Spade } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import { FEATURES } from "@/lib/featureFlags";
import { RouteLoader } from "@/components/RouteLoader";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { DealerBottomNav } from "./DealerBottomNav";
import { DealerNotificationBell } from "./DealerNotificationBell";
import { DealerComingSoon } from "./DealerComingSoon";
import { DealerClubSwitcher } from "./DealerClubSwitcher";
import { DealerLogin } from "./DealerLogin";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/BackButton";

/**
 * Dealer Mobile App shell — its own 5-tab mobile chrome, separate from the main
 * player/operator Layout. Gating (in order):
 *  1. loading → RouteLoader
 *  2. live mode + not signed in → redirect /auth
 *  3. flag OFF + not admin/owner → DealerComingSoon (keeps the unreleased app dark)
 *  4. otherwise → render shell. Scheduling screens self-gate on the dealer link;
 *     Careers/Account stay reachable for un-linked users (open market).
 */
export default function DealerAppShell() {
  const { t } = useTranslation();
  const { user, session, isAdmin, isClubOwner, loading: authLoading } = useAuth();
  const { loading, source, dealer, memberships, unavailable, retry, selectionLost, setSelectedDealerId } = useDealerLink(true);
  const drafts = useWorkDraftScope(user?.id, session, source === "live" ? dealer : null,
    authLoading || loading || !!unavailable);

  const compact = (memberships?.length ?? 0) > 1;
  const flagOn = FEATURES.dealerMobileApp;
  const allowPreview = isAdmin || isClubOwner;

  if (authLoading || loading) return <RouteLoader />;
  // Live mode + not signed in → the dealer-app login (account code + password the
  // Telegram bot sent, or the one-tap link), instead of the shared email login.
  if (source === "live" && !user) return <DealerLogin />;
  if (!flagOn && !allowPreview) return <DealerComingSoon />;
  if (unavailable) return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-12">
      <BackButton to="/" label={t("dealer.exitToMain")} />
      <p role="alert">{t("dispatch.linkFailed")}</p>
      <Button className="min-h-11 h-auto whitespace-normal" onClick={() => void retry()}>
        {t("dispatch.retryLink")}
      </Button>
    </main>
  );

  if (!dealer && memberships.length) return (
    <ClubMembershipPicker changed={selectionLost} select={setSelectedDealerId}
      clubs={memberships.map(m => ({ id: m.dealerId, name: m.clubName, clubId: m.clubId }))} />
  );

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-background/85 border-b border-border/60 pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div className="mx-auto w-full max-w-md flex items-center justify-between gap-2 px-4 h-14">
          <div className="flex shrink-0 items-center gap-2">
            <span className="grid place-items-center w-9 h-9 rounded-xl bg-card border border-primary/30 text-primary">
              <Spade className="w-5 h-5" />
            </span>
            <div className={compact ? "hidden min-[460px]:block leading-tight" : "leading-tight"}>
              <div className="text-sm font-display font-black tracking-[0.14em] text-primary">VBACKER</div>
              <div className="max-w-28 text-[11px] text-muted-foreground -mt-0.5">
                {t("dealer.appTagline", "Dealer · Cổng nhân viên")}
              </div>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-1.5 [&>[role=combobox]]:shrink-0">
            <DealerClubSwitcher />
            <LanguageSwitcher />
            <DealerNotificationBell />
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-md px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] animate-fade-in">
        <BackButton to="/" label={t("dealer.exitToMain", "Về app chính")} className="mb-2" />
        <WorkDraftScope.Provider value={drafts}>
          <DealerSchedule key={JSON.stringify([user?.id, dealer?.clubId, dealer?.dealerId])} />
        </WorkDraftScope.Provider>
      </main>

      <DealerBottomNav />
    </div>
  );
}
