import { digestLoginUrl, digestSourceGroup, digestSourceRevision } from "@/lib/digestNavigation";
import OwnerSupportDay from "@/ops/digest/OwnerSupportDay";
import OwnerApprovals from "@/ops/digest/OwnerSupportDayApprovals";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useDigestHistory } from "@/ops/digest/useDigestHistory";
import { Navigate, useSearchParams } from "react-router-dom";
import { Building2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  selectOwnerDailyDigestClub,
  type OwnerDailyDigestAccessibleClub,
} from "@/ops/digest/ownerDailyDigestClubSelection";
import type { OwnerDailyDigestClubScopeSource } from "@/ops/digest/ownerDailyDigestClubScopeSource";
import { OwnerDailyDigestView, type OwnerDigestViewState } from "@/ops/digest/OwnerDailyDigestView";
import {
  loadOwnerDailyDigestReport,
  isOwnerDigestReportDate,
  type OwnerDailyDigestReadSource,
} from "@/ops/digest/ownerDailyDigestReadAdapter";

export default function OwnerDailyDigest() {
  const auth = useAuth();
  const [revision, setRevision] = useState(0);
  const { suspended, revision: restored } = useDigestHistory("primary");
  const refresh = () => setRevision(value => value + 1);
  if (suspended) return null;
  const key = JSON.stringify([revision, restored, auth.user?.id, auth.isAdmin, auth.isClubAdmin, auth.isClubOwner, auth.loading]);
  return <AccountDigest key={key} auth={auth} onRefresh={refresh} />;
}

// Discard club choices and report data before rendering a different account.
type DigestProps = { auth: ReturnType<typeof useAuth>; onRefresh: () => void };

function AccountDigest(props: DigestProps) {
  const [denied, setDenied] = useState(false);
  const onDenied = useCallback(() => setDenied(true), []);
  if (denied) return <main className="mx-auto max-w-xl p-5">
    <p role="alert">Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.</p>
    <button type="button" className="min-h-11 underline" onClick={props.onRefresh}>Thử lại</button>
  </main>;
  // Unmount both reports and discard in-flight reads until a fresh scope lookup.
  return <ScopedDigest {...props} onDenied={onDenied} />;
}

function ScopedDigest({ auth, onRefresh, onDenied }: DigestProps & { onDenied: () => void }) {
  const { user, isAdmin, isClubAdmin, isClubOwner, loading } = auth;
  const [searchParams, setSearchParams] = useSearchParams();
  const authorized = isAdmin || isClubOwner || isClubAdmin;
  const [redirectReady, setRedirectReady] = useState(false);
  const [clubs, setClubs] = useState<OwnerDailyDigestAccessibleClub[]>([]);
  const [clubsLoading, setClubsLoading] = useState(true);
  const [clubsError, setClubsError] = useState(false);
  const [state, setState] = useState<OwnerDigestViewState>({ kind: "loading" });
  const [stateScope, setStateScope] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (loading || authorized) {
      setRedirectReady(false);
      return;
    }
    const timeout = window.setTimeout(() => setRedirectReady(true), 1500);
    return () => window.clearTimeout(timeout);
  }, [authorized, loading]);

  useEffect(() => {
    if (loading || !user || !authorized) return;
    let current = true;
    setClubsLoading(true);
    setClubsError(false);

    void resolveClubScopeSource().then((source) => source.listClubs()).then((data) => {
      if (!current) return;
      setClubs(data);
      setClubsLoading(false);
    }).catch(() => {
      if (!current) return;
      setClubs([]);
      setClubsError(true);
      setClubsLoading(false);
    });

    return () => {
      current = false;
    };
  }, [authorized, loading, user]);

  const requestedClubId = searchParams.get("club");
  const selectedClub = useMemo(
    () => selectOwnerDailyDigestClub(clubs, requestedClubId),
    [clubs, requestedClubId],
  );
  const reportDate = searchParams.get("date");
  const supportGroup = digestSourceGroup(searchParams);
  const supportRevision = digestSourceRevision(searchParams);
  const dateValid = supportRevision !== null && (reportDate === null || isOwnerDigestReportDate(reportDate));
  const useV2 = isClubOwner && import.meta.env.VITE_ASSISTANT_OWNER === "true" && !!reportDate &&
    !!selectedClub && (import.meta.env.VITE_ASSISTANT_DIGEST_V2_CLUBS ?? "").split(",").includes(selectedClub.id);
  const readScope = JSON.stringify([selectedClub?.id, reportDate, useV2, supportRevision]);

  useEffect(() => {
    if (!selectedClub || clubsLoading || clubsError || !dateValid) return;
    let current = true;
    setRefreshing(true);
    setState({ kind: "loading" });
    setStateScope(readScope);

    void resolveReadSource(useV2, supportRevision ?? undefined)
      .then((source) => loadOwnerDailyDigestReport(source, { clubId: selectedClub.id, ...(reportDate !== null ? { reportDate } : {}) }))
      .then((report) => {
        if (current) setState(report ? { kind: "ready", report } : { kind: "empty" });
      })
      .catch((error: unknown) => {
        if (!current) return;
        const code = safeErrorCode(error);
        if (code === "OWNER_DIGEST_FORBIDDEN") return onDenied();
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
  }, [clubsError, clubsLoading, selectedClub, dateValid, readScope, reportDate, onDenied, useV2, supportRevision]);

  useEffect(() => {
    if (supportRevision && dateValid && selectedClub && !clubsLoading && !refreshing) {
      const heading=document.getElementById("support-day");
      if (!supportGroup) {
        heading?.scrollIntoView?.({ block: "start" });
        return;
      }
      // Digest V2 above the snapshot can finish later and move the list.
      const frame=requestAnimationFrame(()=>{
        const target=heading?.closest("[data-support-panel]")?.querySelector(
          supportGroup==="food-bot" || supportGroup==="food-staff" ? `section[data-morning="${supportGroup}"] > h4` :
          supportGroup==="model-costs" || supportGroup==="lookups" || supportGroup==="ratings" || supportGroup==="campaign" ? `[data-morning="${supportGroup}"]` :
          supportGroup==="served" ? 'section[data-morning="served"]' :
            `details[open][data-morning="${supportGroup}"] > summary`);
        target?.scrollIntoView({block:supportGroup==="model-costs" || supportGroup==="lookups" || supportGroup==="ratings" || supportGroup==="campaign" ? "start" : "center",behavior:"instant"});
      });
      return ()=>cancelAnimationFrame(frame);
    }
  }, [supportGroup,supportRevision,dateValid,selectedClub,clubsLoading,refreshing,reportDate]);

  if (loading || (!authorized && !redirectReady)) return null;
  if (!user) {
    return <Navigate to={digestLoginUrl(searchParams)} replace />;
  }
  if (!authorized) return <Navigate to="/" replace />;
  if (supportRevision === null) return <PageMessage title="Liên kết báo cáo CSKH không hợp lệ"
    body="Mở lại đường dẫn gốc trong bản tin hoặc danh sách nguồn theo ngày." />;

  return (
    <main className="mx-auto w-full max-w-[1500px] px-3 py-5 sm:px-5 lg:px-8 lg:py-8">
      {!clubsLoading && !clubsError && (clubs.length > 1 || (clubs.length === 1 && !selectedClub)) && (
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-white/10 bg-[#191215] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <label htmlFor="daily-digest-club" className="flex items-center gap-2 text-sm font-semibold text-[#fff2dc]">
            <Building2 className="h-4 w-4 text-emerald-300" aria-hidden="true" /> CLB đang xem
          </label>
          <select
            id="daily-digest-club"
            value={selectedClub?.id ?? ""}
            onChange={(event) => setSearchParams(previous => { const next = new URLSearchParams(previous); next.delete("supportRevision"); next.delete("supportGroup"); next.set("club", event.target.value); return next; }, { replace: true })}
            className="min-h-11 min-w-64 rounded-xl border border-[#e6c084]/40 bg-[#24171b] px-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084]"
          >
            {!selectedClub && <option value="" disabled>Chọn CLB để xem báo cáo</option>}
            {clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
          </select>
        </div>
      )}

      {import.meta.env.VITE_ASSISTANT_APPROVALS === "true" && isClubOwner && user &&
        !clubsLoading && !clubsError && selectedClub && dateValid &&
        <OwnerApprovals club={selectedClub.id} viewer={user.id} name={selectedClub.name} onDenied={onDenied}/>}
      {clubsLoading ? (
        <div className="h-80 animate-pulse rounded-3xl border border-white/7 bg-[#191215]" aria-label="Đang tải danh sách CLB" />
      ) : clubsError ? (
        <PageMessage title="Không tải được CLB" body="Phiên đăng nhập vẫn được giữ nguyên. Hãy thử tải lại trang sau ít phút." />
      ) : requestedClubId !== null && !selectedClub ? (
        <PageMessage
          title="Bạn không có quyền xem CLB này"
          body={clubs.length > 0
            ? "Hãy chọn một CLB trong danh sách để xem báo cáo."
            : "Tài khoản này chưa có quyền xem Báo cáo ngày của CLB nào."}
        />
      ) : !selectedClub ? (
        <PageMessage title="Chưa được gán CLB" body="Tài khoản này chưa có quyền xem Báo cáo ngày của CLB nào." />
      ) : (
        <OwnerDailyDigestView
          clubName={selectedClub.name}
          state={!dateValid ? { kind: "error", code: "OWNER_DIGEST_DATE_MALFORMED" } : stateScope === readScope ? state : { kind: "loading" }}
          reportDate={reportDate}
          onReportDateChange={value => setSearchParams(previous => { const next = new URLSearchParams(previous); next.delete("supportRevision"); next.delete("supportGroup"); if (value === null) next.delete("date"); else next.set("date", value); return next; }, { replace: true })}
          refreshing={refreshing}
          environmentLabel={import.meta.env.DEV ? "TEST" : undefined}
          onRefresh={onRefresh}
        />
      )}
      {import.meta.env.VITE_ASSISTANT_OWNER === "true" && isClubOwner && user && !clubsLoading && !clubsError && selectedClub && dateValid && (
        <OwnerSupportDay onAccessDenied={onDenied} sourceRevision={supportRevision} sourceGroup={supportGroup} club={selectedClub.id}
          digest={stateScope === readScope && state.kind === "ready" ? state.report : undefined}
          day={reportDate ?? (stateScope === readScope && state.kind === "ready" ? state.report.reportDate : null)} />
      )}
    </main>
  );
}

function PageMessage({ title, body }: { title: string; body: string }) {
  return (
    <section role="status" className="flex min-h-80 flex-col items-center justify-center rounded-3xl border border-amber-300/20 bg-amber-300/8 px-5 text-center">
      <ShieldCheck className="h-8 w-8 text-amber-200" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-semibold text-white">{title}</h1>
      <p className="mt-2 max-w-xl text-sm leading-6 text-[#dacabc]">{body}</p>
    </section>
  );
}

async function resolveReadSource(useV2: boolean, revision?: number): Promise<OwnerDailyDigestReadSource> {
  if (import.meta.env.DEV) {
    const fixture = await import("@/ops/digest/ownerDailyDigestFixtures");
    return fixture.ownerDailyDigestFixtureSource;
  }
  const source = await import("@/ops/digest/ownerDailyDigestPrimaryRuntimeSource");
  return useV2 ? source.versionedOwnerSource(revision) : source.ownerDailyDigestPrimarySupabaseSource;
}

async function resolveClubScopeSource(): Promise<OwnerDailyDigestClubScopeSource> {
  if (import.meta.env.DEV) {
    const fixture = await import("@/ops/digest/ownerDailyDigestFixtures");
    return fixture.ownerDailyDigestFixtureClubScopeSource;
  }
  const runtime = await import("@/ops/digest/ownerDailyDigestClubScopeRuntimeSource");
  return runtime.ownerDailyDigestClubScopeRuntimeSource;
}

function safeErrorCode(error: unknown): string {
  if (!(error instanceof Error) || !/^[A-Z0-9_]+$/u.test(error.message)) {
    return "OWNER_DIGEST_READ_FAILED";
  }
  return error.message;
}
