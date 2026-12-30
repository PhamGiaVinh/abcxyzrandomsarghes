import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import type { SalaryClub } from "@/lib/staffSalary/types";
import type { AccountantCapabilities } from "@/hooks/accountant/useAccountantCapabilities";
import { StaffPtFund } from "@/components/accountant/StaffPtFund";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { PtCashSources } from '@/components/accountant/PtCashSources';
import { PayrollDelegation } from '@/components/cashier/PayrollDelegation';
import { useOperationalCapabilities } from "@/hooks/useOperationalCapabilities";
import { usePayrollClubSelection } from "@/hooks/usePayrollClubSelection";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { BarChart3, Calculator, ReceiptText, Table2, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { FEATURES } from "@/lib/featureFlags";
import { RouteLoader } from "@/components/RouteLoader";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { staffSalarySource } from "@/lib/staffSalary/dataSource";
import { useSalaryClubs } from "@/hooks/staffSalary/useStaffSalary";
import { useAccountantCapabilities } from "@/hooks/accountant/useAccountantCapabilities";
import { PendingDbNotice } from "@/components/accountant/PendingDbNotice";
import DealerPtWageTab from "@/components/cashier/DealerPtWageTab";
import DealerPayrollTab from "@/components/cashier/DealerPayrollTab";
import { StaffDirectoryManager } from "@/components/accountant/StaffDirectoryManager";
import { AccountantFnbTab } from "@/components/accountant/AccountantFnbTab";
import { AccountantFinanceTab } from "@/components/accountant/AccountantFinanceTab";
import ClubExpenses from "./ClubExpenses";
import StaffSalaryChot from "./StaffSalaryChot";

/**
 * Accountant workspace (/accountant) — the dedicated, role-gated "Kế toán" area, parallel
 * to the cashier / tracker / floor dashboards. Only accountants (club_accountants), club
 * owners, and admins reach it; everyone else is redirected.
 *
 * With FEATURES.accountantWorkspace OFF this renders exactly the pre-workspace page
 * (StaffSalaryChot) — a clean kill-switch. With it ON, a tabbed shell: tab availability is
 * decided by get_accountant_capabilities (per-domain server authz probe), NEVER inferred
 * from empty data. Every write keeps its server-side gate; the UI is presentation only.
 */
export default function AccountantDashboard() {
  const { t } = useTranslation();
  const { loading, authError, user, session, isAdmin } = useAuth();
  const source = staffSalarySource();
  const access = useOperationalCapabilities();
  const gateOk = !loading && !authError && !access.loading && !access.error && !!user && access.allows("accountant");

  const clubsQuery = useSalaryClubs(source, gateOk && FEATURES.accountantWorkspace);
  const clubs = clubsQuery.isError ? [] : clubsQuery.data ?? [];
  const {selected:activeClub, choose:setClubId, removed} = usePayrollClubSelection(
    JSON.stringify([user?.id, sessionReadEpoch(session), source, isAdmin]),
    gateOk && !clubsQuery.isPaused ? clubs : [],
  );
  const activeClubId = activeClub?.id ?? null;
  const { caps } = useAccountantCapabilities(FEATURES.accountantWorkspace ? activeClubId : null);

  if (loading || access.loading) return <RouteLoader />;
  if (authError || access.error) return <p role="alert" className="p-6">{t("accountDesk.authError")}</p>;
  if (!user) return <Navigate to="/auth" replace />;
  if (!access.allows("accountant")) return <Navigate to="/" replace />;

  // Kill-switch: exact pre-workspace behavior.
  if (!FEATURES.accountantWorkspace) return <StaffSalaryChot />;

  return (
    <div className="container mx-auto max-w-6xl px-4 py-6 space-y-4">
      <header className="vb-masthead vb-work flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl text-primary min-w-0 inline-flex items-center gap-2">
              <Calculator className="w-6 h-6 shrink-0" />
              {t("accountDesk.title")}
            </h1>
            {activeClub && <Badge variant="outline" className="text-[10px]">
              {activeClub?.role === "accountant" ? t("accountDesk.accountant") : activeClub?.role === "owner" ? t("accountDesk.owner") : t("accountDesk.admin")}
            </Badge>}
          </div>
          <p className="text-[12px] text-muted-foreground max-w-2xl">
            {t("accountDesk.help")}
          </p>
        </div>
        {clubs.length === 1 && activeClub && <bdi className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{activeClub.name}</bdi>}
        {(clubs.length > 1 || (clubs.length === 1 && !activeClub)) && (
          <div className="min-w-0 w-full sm:w-64">
            <Select value={activeClubId ?? ""} onValueChange={setClubId}>
              <SelectTrigger aria-label={t("accountDesk.pick")} className="h-auto min-h-11 bg-background border-border text-left [&>span]:line-clamp-none">
                <SelectValue placeholder={t("accountDesk.pick")} />
              </SelectTrigger>
              <SelectContent>
                {clubs.map((club) => (
                  <SelectItem className="min-h-11 [overflow-wrap:anywhere]" key={club.id} value={club.id}>
                    {club.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </header>

      {clubsQuery.isError ? (
        <p role="alert">{t("accountDesk.failed")}</p>
      ) : clubsQuery.isPaused ? (
        <p role="status">{t("accountDesk.paused")}</p>
      ) : !clubsQuery.data ? (
        <p role="status">{t("accountDesk.loading")}</p>
      ) : !activeClub ? (
        <p role="status">{clubs.length
          ? t(removed ? "accountDesk.missing" : "accountDesk.pickFirst")
          : t("accountDesk.empty")}</p>
      ) : (
        <ClubTabs
          key={JSON.stringify([user.id, sessionReadEpoch(session), activeClub.id, activeClub.role, isAdmin])}
          activeClub={activeClub} caps={caps} isAdmin={isAdmin} user={user} session={session}
        />
      )}
    </div>
  );
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)} className="rounded-lg border border-border px-3">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{title}</summary>
      {open && <div className="pb-3">{children}</div>}
    </details>
  );
}

function ClubTabs({ activeClub, caps, user, session, isAdmin }: {
  activeClub: SalaryClub;
  caps: AccountantCapabilities;
  user: { id: string };
  session: ReturnType<typeof useAuth>["session"];
  isAdmin: boolean;
}) {
  const { t } = useTranslation();
  const activeClubId = activeClub.id;
  const [salaryView, setSalaryView] = useState<"staff" | "dealer" | "pt">("staff");
  // Section visibility does not grant payroll actions. Each action still requires server authorization.
  const hasOwnerAdmin = !!activeClub && (isAdmin || activeClub.role === "owner" || activeClub.role === "admin");
  const dealerAvailable = hasOwnerAdmin || (caps.state === "ok" && caps.payroll);
  const staffAvailable = hasOwnerAdmin || (caps.state === "ok" && caps.staff);
  const expensesAvailable = hasOwnerAdmin || (caps.state === "ok" && caps.expenses);
  const fnbAvailable = hasOwnerAdmin || (caps.state === "ok" && caps.fnbReport);
  const financeAvailable = hasOwnerAdmin || (caps.state === "ok" && caps.financeSummary);
  const hideApprovalActions = !hasOwnerAdmin;

  return (
    <Tabs defaultValue="salary" className="space-y-4">
      <TabsList className="grid h-auto grid-cols-3 items-stretch">
        <TabsTrigger value="salary" className="min-h-11 min-w-0 flex-col gap-1.5 whitespace-normal px-1 text-center text-xs [overflow-wrap:anywhere] sm:flex-row sm:text-sm">
          <Wallet className="w-4 h-4" />
          {t("accountDesk.payroll")}
        </TabsTrigger>
        <TabsTrigger value="expenses" className="min-h-11 min-w-0 flex-col gap-1.5 whitespace-normal px-1 text-center text-xs [overflow-wrap:anywhere] sm:flex-row sm:text-sm">
          <ReceiptText className="w-4 h-4" />
          {t("accountDesk.expenses")}
        </TabsTrigger>
        <TabsTrigger value="report" className="min-h-11 min-w-0 flex-col gap-1.5 whitespace-normal px-1 text-center text-xs [overflow-wrap:anywhere] sm:flex-row sm:text-sm">
          <BarChart3 className="w-4 h-4" />
          {t("accountDesk.report")}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="salary" className="space-y-3">
        {FEATURES.ptCashSources && activeClub && dealerAvailable && <PtCashSources actor={user.id} club={activeClub.id}/>}
        {FEATURES.payrollDelegation && activeClub && hasOwnerAdmin && <PayrollDelegation clubName={activeClub.name} actor={user.id} club={activeClub.id}/>}
        <Disclosure title={t("accountDesk.directory")}>
          {staffAvailable
            ? <StaffDirectoryManager key={activeClub.id} clubId={activeClub.id} />
            : <PendingDbNotice state={caps.state === "ok" ? "forbidden" : caps.state} />}
        </Disclosure>
        <div className={cn("grid rounded-lg border border-border bg-card p-0.5", FEATURES.salaryTabV2 ? "grid-cols-3" : "grid-cols-2")}>
          {(["staff", "dealer", "pt"] as const).filter(v => v !== "pt" || FEATURES.salaryTabV2).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={salaryView === v}
              onClick={() => setSalaryView(v)}
              className={cn(
                "inline-flex min-h-11 min-w-0 flex-col items-center justify-center gap-1.5 rounded-md px-1 py-1.5 text-center text-[13px] [overflow-wrap:anywhere] sm:flex-row font-medium transition-colors",
                salaryView === v ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {v === "staff" ? <Wallet className="w-3.5 h-3.5" /> : <Table2 className="w-3.5 h-3.5" />}
              {t(v === "staff" ? "accountDesk.staff" : v === "dealer" ? "accountDesk.dealerFt" : "accountDesk.dealerPt")}
            </button>
          ))}
        </div>

        {salaryView === "staff" ? (
          activeClub && staffAvailable ? (
            <>
              {FEATURES.staffPtFund && FEATURES.ptStatementDelegation && FEATURES.ptCashSources && FEATURES.payrollDelegation &&
                <StaffPtFund key={JSON.stringify([activeClub.id,user.id,sessionReadEpoch(session)])}
                  club={activeClub.id} clubName={activeClub.name} actor={user.id} epoch={sessionReadEpoch(session)}/>}
              <StaffSalaryChot embedded scopedClubId={activeClub.id} />
            </>
          ) : (
            <PendingDbNotice state={caps.state === "ok" ? "forbidden" : caps.state} />
          )
        ) : activeClub && dealerAvailable && salaryView === "pt" && FEATURES.salaryTabV2 ? (
          <DealerPtWageTab
            key={JSON.stringify([user.id, activeClub.id, activeClub.role])}
            clubIds={[activeClub.id]}
            clubs={[{ id: activeClub.id, name: activeClub.name }]}
            ownerClubIds={activeClub.role === "owner" ? [activeClub.id] : []}
            readOnly={!hasOwnerAdmin}
            finalizeStatements
          />
        ) : activeClub && dealerAvailable && salaryView === "dealer" ? (
          <DealerPayrollTab
            clubIds={[activeClub.id]}
            clubs={[{ id: activeClub.id, name: activeClub.name }]}
            showShiftReviews
            hideApprovalActions={hideApprovalActions}
          />
        ) : (
          <PendingDbNotice state={caps.state === "ok" ? "forbidden" : caps.state} />
        )}
      </TabsContent>

      <TabsContent value="expenses">
        {activeClub && expensesAvailable ? (
          <ClubExpenses embedded scopedClubId={activeClub.id} />
        ) : (
          <PendingDbNotice state={caps.state === "ok" ? "forbidden" : caps.state} />
        )}
      </TabsContent>

      <TabsContent value="report" className="space-y-3">
        {activeClub && financeAvailable ? (
          <AccountantFinanceTab clubId={activeClubId} cashActor={FEATURES.ptCashSources ? user.id : undefined} />
        ) : (
          <PendingDbNotice state={caps.state === "ok" ? "forbidden" : caps.state} />
        )}
        {activeClub && fnbAvailable && (
          <Disclosure title={t("accountDesk.food")}>
            <AccountantFnbTab clubId={activeClub.id} />
          </Disclosure>
        )}
      </TabsContent>
    </Tabs>
  );
}
