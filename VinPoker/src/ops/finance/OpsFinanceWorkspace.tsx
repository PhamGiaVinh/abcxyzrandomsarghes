import {useOpsAuth} from "@/ops/auth/OpsAuthProvider";
import {sessionReadEpoch} from "@/lib/sessionReadEpoch";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { useOpsCapabilities } from "@/ops/auth/OpsCapabilityProvider";
import {
  currentMonthFinanceRange,
  loadFinanceSummary,
  type FinanceSummaryRead,
} from "@/ops/finance/financeReadAdapter";
import { FinanceWorkspaceView } from "@/ops/finance/FinanceWorkspaceView";
import { useOpsWorkspace } from "@/ops/workspace/OpsWorkspaceProvider";
import { OPS_CASHIER_MUTATIONS_ENABLED } from "@/ops/opsMutations";
import CashierCashflowPanel from "./CashierCashflowPanel";
import TourRevenuePanel from "./TourRevenuePanel";
import { startLiveReportRefresh } from "@/lib/liveReportRefresh";
import {FEATURES} from '@/lib/featureFlags';
import {wageMonthRange} from '@/lib/wageMinuteRange';
const WageMinuteAttributionCard=lazy(()=>import('@/components/finance/WageMinuteAttributionCard').then(module=>({default:module.WageMinuteAttributionCard})));

export default function OpsFinanceWorkspace() {
  const client = useSupabaseClient();
  const {user,session}=useOpsAuth();
  const capabilities = useOpsCapabilities();
  const { selectedClubId } = useOpsWorkspace();
  const financeClubIds = capabilities.moduleClubIds("finance");
  const clubId = selectedClubId
    && (capabilities.isSuperAdmin || financeClubIds.includes(selectedClubId))
    ? selectedClubId
    : null;
  const [revision, setRevision] = useState(0);
  const [range, setRange] = useState(currentMonthFinanceRange);
  const wageRange=useMemo(()=>FEATURES.wageMinuteAttribution?wageMonthRange(range.from):null,[range.from]);
  const [state, setState] = useState<{
    clubId: string | null;
    loading: boolean;
    summary: FinanceSummaryRead | null;
    blockedReason: string | null;
  }>({ clubId: null, loading: true, summary: null, blockedReason: null });

  useEffect(() => {
    if (!clubId || capabilities.loading || capabilities.scopeError) {
      setState({clubId:null,loading:true,summary:null,blockedReason:null});
      return;
    }
    let active = true;
    const load = async () => {
      const currentRange = currentMonthFinanceRange();
      setState(previous=>({ clubId, loading: true, summary: previous.clubId===clubId?previous.summary:null, blockedReason: null }));
      try {
        const summary = await loadFinanceSummary(client, clubId, currentRange);
        if (active) {
          setRange(currentRange);
          setState({ clubId, loading: false, summary, blockedReason: null });
        }
      } catch (error: unknown) {
        if (active) setState({ clubId, loading: false, summary: null, blockedReason: safeErrorCode(error) });
      }
    };
    const stop = startLiveReportRefresh(load);
    return () => { active = false; stop(); };
  }, [capabilities.loading, capabilities.scopeError, client, clubId, revision]);

  const clubName = useMemo(
    () => capabilities.clubs.find((club) => club.id === clubId)?.name ?? "CLB đã chọn",
    [capabilities.clubs, clubId],
  );

  return (<>
    <FinanceWorkspaceView
      clubName={clubName}
      range={range}
      summary={!capabilities.loading && !capabilities.scopeError && clubId && state.clubId === clubId ? state.summary : null}
      loading={capabilities.loading || state.clubId !== clubId || state.loading}
      blockedReason={capabilities.scopeError ?? (capabilities.loading ? null : !clubId ? "FINANCE_CLUB_SCOPE_REQUIRED" : state.clubId === clubId ? state.blockedReason : null)}
      onRefresh={() => setRevision((value) => value + 1)}
    />
    {clubId && !capabilities.loading && !capabilities.scopeError && <TourRevenuePanel key={clubId} clubId={clubId} />}
    {FEATURES.wageMinuteAttribution && wageRange && user && clubId && !capabilities.loading && !capabilities.scopeError
      && state.clubId===clubId && state.summary && <Suspense fallback={<p role="status">Đang mở phân bổ nhân sự…</p>}>
        <WageMinuteAttributionCard clubId={clubId} from={wageRange.from} to={wageRange.to} actorId={user.id} epoch={sessionReadEpoch(session)}/>
      </Suspense>}
    {clubId && !capabilities.loading && !capabilities.scopeError && state.clubId === clubId && state.summary
      && OPS_CASHIER_MUTATIONS_ENABLED && <CashierCashflowPanel key={`${clubId}:${range.from}:${range.to}`} clubId={clubId} range={range} manualBankContext={user?{actorId:user.id,epoch:sessionReadEpoch(session)}:undefined} />}
  </>);
}

function safeErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return "FINANCE_SUMMARY_RPC_UNAVAILABLE";
  return /^[A-Z0-9_]+$/u.test(error.message) ? error.message : "FINANCE_SUMMARY_RPC_UNAVAILABLE";
}
