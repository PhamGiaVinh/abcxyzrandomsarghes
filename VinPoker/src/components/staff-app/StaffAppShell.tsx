import { WorkDraftScope, useWorkDraftScope } from "@/components/groups/WorkDraftScope";
import { ClubMembershipPicker } from "@/components/ClubMembershipPicker";
import { useTranslation } from "react-i18next";
import { Navigate, Outlet, useMatch, useSearchParams } from "react-router-dom";
import { IdCard } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useStaffLink } from "@/hooks/staff/useStaffLink";
import { FEATURES } from "@/lib/featureFlags";
import { RouteLoader } from "@/components/RouteLoader";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { BackButton } from "@/components/BackButton";
import { StaffBottomNav } from "./StaffBottomNav";
import { StaffClubSwitcher } from "./StaffClubSwitcher";
import { StaffComingSoon } from "./StaffComingSoon";
import { Button } from "@/components/ui/button";

export default function StaffAppShell() {
  const { t } = useTranslation();
  const { user, session, isAdmin, isClubOwner, loading: authLoading } = useAuth();
  const { loading, source, error, refetch, isFetching, memberships, staff, selectionLost, setSelectedStaffId } = useStaffLink(true);
  const drafts = useWorkDraftScope(user?.id, session, source === "live" ? staff : null,
    authLoading || loading || !!error);
  const [searchParams] = useSearchParams();
  const messages = useMatch("/staff/messages");
  const mockPreview = !FEATURES.staffApp && searchParams.get("preview") === "mock";
  const allowPreview = isAdmin || isClubOwner || mockPreview;

  if (authLoading || loading) return <RouteLoader />;
  if (source === "live" && !user) {
    const resume = messages && FEATURES.staffApp && FEATURES.workChat;
    return <Navigate to="/auth" replace state={resume ? { chatPortal: "staff" } : undefined} />;
  }
  if (!FEATURES.staffApp && !allowPreview) return <StaffComingSoon />;
  if(error)return <div role="alert" className="mx-auto max-w-md space-y-3 p-4">
    <h1 className="font-bold">{t("staffTime.profileError")}</h1>
    <p className="text-sm text-muted-foreground">{t("staffTime.profileHint")}</p>
    <Button disabled={isFetching} onClick={()=>{void refetch();}}>{t("staffTime.profileRetry")}</Button>
  </div>;

  if (!staff && memberships.length) return (
    <ClubMembershipPicker changed={selectionLost} select={setSelectedStaffId}
      clubs={memberships.map(m => ({ id: m.staffId, name: m.clubName, clubId: m.clubId }))} />
  );

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-background/85 border-b border-border/60 pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div className="mx-auto w-full max-w-md flex items-center justify-between gap-2 px-4 h-14">
          <div className="flex items-center gap-2 min-w-0">
            <span className="grid place-items-center w-9 h-9 rounded-xl bg-card border border-primary/30 text-primary shrink-0">
              <IdCard className="w-5 h-5" />
            </span>
            <div className={(memberships?.length > 1 ? "hidden min-[460px]:block " : "") + "leading-tight min-w-0"}>
              <div className="text-sm font-display font-black tracking-[0.14em] text-primary">VBACKER</div>
              <div className="text-[11px] text-muted-foreground -mt-0.5 truncate">{t("staffTime.portal")}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <StaffClubSwitcher />
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-md px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] animate-fade-in">
        <BackButton to="/" label={t("staffTime.back")} className="mb-2" />
        {!FEATURES.staffApp && allowPreview && (
          <div className="mb-3 rounded-xl border border-primary/35 bg-primary/10 px-3 py-2 text-[12px] text-primary">
            {t("staffTime.preview")}
          </div>
        )}
        <WorkDraftScope.Provider value={drafts}>
          <Outlet key={JSON.stringify([user?.id, staff?.clubId, staff?.staffId])} />
        </WorkDraftScope.Provider>
      </main>

      <StaffBottomNav />
    </div>
  );
}
