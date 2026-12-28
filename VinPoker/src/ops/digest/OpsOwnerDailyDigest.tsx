import { useDigestHistory } from "./useDigestHistory";
import { useOpsAuth } from "@/ops/auth/OpsAuthProvider";
import OpsSupportDay from "./OpsSupportDay";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useOpsCapabilities } from "@/ops/auth/OpsCapabilityProvider";
import { OwnerDailyDigestView, type OwnerDigestViewState } from "@/ops/digest/OwnerDailyDigestView";
import {
  loadOwnerDailyDigestReport,
  isOwnerDigestReportDate,
  type OwnerDailyDigestReadSource,
} from "@/ops/digest/ownerDailyDigestReadAdapter";
import { useOpsWorkspace } from "@/ops/workspace/OpsWorkspaceProvider";

export default function OpsOwnerDailyDigest() {
  const { user, loading, verificationRevision } = useOpsAuth();
  const { suspended } = useDigestHistory("ops");
  if (!user || loading || suspended) return null;
  return <AccountDigest key={JSON.stringify([user.id, verificationRevision])} />;
}

function AccountDigest() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const capabilities = useOpsCapabilities();
  const { selectedClubId } = useOpsWorkspace();
  const allowedClubIds = capabilities.moduleClubIds("daily-digest");
  const clubId = selectedClubId
    && (capabilities.isSuperAdmin || allowedClubIds.includes(selectedClubId))
    ? selectedClubId
    : null;
  const [state, setState] = useState<OwnerDigestViewState>({ kind: "loading" });
  const [stateScope, setStateScope] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  const reportDate = searchParams.get("date");
  const dateValid = reportDate === null || isOwnerDigestReportDate(reportDate);
  const readScope = JSON.stringify([clubId, reportDate]);

  useEffect(() => {
    if (!clubId || capabilities.loading || capabilities.scopeError || !dateValid) return;
    let current = true;
    setRefreshing(true);
    setState({ kind: "loading" });
    setStateScope(readScope);

    void resolveReadSource()
      .then((source) => loadOwnerDailyDigestReport(source, { clubId, ...(reportDate !== null ? { reportDate } : {}) }))
      .then((report) => {
        if (current) setState(report ? { kind: "ready", report } : { kind: "empty" });
      })
      .catch((error: unknown) => {
        if (!current) return;
        const code = safeErrorCode(error);
        setState(code === "OWNER_DIGEST_READ_BOUNDARY_NOT_LIVE"
          ? { kind: "unavailable", code }
          : { kind: "error", code });
      })
      .finally(() => {
        if (current) setRefreshing(false);
      });

    return () => {
      current = false;
    };
  }, [capabilities.loading, capabilities.scopeError, clubId, revision, dateValid, readScope, reportDate]);

  const clubName = capabilities.clubs.find((club) => club.id === clubId)?.name ?? "CLB đã chọn";

  const day = reportDate ?? (stateScope === readScope && state.kind === "ready" ? state.report.reportDate : null);
  return (<>
    <OwnerDailyDigestView
      clubName={clubName}
      state={capabilities.scopeError ? { kind: "error", code: "OWNER_DIGEST_SCOPE_UNAVAILABLE" }
        : !dateValid ? { kind: "error", code: "OWNER_DIGEST_DATE_MALFORMED" }
        : stateScope === readScope ? state : { kind: "loading" }}
      reportDate={reportDate}
      onReportDateChange={value => setSearchParams(previous => { const next = new URLSearchParams(previous); if (value === null) next.delete("date"); else next.set("date", value); return next; }, { replace: true })}
      refreshing={refreshing}
      environmentLabel={import.meta.env.DEV ? "TEST" : undefined}
      onRefresh={() => setRevision((value) => value + 1)}
      onChangeClub={() => navigate("/ops/daily-digest")}
    />
    {import.meta.env.VITE_ASSISTANT_OWNER === "true" && clubId && day && dateValid &&
      !capabilities.loading && !capabilities.scopeError &&
      capabilities.scope.some(row => row.club_id === clubId && row.can_owner) &&
      <OpsSupportDay key={revision} club={clubId} day={day} />}
  </>);
}

async function resolveReadSource(): Promise<OwnerDailyDigestReadSource> {
  if (import.meta.env.DEV) {
    const fixture = await import("@/ops/digest/ownerDailyDigestFixtures");
    return fixture.ownerDailyDigestFixtureSource;
  }
  const source = await import("@/ops/digest/ownerDailyDigestSupabaseRuntimeSource");
  return source.ownerDailyDigestSupabaseSource;
}

function safeErrorCode(error: unknown): string {
  if (!(error instanceof Error) || !/^[A-Z0-9_]+$/u.test(error.message)) {
    return "OWNER_DIGEST_READ_FAILED";
  }
  return error.message;
}
