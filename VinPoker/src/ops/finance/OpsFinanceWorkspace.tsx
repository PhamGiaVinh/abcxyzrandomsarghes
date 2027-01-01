import { useEffect, useMemo, useRef, useState } from "react";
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

export default function OpsFinanceWorkspace() {
  const rakeHeading = useRef<HTMLHeadingElement>(null);
  const client = useSupabaseClient();
  const capabilities = useOpsCapabilities();
  const { selectedClubId } = useOpsWorkspace();
  const financeClubIds = capabilities.moduleClubIds("finance");
  const clubId = selectedClubId
    && (capabilities.isSuperAdmin || financeClubIds.includes(selectedClubId))
    ? selectedClubId
    : null;
  const [revision, setRevision] = useState(0);
  const [range, setRange] = useState(currentMonthFinanceRange);
  const [state, setState] = useState<{
    clubId: string | null;
    updatedAt?: number;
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
      setState(previous=>({ clubId, loading: true, updatedAt:previous.clubId===clubId?previous.updatedAt:undefined, summary: previous.clubId===clubId?previous.summary:null, blockedReason: null }));
      try {
        const summary = await loadFinanceSummary(client, clubId, currentRange);
        if (active) {
          setRange(currentRange);
          setState({ clubId, loading: false, updatedAt:Date.now(), summary, blockedReason: null });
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
      // Month-to-now advances every poll. Reset the UI only on a new club or month.
      key={JSON.stringify([clubId, range.from])}
      onShowRake={() => {
        rakeHeading.current?.focus({ preventScroll: true });
        rakeHeading.current?.scrollIntoView?.({ block: "start" });
      }}
      updatedAt={state.updatedAt}
      clubName={clubName}
      range={range}
      summary={!capabilities.loading && !capabilities.scopeError && clubId && state.clubId === clubId ? state.summary : null}
      loading={capabilities.loading || state.clubId !== clubId || state.loading}
      blockedReason={capabilities.scopeError ?? (capabilities.loading ? null : !clubId ? "FINANCE_CLUB_SCOPE_REQUIRED" : state.clubId === clubId ? state.blockedReason : null)}
      onRefresh={() => setRevision((value) => value + 1)}
    />
    {clubId && !capabilities.loading && !capabilities.scopeError && <TourRevenuePanel headingRef={rakeHeading} key={clubId} clubId={clubId} />}
    {clubId && !capabilities.loading && !capabilities.scopeError && state.clubId === clubId && state.summary
      && OPS_CASHIER_MUTATIONS_ENABLED && <CashierCashflowPanel key={`${clubId}:${range.from}:${range.to}`} clubId={clubId} range={range} />}
  </>);
}

function safeErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return "FINANCE_SUMMARY_RPC_UNAVAILABLE";
  return /^[A-Z0-9_]+$/u.test(error.message) ? error.message : "FINANCE_SUMMARY_RPC_UNAVAILABLE";
}
