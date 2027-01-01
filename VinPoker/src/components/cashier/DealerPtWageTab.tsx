import i18n from "@/i18n";
import { useTranslation } from "react-i18next";
import { FEATURES } from "@/lib/featureFlags";
import { usePayrollActions } from "./PayrollDelegation";
import { startLiveReportRefresh } from "@/lib/liveReportRefresh";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import { PayrollClubGate } from "./PayrollClubGate";
import { useLayoutEffect, useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { formatVND } from "@/lib/format";
import {
  getPtWageAccrualPresentation,
  projectPtWageBalanceVnd,
} from "@/lib/dealerPtWagePresentation";
import {
  buildDealerPtWageGlobalPolicyRequest,
  buildDealerPtWagePolicyRequest,
  PT_WAGE_POLICY_REASON_LIMIT,
} from "@/lib/dealerPtWagePolicyControl";
import DealerPtWageGlobalPolicyControl from "@/components/cashier/DealerPtWageGlobalPolicyControl";
import { useAuth } from "@/hooks/useAuth";
import { PtStatementControl } from "./PtStatementControl";
import { WifiOff, RefreshCw, Loader2, Clock, Coins, Wallet, Info, ShieldCheck, ShieldOff } from "lucide-react";

/**
 * Salary-C — Operator "Theo giờ · Part-time" sub-tab. Live accruing balances per PT dealer
 * + full-payment-then-reset via the Salary-B1 RPCs (get_club_pt_wages / pay_part_time_balance).
 *
 * Generated client types can lag the controlled database contract, so the RPCs are called
 * through the untyped client (same pattern as useDealerLink / useDealerPayroll's
 * save_payroll_period). This tab is dark for routine operators until
 * FEATURES.salaryTabV2 is ON; owners/admins can access it first for controlled
 * UAT. The server recomputes + resets payments. Policy changes are an
 * owner/admin intent only; the RPC rechecks authorization and writes audit.
 */

type ClubRow = { id: string; name: string };

interface PtDealer {
  dealer_id: string;
  full_name: string;
  hourly_rate_vnd: number;
  accrued_minutes: number;
  balance_vnd: number;
  last_reset_at: string | null;
  current_shift_open: boolean;
  current_shift_start: string | null;
  accrual_mode?: string | null;
  standby_accrual_enabled?: boolean;
  current_shift_cap_reached?: boolean;
  live_accrual_active?: boolean;
  last_payment: { amount_vnd: number; paid_at: string } | null;
}

interface PtWageResponse {
  dealers?: PtDealer[];
  accrual_mode?: string | null;
  standby_accrual_enabled?: boolean;
  policy_effective_from?: string | null;
}

interface PtWageGlobalPolicyResponse {
  future_club_enabled?: boolean;
}

interface Props {
  clubIds: string[];
  clubs: ClubRow[];
  readOnly?: boolean;
  finalizeStatements?: boolean;
  ownerClubIds?: string[];
}

type RpcError = { message?: string } | null;
type RpcResponse = { data: unknown; error: RpcError };

const db = supabase as unknown as {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<RpcResponse>;
};

function rpcErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

function fmtHMS(ms: number): string {
  let s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function DealerPtWageTab(props: Props) {
  const { t } = useTranslation();
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  const [connection, setConnection] = useState(0);
  useLayoutEffect(() => {
    if (!props.finalizeStatements) return;
    const disconnect = () => {
      setOffline(true);
      // Also invalidate the old dialog if offline and online are batched.
      setConnection(value => value + 1);
    };
    const reconnect = () => setOffline(false);
    setOffline(navigator.onLine === false);
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", reconnect);
    };
  }, [props.finalizeStatements]);

  return <PayrollClubGate clubs={props.clubs} clubIds={props.clubIds}>
    {club => props.finalizeStatements && offline
      ? <div role="status" className="flex max-w-lg gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground">
          <WifiOff aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <p className="font-semibold">{t("liveFinance.offline")}</p>
            <p className="text-sm text-muted-foreground">{t("ptStatement.reconnect")}</p>
          </div>
        </div>
      : <PtWageScope key={connection} {...props} activeClub={club} />}
  </PayrollClubGate>;
}

function PtWageScope({ activeClub, readOnly = false, finalizeStatements = false, ownerClubIds }: Props & { activeClub: ClubRow }) {
  const { user, isAdmin } = useAuth();
  const { t } = useTranslation();
  const activeClubId = activeClub.id;

  const scoped = finalizeStatements && ownerClubIds !== undefined && FEATURES.ptStatementDelegation
    && FEATURES.payrollDelegation && FEATURES.ptCashSources;
  const {rights} = usePayrollActions(scoped ? activeClubId : "", user?.id, null, null);

  const [dealers, setDealers] = useState<PtDealer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clubAccrualMode, setClubAccrualMode] = useState<string | null>(null);
  const [standbyAccrualEnabled, setStandbyAccrualEnabled] = useState(false);
  const [globalPolicyReady, setGlobalPolicyReady] = useState(false);
  const [globalFutureClubEnabled, setGlobalFutureClubEnabled] = useState(false);
  const [globalPolicyLoading, setGlobalPolicyLoading] = useState(false);
  const fetchedAtRef = useRef<number>(Date.now());
  const snapshotClubRef = useRef<string | null>(null);
  const fetchSequenceRef = useRef(0);
  const globalPolicySequenceRef = useRef(0);
  const activeClubIdRef = useRef(activeClubId);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  // This counter only tracks direct balance payments from this mounted tab.
  // Statement payments are reconciled from their own server receipts below.
  const showSessionPaid = !readOnly && !finalizeStatements;
  const [paidSession, setPaidSession] = useState(0);

  // pay dialog
  const [payOpen, setPayOpen] = useState(false);
  const [payDealer, setPayDealer] = useState<PtDealer | null>(null);
  const [payMethod, setPayMethod] = useState("cash");
  const [payRef, setPayRef] = useState("");
  const [paying, setPaying] = useState(false);

  // Policy changes are never bulk-applied from the client. Each selected club
  // gets a separately authorized RPC call and audit reason.
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyReason, setPolicyReason] = useState("");
  const [policyAcknowledged, setPolicyAcknowledged] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const policySubmitRef = useRef(false);
  const canFinalizeForClub = !readOnly && (scoped
    ? rights?.owner === true
    : isAdmin || ownerClubIds?.includes(activeClubId) === true);
  const canManagePolicy = canFinalizeForClub;
  useLayoutEffect(() => {
    if (canManagePolicy) return;
    setPolicyOpen(false);
    setPolicyReason("");
    setPolicyAcknowledged(false);
  }, [canManagePolicy]);
  useLayoutEffect(() => {
    activeClubIdRef.current = activeClubId;
    return () => {
      activeClubIdRef.current = "";
      fetchSequenceRef.current += 1;
      globalPolicySequenceRef.current += 1;
    };
  }, [activeClubId]);

  const fetchData = useCallback(async () => {
    if (!activeClubId) return;
    const sequence = ++fetchSequenceRef.current;
    if (snapshotClubRef.current !== activeClubId) setLoading(true);
    setError(null);
    try {
      const { data, error: rpcError } = await observeTrackerContextRead(db.rpc("get_club_pt_wages", { p_club_id: activeClubId }));
      if (rpcError) throw rpcError;
      const response = data as PtWageResponse;
      if (!response || typeof response !== 'object' || Array.isArray(response) || !Array.isArray(response.dealers)
        || response.dealers.some(d => !d || typeof d !== 'object' || Array.isArray(d)
          || typeof d.dealer_id !== 'string' || !d.dealer_id || typeof d.full_name !== 'string'
          || [d.hourly_rate_vnd,d.accrued_minutes,d.balance_vnd].some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0)
          || typeof d.current_shift_open !== 'boolean')) {
        throw new Error(i18n.t("ptWage.verify"));
      }
      if (sequence !== fetchSequenceRef.current) return;
      snapshotClubRef.current = activeClubId;
      setDealers(response.dealers);
      setClubAccrualMode(response.accrual_mode ?? null);
      setStandbyAccrualEnabled(response.standby_accrual_enabled === true);
      fetchedAtRef.current = Date.now();
    } catch (e: unknown) {
      if (sequence !== fetchSequenceRef.current) return;
      snapshotClubRef.current = null;
      setError(rpcErrorMessage(e, i18n.t("ptWage.load")));
      setDealers([]);
      setClubAccrualMode(null);
      setStandbyAccrualEnabled(false);
    } finally {
      if (sequence === fetchSequenceRef.current) setLoading(false);
    }
  }, [activeClubId]);

  const fetchGlobalPolicy = useCallback(async () => {
    const sequence = ++globalPolicySequenceRef.current;
    if (!isAdmin) {
      setGlobalPolicyReady(false);
      setGlobalFutureClubEnabled(false);
      setGlobalPolicyLoading(false);
      return;
    }

    setGlobalPolicyLoading(true);
    try {
      const { data, error: rpcError } = await db.rpc("get_dealer_pt_wage_global_accrual_policy");
      if (rpcError) throw rpcError;
      const response = (data ?? {}) as PtWageGlobalPolicyResponse;
      if (sequence !== globalPolicySequenceRef.current) return;
      if (typeof response.future_club_enabled !== "boolean") throw new Error("Global policy response is incomplete");
      setGlobalFutureClubEnabled(response.future_club_enabled);
      setGlobalPolicyReady(true);
    } catch {
      if (sequence !== globalPolicySequenceRef.current) return;
      // Fail closed: a missing migration or privileged-read failure never
      // exposes a global money-policy action to the browser.
      setGlobalPolicyReady(false);
      setGlobalFutureClubEnabled(false);
    } finally {
      if (sequence === globalPolicySequenceRef.current) setGlobalPolicyLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    const stop = startLiveReportRefresh(fetchData);
    return () => { fetchSequenceRef.current += 1; stop(); };
  }, [fetchData]);
  useEffect(() => { fetchGlobalPolicy(); }, [fetchGlobalPolicy]);
  // Tick the bounded display estimate; server refresh has its own lifecycle.
  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => { clearInterval(tick); };
  }, [fetchData]);

  // The server owns the balance. This only presents a bounded estimate until the next refresh.
  const liveBalance = (d: PtDealer): number => {
    const accrual = getPtWageAccrualPresentation(d);
    return projectPtWageBalanceVnd(
      d.balance_vnd,
      d.hourly_rate_vnd,
      nowMs - fetchedAtRef.current,
      accrual.isLiveAccruing,
    );
  };

  const totalUnpaid = dealers.reduce((s, d) => s + liveBalance(d), 0);
  const workingCount = dealers.filter((d) => d.current_shift_open).length;

  const openPay = (d: PtDealer) => {
    setPayDealer(d);
    setPayMethod("cash");
    setPayRef("");
    setPayOpen(true);
  };

  const openPolicyDialog = () => {
    setPolicyReason("");
    setPolicyAcknowledged(false);
    setPolicyOpen(true);
  };

  const handlePolicySave = useCallback(async () => {
    const targetClubId = activeClubId;
    const nextEnabled = !standbyAccrualEnabled;

    if (!canManagePolicy || !policyOpen || policySubmitRef.current) return;
    if (!policyAcknowledged) {
      toast.error(i18n.t("ptWage.ack"));
      return;
    }

    policySubmitRef.current = true;
    setSavingPolicy(true);
    try {
      const request = buildDealerPtWagePolicyRequest(targetClubId, nextEnabled, policyReason);
      const { error: rpcError } = await db.rpc("set_dealer_pt_wage_accrual_policy", { ...request });
      if (!activeClubIdRef.current) return;
      if (rpcError) throw rpcError;

      setPolicyOpen(false);
      setPolicyReason("");
      setPolicyAcknowledged(false);
      toast.success(nextEnabled ? i18n.t("ptWage.enabled") : i18n.t("ptWage.disabled"));
      if (targetClubId === activeClubIdRef.current) await fetchData();
    } catch (e: unknown) {
      if (!activeClubIdRef.current) return;
      toast.error(rpcErrorMessage(e, i18n.t("ptWage.failed")));
    } finally {
      policySubmitRef.current = false;
      setSavingPolicy(false);
    }
  }, [activeClubId, canManagePolicy, fetchData, policyAcknowledged, policyOpen, policyReason, standbyAccrualEnabled]);

  const handleGlobalPolicySave = useCallback(async (nextEnabled: boolean, reason: string) => {
    try {
      const request = buildDealerPtWageGlobalPolicyRequest(nextEnabled, reason);
      const { error: rpcError } = await db.rpc("set_all_approved_dealer_pt_wage_accrual", { ...request });
      if (!activeClubIdRef.current) return;
      if (rpcError) throw rpcError;

      toast.success(nextEnabled
        ? i18n.t("ptWage.globalOn")
        : i18n.t("ptWage.globalOff"));
      await Promise.all([fetchData(), fetchGlobalPolicy()]);
    } catch (e: unknown) {
      if (!activeClubIdRef.current) return;
      toast.error(rpcErrorMessage(e, i18n.t("ptWage.globalFail")));
      throw e;
    }
  }, [fetchData, fetchGlobalPolicy]);

  const handlePay = useCallback(async () => {
    if (!payDealer || readOnly || finalizeStatements) return;
    setPaying(true);
    try {
      const key =
        (typeof crypto !== "undefined" && "randomUUID" in crypto)
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.floor((nowMs % 1) * 1e9)}-${payDealer.dealer_id}`;
      const { data, error: rpcError } = await db.rpc("pay_part_time_balance", {
        p_dealer_id: payDealer.dealer_id,
        p_payment_method: payMethod,
        p_payment_reference: payRef.trim() || null,
        p_idempotency_key: key,
        p_note: null,
      });
      if (!activeClubIdRef.current) return;
      if (rpcError) throw rpcError;
      const result = (data ?? {}) as { amount_vnd?: number; idempotent?: boolean };
      const amt = Number(result.amount_vnd ?? 0);
      if (!result.idempotent) setPaidSession((p) => p + amt);
      toast.success(i18n.t("ptWage.paid", { amount: formatVND(amt), name: payDealer.full_name }));
      setPayOpen(false);
      await fetchData();
    } catch (e: unknown) {
      if (!activeClubIdRef.current) return;
      toast.error(rpcErrorMessage(e, i18n.t("ptWage.paymentError")));
    } finally {
      setPaying(false);
    }
  }, [payDealer, payMethod, payRef, nowMs, fetchData, readOnly, finalizeStatements]);

  return (
    <div className="h-full flex flex-col gap-3">
      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant="outline" className="h-auto min-h-11 whitespace-normal text-sm" onClick={fetchData} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? "animate-spin" : ""}`} /> {t("ptWage.refresh")}
        </Button>
        <div className="flex-1" />
        {canManagePolicy && activeClubId && (
          <Button
            size="sm"
            variant={standbyAccrualEnabled ? "outline" : "default"}
            className="h-auto min-h-11 whitespace-normal text-sm"
            onClick={openPolicyDialog}
            disabled={loading || savingPolicy}
          >
            {standbyAccrualEnabled
              ? <ShieldOff className="w-3.5 h-3.5 mr-1" />
              : <ShieldCheck className="w-3.5 h-3.5 mr-1" />}
            {standbyAccrualEnabled ? t("ptWage.stop") : t("ptWage.start")}
          </Button>
        )}
        {!readOnly && isAdmin && globalPolicyReady && (
          <DealerPtWageGlobalPolicyControl
            futureClubEnabled={globalFutureClubEnabled}
            loading={loading || globalPolicyLoading || savingPolicy}
            onApply={handleGlobalPolicySave}
          />
        )}
        <div className="text-xs text-foreground/80">
          {clubAccrualMode === "continuous_standby"
            ? t("ptWage.standby")
            : t("ptWage.hourly")}
        </div>
      </div>

      {/* Summary */}
      {!loading && !error && snapshotClubRef.current === activeClubId && <div className={showSessionPaid ? "grid gap-2 sm:grid-cols-3" : "grid gap-2 sm:grid-cols-2"}>
        <div className="bg-card text-card-foreground border border-border rounded-lg px-3 py-2 flex flex-wrap gap-x-3 items-center justify-between sm:block min-w-0 [overflow-wrap:anywhere]">
          <div className="text-xs text-foreground/80 font-medium">{t("ptWage.working")}</div>
          <div className="text-lg tabular-nums font-semibold text-foreground">{workingCount}/{dealers.length}</div>
        </div>
        <div className="bg-card text-card-foreground border border-border rounded-lg px-3 py-2 flex flex-wrap gap-x-3 items-center justify-between sm:block min-w-0 [overflow-wrap:anywhere]">
          <div className="text-xs text-foreground/80 font-medium">{t("ptWage.total")}</div>
          <div className="text-lg tabular-nums font-semibold text-primary font-mono">{formatVND(totalUnpaid)}</div>
        </div>
        {showSessionPaid && <div className="bg-card text-card-foreground border border-border rounded-lg px-3 py-2 flex flex-wrap gap-x-3 items-center justify-between sm:block min-w-0 [overflow-wrap:anywhere]">
          <div className="text-xs text-foreground/80 font-medium">{t("ptWage.session")}</div>
          <div className="text-lg tabular-nums font-semibold text-foreground font-mono">{formatVND(paidSession)}</div>
        </div>}
      </div>}

      {loading && <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-lg" />)}</div>}

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-center text-red-400 text-sm">{error}</div>
      )}

      {!loading && !error && snapshotClubRef.current === activeClubId && dealers.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-foreground/80">
          <Coins className="w-10 h-10 mb-3 opacity-40" />
          <p className="text-sm">{t("ptWage.empty")}</p>
        </div>
      )}

      {/* Cards */}
      {!loading && !error && snapshotClubRef.current === activeClubId && dealers.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {dealers.map((d) => {
            const bal = liveBalance(d);
            const accrual = getPtWageAccrualPresentation(d);
            return (
              <div key={d.dealer_id} className="bg-card text-card-foreground border border-border rounded-xl p-3.5">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-card-foreground min-w-0 [overflow-wrap:anywhere]">{d.full_name}</div>
                  {d.current_shift_open ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-foreground border border-emerald-500/40 rounded-full px-2 py-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 motion-safe:animate-pulse" /> {t("ptWage.on")}
                    </span>
                  ) : (
                    <span className="text-xs text-foreground/80 border border-border rounded-full px-2 py-0.5">{t("ptWage.off")}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-end justify-between gap-3 mt-3 border-t border-border pt-3 [overflow-wrap:anywhere]">
                  <div>
                    <div className="text-xs text-foreground/80 font-medium">{t("ptWage.estimate")}</div>
                    <div className="text-2xl font-semibold tabular-nums text-card-foreground">
                      {formatVND(bal)}
                    </div>
                  </div>
                  <div className="text-right text-xs text-foreground/80">
                    {d.current_shift_open && d.current_shift_start && (
                      <div><Clock className="w-3 h-3 inline -mt-0.5 mr-1" /><span className="font-mono">{fmtHMS(nowMs - new Date(d.current_shift_start).getTime())}</span></div>
                    )}
                    <div className="font-mono">{Math.round(d.hourly_rate_vnd / 1000)}K/h</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                  <div className="text-xs text-foreground/80 min-w-0">
                    <div className="flex items-center gap-1">
                      <Info className="w-3 h-3 shrink-0" />
                      <span>{t(accrual.mode === "continuous_standby" ? "ptWage.pool"
                        : d.current_shift_cap_reached ? "ptWage.cap" : "ptWage.checkIn")}</span>
                    </div>
                    {(d.last_payment || !finalizeStatements) && <div className="mt-1">
                      {d.last_payment
                        ? <>{t("ptWage.latest")} · {new Date(d.last_payment.paid_at).toLocaleDateString(i18n.resolvedLanguage)} · <span className="font-mono">{formatVND(d.last_payment.amount_vnd)}</span></>
                        : t("ptWage.none")}
                    </div>}
                  </div>
                  {!readOnly && !finalizeStatements && (
                    <Button
                      size="sm"
                      className="min-h-11 text-sm bg-emerald-800 hover:bg-emerald-900 text-white"
                      onClick={() => openPay(d)}
                      disabled={bal < 1}
                    >
                      <Wallet className="w-3.5 h-3.5 mr-1" /> {t("ptWage.pay")}
                    </Button>
                  )}
                </div>
                {finalizeStatements && (scoped ? !!rights : !readOnly) && <PtStatementControl
                  clubId={activeClubId} dealerId={d.dealer_id} dealerName={d.full_name} onFinalized={() => { void fetchData(); }}
                  canFinalize={canFinalizeForClub} canPay={scoped ? rights?.pay === true : canFinalizeForClub} showSource={scoped}
                />}
              </div>
            );
          })}
        </div>
      )}

      {/* Pay confirm */}
      <Dialog open={!readOnly && !finalizeStatements && payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <DialogHeader>
            <DialogTitle className="px-5 leading-snug sm:pl-0">{t("ptWage.payTitle")}</DialogTitle>
            <DialogDescription>
              {t("ptWage.payBody", { name: payDealer?.full_name ?? "dealer" })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="bg-card text-card-foreground border border-border rounded-lg p-3 text-center">
              <div className="text-xs text-foreground/80 font-medium">{t("ptWage.balance")}</div>
              <div className="text-2xl font-semibold font-mono text-foreground mt-1">
                {payDealer ? formatVND(liveBalance(payDealer)) : "—"}
              </div>
              <div className="text-xs text-foreground/80 mt-1">{t("ptWage.final")}</div>
            </div>
            <div>
              <Label className="text-xs text-foreground/80">{t("ptWage.method")}</Label>
              <Select value={payMethod} onValueChange={setPayMethod}>
                <SelectTrigger className="min-h-11 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">{t("ptWage.cash")}</SelectItem>
                  <SelectItem value="bank_transfer">{t("ptWage.bank")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs text-foreground/80">{t("ptWage.ref")}</Label>
              <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder={t("ptWage.example")} className="min-h-11 bg-background border-input text-foreground" />
            </div>
          </div>
          <DialogFooter className="gap-2 [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal">
            <Button variant="outline" onClick={() => setPayOpen(false)} disabled={paying}>{t("ptWage.cancel")}</Button>
            <Button className="bg-emerald-800 hover:bg-emerald-900 text-white" onClick={handlePay} disabled={paying}>
              {paying ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Wallet className="w-4 h-4 mr-1" />}
              {t("ptWage.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={canManagePolicy && policyOpen} onOpenChange={setPolicyOpen}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <DialogHeader>
            <DialogTitle className="px-5 leading-snug sm:pl-0">{standbyAccrualEnabled ? t("ptWage.stopTitle") : t("ptWage.startTitle")}</DialogTitle>
            <DialogDescription>
              {standbyAccrualEnabled
                ? t("ptWage.cappedBody", { club: activeClub.name })
                : t("ptWage.poolBody", { club: activeClub.name })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="pt-wage-policy-reason" className="text-xs text-foreground/80">{t("ptWage.reason")}</Label>
              <Textarea
                id="pt-wage-policy-reason"
                value={policyReason}
                onChange={(event) => setPolicyReason(event.target.value)}
                maxLength={PT_WAGE_POLICY_REASON_LIMIT}
                placeholder={t("ptWage.audit")}
                className="mt-1 bg-background border-input text-foreground"
              />
              <div className="mt-1 text-right text-xs text-foreground/80">{policyReason.length}/{PT_WAGE_POLICY_REASON_LIMIT}</div>
            </div>
            <label className="flex items-start gap-2 text-sm text-foreground/80 cursor-pointer">
              <Checkbox
                checked={policyAcknowledged}
                onCheckedChange={(checked) => setPolicyAcknowledged(checked === true)}
                className="mt-0.5"
              />
              <span>
                {standbyAccrualEnabled
                  ? t("ptWage.keep")
                  : t("ptWage.forward")}
              </span>
            </label>
          </div>
          <DialogFooter className="gap-2 [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal">
            <Button variant="outline" onClick={() => setPolicyOpen(false)} disabled={savingPolicy}>{t("ptWage.cancel")}</Button>
            <Button
              className={standbyAccrualEnabled ? "bg-amber-800 hover:bg-amber-900 text-white" : "bg-emerald-800 hover:bg-emerald-900 text-white"}
              onClick={handlePolicySave}
              disabled={savingPolicy || !policyAcknowledged || !policyReason.trim()}
            >
              {savingPolicy && <Loader2 className="w-4 h-4 animate-spin mr-1" />}
              {standbyAccrualEnabled ? t("ptWage.stopConfirm") : t("ptWage.startConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
