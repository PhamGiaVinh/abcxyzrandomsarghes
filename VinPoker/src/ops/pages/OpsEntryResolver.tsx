import { useTranslation } from "react-i18next";
import { moduleDescription, moduleLabel } from "./opsModuleLabels";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { Loader2, Search, ShieldAlert, ShieldX } from "lucide-react";
import { OPS_TOUR_CASHIER_ENABLED } from "@/lib/featureFlags";
import { DocumentRedirect } from "@/components/DocumentRedirect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOpsAuth } from "@/ops/auth/OpsAuthProvider";
import { useOpsCapabilities } from "@/ops/auth/OpsCapabilityProvider";
import { resolveOpsEntry } from "@/ops/auth/opsCapabilityRouting";
import { requiresInvitePasswordSetup } from "@/ops/auth/opsInviteCompletion";
import type { OpsSuperAdminClub } from "@/ops/auth/opsCapabilityContract";
import {
  getOpsModule,
  OPS_FNB_DESTINATIONS,
  type OpsModuleDefinition,
  type OpsModuleId,
} from "@/ops/registry/opsModuleRegistry";
import { useOpsWorkspace } from "@/ops/workspace/OpsWorkspaceProvider";

export function OpsRequireSession({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, loading } = useOpsAuth();
  const location = useLocation();
  if (loading) return <OpsLoading label={t("opsAccess.checking")} />;
  if (!user) {
    return (
      <Navigate
        to="/ops/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }
  if (requiresInvitePasswordSetup() && location.pathname !== "/ops/account") {
    return <Navigate to="/ops/account?mode=reset-password&source=invite" replace />;
  }
  return <>{children}</>;
}

export function OpsEntryResolver() {
  const { t } = useTranslation();
  const capabilities = useOpsCapabilities();
  if (capabilities.loading) return <OpsLoading label={t("opsEntry.access")} />;
  if (capabilities.scopeError) return <OpsAccessDenied message={capabilities.scopeError} />;
  const destination = resolveOpsEntry({
    availableModuleRoutes: capabilities.availableModules.map((module) => module.route),
  });
  if (destination === "access-denied") {
    return <OpsAccessDenied message={t("opsEntry.none")} />;
  }
  return <Navigate to={destination} replace />;
}

export function OpsModuleGate({
  capability,
  children,
}: {
  capability: OpsModuleId;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const capabilities = useOpsCapabilities();
  const [params] = useSearchParams();
  const clubId = params.get("club");
  const location = useLocation();
  const module = getOpsModule(capability);
  const allowedClubIds = capabilities.moduleClubIds(capability);

  if (capabilities.loading) return <OpsLoading label={t("opsEntry.access")} />;
  if (capabilities.scopeError) return <OpsAccessDenied message={capabilities.scopeError} />;
  if (!capabilities.availableModules.some((available) => available.id === module.id)) {
    return <OpsAccessDenied message={t("opsEntry.cannotOpen", { name: moduleLabel(t, module) })} />;
  }

  if (module.defaultState === "BLOCKED" || module.defaultState === "DISABLED") {
    return <OpsModuleStatus module={module} />;
  }

  // Cross the document boundary only after this module and club are verified.
  // Never import the player auth/client into Ops or carry a stale tournament/tab.
  const ambiguousClub = params.getAll("club").length > 1 || clubId === "";
  const unavailableClub = clubId && !capabilities.isSuperAdmin && !allowedClubIds.includes(clubId);
  if (module.id === "fnb" && (ambiguousClub || unavailableClub)) {
    if (!capabilities.isSuperAdmin && !allowedClubIds.length) {
      return <OpsAccessDenied message={t("opsEntry.wrong")} />;
    }
    return <OpsClubPicker module={module} clubIds={allowedClubIds} reselect />;
  }
  const operationalRoute = module.id === "fnb" && clubId
    ? (OPS_FNB_DESTINATIONS[location.pathname] ?? module.operationalRoute) + "?club=" + encodeURIComponent(clubId)
    : module.id === "marketing" && location.pathname === module.route && clubId
    ? module.operationalRoute + "?club=" + encodeURIComponent(clubId)
    : location.pathname === module.route ? module.operationalRoute : undefined;
  const content = module.id === "cashier" && OPS_TOUR_CASHIER_ENABLED && location.pathname === module.route && clubId
    ? <Navigate to={`/ops/cashier/tour?club=${encodeURIComponent(clubId)}`} replace />
    : operationalRoute
    ? <DocumentRedirect to={operationalRoute} preserveCurrentLocation={false} />
    : children ?? <OpsModuleStatus module={module} />;

  if (!clubId) {
    if (!capabilities.isSuperAdmin && allowedClubIds.length === 1) {
      const route = module.id === "fnb" ? location.pathname : module.route;
      return <Navigate to={`${route}?club=${encodeURIComponent(allowedClubIds[0])}`} replace />;
    }
    return <OpsClubPicker module={module} clubIds={allowedClubIds} />;
  }

  if (allowedClubIds.includes(clubId)) return <>{content}</>;
  if (!capabilities.isSuperAdmin) {
    return <OpsAccessDenied message={t("opsEntry.wrong")} />;
  }

  return (
    <SuperAdminClubGate key={clubId} clubId={clubId}>
      {content}
    </SuperAdminClubGate>
  );
}

function SuperAdminClubGate({ clubId, children }: { clubId: string; children: ReactNode }) {
  const { t } = useTranslation();
  const capabilities = useOpsCapabilities();
  const workspace = useOpsWorkspace();
  const cached = workspace.verifiedSuperAdminClubs.get(clubId);
  const [state, setState] = useState<"loading" | "allowed" | "denied">(cached ? "allowed" : "loading");

  useEffect(() => {
    if (cached) {
      setState("allowed");
      return;
    }
    let active = true;
    void capabilities.verifySuperAdminClub(clubId)
      .then((club) => {
        if (!active) return;
        if (!club) {
          setState("denied");
          return;
        }
        workspace.rememberVerifiedSuperAdminClub(club);
        setState("allowed");
      })
      .catch(() => {
        if (active) setState("denied");
      });
    return () => { active = false; };
  }, [cached, capabilities, clubId, workspace]);

  if (state === "loading") return <OpsLoading label={t("opsEntry.checking")} />;
  if (state === "denied") {
    return <OpsAccessDenied message={t("opsEntry.failed")} />;
  }
  return <>{children}</>;
}

export function OpsClubPicker({ module, clubIds, reselect = false }: { module: OpsModuleDefinition; clubIds: string[]; reselect?: boolean }) {
  const { t } = useTranslation();
  const capabilities = useOpsCapabilities();
  const workspace = useOpsWorkspace();
  const { pathname } = useLocation();
  const area = module.id === "fnb" && OPS_FNB_DESTINATIONS[pathname] ? pathname.split("/").pop() : null;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<OpsSuperAdminClub[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const directClubs = useMemo(() => clubIds.map((id) => ({
    club_id: id,
    club_name: capabilities.clubs.find((club) => club.id === id)?.name ?? t("opsEntry.club", { id: maskId(id) }),
  })), [capabilities.clubs, clubIds, t]);
  const choices = capabilities.isSuperAdmin ? results ?? [] : directClubs;

  const search = async () => {
    if (busy) return;
    setResults(null);
    setBusy(true);
    setError(false);
    try {
      setResults(await capabilities.searchSuperAdminClubs({ search: query, limit: 30 }));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-3xl py-6">
      <p className="text-sm font-medium text-[var(--ops-neon)]">{t("opsEntry.picker")}</p>
      <h1 className="mt-1 text-2xl font-semibold text-[var(--ops-text)]">
        {area ? t("fnbVenue." + area) : moduleLabel(t, module)}
      </h1>
      <p role={reselect ? "alert" : undefined} className="mt-2 text-sm leading-6 text-[var(--ops-muted)]">
        {t(reselect ? "opsEntry.reselect" : "opsEntry.pickHint")}
      </p>
      {capabilities.isSuperAdmin && (
        <form role="search" className="mt-5 flex gap-2" onSubmit={event => { event.preventDefault(); void search(); }}>
          <Input
            type="search"
            aria-label={t("opsEntry.searchLabel")}
            value={query}
            readOnly={busy}
            onChange={event => { setQuery(event.target.value); setResults(null); setError(false); }}
            placeholder={t("opsEntry.searchHint")}
            className="min-h-11 min-w-0 border-[var(--ops-line-strong)] bg-[var(--ops-bg)] text-base text-[var(--ops-text)]"
          />
          <Button type="submit" className="min-h-11 shrink-0" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Search className="h-4 w-4" />}
            {t("opsEntry.search")}
          </Button>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-rose-200">{t("opsEntry.searchError")}</p>}
      {capabilities.isSuperAdmin && results?.length === 0 && (
        <p role="status" className="mt-3 text-sm text-[var(--ops-muted)]">{t("opsEntry.empty")}</p>
      )}
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        {choices.map((club) => (
          <button
            key={club.club_id}
            type="button"
            className="min-h-16 min-w-0 rounded-xl border border-[var(--ops-line-strong)] bg-[var(--ops-surface)] px-4 py-3 text-left text-sm text-[var(--ops-text)] hover:bg-[var(--ops-surface-hi)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ops-neon)]"
            onClick={() => {
              if (capabilities.isSuperAdmin) workspace.rememberVerifiedSuperAdminClub(club);
              void workspace.selectWorkspace(module, club.club_id);
            }}
          >
            <span className="font-semibold [overflow-wrap:anywhere]">{club.club_name}</span>
            <span className="mt-1 block text-xs text-[var(--ops-muted)]">{maskId(club.club_id)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function OpsModuleStatus({ module }: { module: OpsModuleDefinition }) {
  const { t } = useTranslation();
  const locked = module.defaultState === "BLOCKED" || module.defaultState === "DISABLED";
  return (
    <section className="mx-auto w-full max-w-3xl py-8">
      <div className="rounded-3xl border border-white/10 bg-[var(--ops-surface)] p-6 sm:p-8">
        <ShieldAlert className={locked ? "h-7 w-7 text-amber-300" : "h-7 w-7 text-[var(--ops-neon)]"} />
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-white">{moduleLabel(t, module)}</h1>
          <span className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#c9d8d0]">
            {t("opsEntry." + module.defaultState)}
          </span>
        </div>
        <p className="mt-3 text-sm leading-6 text-[var(--ops-muted)]">{moduleDescription(t, module)}</p>
        {module.disabledReasonCode && (
          <p className="mt-4 rounded-xl bg-amber-300/8 px-3 py-2 text-xs text-amber-200">
            {module.disabledReasonCode}
          </p>
        )}
        {!locked && (
          <p className="mt-4 text-xs text-[var(--ops-muted)]">
            {t("opsEntry.notReady")}
          </p>
        )}
      </div>
    </section>
  );
}

export function OpsAccessDenied({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-[70dvh] items-center justify-center px-4 text-white">
      <div className="w-full max-w-md rounded-3xl border border-rose-300/15 bg-[var(--ops-surface)] p-6 text-center">
        <ShieldX className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-4 text-xl font-semibold">{t("opsEntry.denied")}</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-400">{message}</p>
        <Button asChild variant="outline" className="mt-5 min-h-11 w-full">
          <a href="/">{t("opsEntry.home")}</a>
        </Button>
      </div>
    </main>
  );
}

export function OpsLoading({ label }: { label: string }) {
  return (
    <main className="flex min-h-[70dvh] items-center justify-center text-zinc-300">
      <Loader2 className="mr-3 h-5 w-5 motion-safe:animate-spin text-[var(--ops-neon)]" />
      {label}
    </main>
  );
}

function maskId(value: string): string {
  return value.length > 10 ? `${value.slice(0, 5)}…${value.slice(-4)}` : value;
}
