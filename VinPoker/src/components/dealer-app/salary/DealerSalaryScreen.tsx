import { useForegroundAccess } from "@/hooks/useForegroundAccess";
import { startLiveReportRefresh } from '@/lib/liveReportRefresh';
import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Eye, EyeOff, Clock, Lock, Info, History, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import type { UseDealerLinkResult } from "@/hooks/dealer/useDealerLink";
import { useAuth } from "@/hooks/useAuth";
import { sessionReadEpoch } from '@/lib/sessionReadEpoch';
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import { formatVND } from "@/lib/format";
import { mockDealerPtWage } from "@/lib/dealerApp/mockDealerData";
import {
  getPtWageAccrualPresentation,
  projectPtWageBalanceVnd,
  ptWageRatePerSecondVnd,
} from "@/lib/dealerPtWagePresentation";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Dealer Mobile App — "Lương của tôi" (my salary), READ-ONLY.
 *
 * Salary-D: branches on the dealer's real employment_type and reads the live RPCs —
 * `get_my_pt_wage` (PT: live balance + history) and `get_my_dealer_payroll` (FT: SAVED
 * immutable payslip). Dealers never pay themselves — there is no pay control by design;
 * the club pays + resets (operator side).
 *
 * The generated client types can lag the controlled database contract, so these RPCs are called
 * via the untyped client (same pattern as useDealerLink / useDealerPayroll's
 * save_payroll_period). The whole screen is reached only when the route gate
 * (FEATURES.dealerSelfSalary, default OFF) is on.
 */

const db = supabase as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> };

function fmtHMS(ms: number): string {
  let s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

interface PtWage {
  employment_type?: string;
  hourly_rate_vnd?: number;
  accrued_minutes?: number;
  balance_vnd?: number;
  current_shift_open?: boolean;
  current_shift_start?: string | null;
  accrual_mode?: string | null;
  standby_accrual_enabled?: boolean;
  current_shift_cap_reached?: boolean;
  live_accrual_active?: boolean;
  recent_payments?: Array<{ id?: string; amount_vnd: number; paid_at: string; payment_method?: string | null }>;
}
interface FtPayslip {
  has_data?: boolean;
  period_year?: number;
  period_month?: number;
  monthly_salary_vnd?: number | null;
  total_hours?: number | null;
  ot_pay_vnd?: number | null;
  bhxh_deduction_vnd?: number;
  bhyt_deduction_vnd?: number;
  bhtn_deduction_vnd?: number;
  pit_deduction_vnd?: number;
  total_adjustments_vnd?: number | null;
  net_pay_vnd?: number | null;
  payment_status?: string | null;
  period_status?: string | null;
}

export function DealerSalaryScreen() {
  const { t } = useTranslation();
  const link = useDealerLink();
  const { user,session, loading } = useAuth();
  const access = useForegroundAccess(link.source === "live");
  if (link.source === "live" && loading) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (link.source === "live" && (!user || !session)) return <p role="alert">{t("dealer.salary.login", "Đăng nhập để xem lương của bạn.")}</p>;
  if (link.source === "live" && !access.visible) return null;
  if (link.source === "live" && !access.online) return (
    <div role="alert" className="rounded-2xl border border-border bg-card p-4 text-sm">
      <h1 className="font-bold">{t("dealer.salary.title", "Lương của tôi")}</h1>
      <p className="mt-2 text-muted-foreground">{t("dealer.salary.offline", "Mất kết nối. Lương sẽ tự cập nhật khi có mạng.")}</p>
    </div>
  );
  if (link.source === "live" && (link.unavailable || link.selectionLost ||
      (link.dealer && link.dealer.userId !== user?.id))) {
    return <div role="alert" className="rounded-2xl border border-border bg-card p-4 text-sm">
      {t("dispatch.linkFailed")}
      <button type="button" className="ms-2 min-h-11 underline" onClick={() => void link.retry()}>
        {t("dispatch.retryLink")}
      </button>
    </div>;
  }
  return <ScopedDealerSalaryScreen key={JSON.stringify([access.epoch,user?.id,sessionReadEpoch(session),link.source,link.dealer?.dealerId,link.dealer?.clubId])} link={link} />;
}

// No salary request before the dealer reveals it. Remount concealed on every scope change.
export function DealerHomePay({link}: {link: UseDealerLinkResult}) {
  const { user, session, loading } = useAuth();
  const access = useForegroundAccess(true);
  const { dealer } = link;
  if (!access.visible || !access.online || loading || !session || !user || !dealer ||
      dealer.userId !== user.id || link.unavailable || link.selectionLost) return null;
  return <HomePayCard key={JSON.stringify([access.epoch, sessionReadEpoch(session), user.id, dealer.clubId, dealer.dealerId])} link={link}/>;
}

function HomePayCard({link}: {link: UseDealerLinkResult}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const Icon = open ? EyeOff : Eye;
  return <section className="mb-3 rounded-2xl border border-border bg-card px-4 py-2 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <div className="min-w-0 py-1">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 shrink-0 text-primary" aria-hidden/>{t("dealer.salary.title")}</h2>
        <p className="text-xs text-muted-foreground">{link.dealer?.clubName}</p>
      </div>
      <button type="button" className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"
        aria-expanded={open} onClick={()=>setOpen(current=>!current)}>
        <Icon className="size-4 shrink-0" aria-hidden/>{t(open ? "dealer.salary.hide" : "dealer.salary.reveal")}
      </button>
    </div>
    {open && <div className="mt-2 border-t border-border pt-3">
      <ScopedDealerSalaryScreen link={link} compact/>
      <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4"
        to="/dealer/salary">{t("dealer.salary.details")}</Link>
    </div>}
  </section>;
}

function salaryEvidence(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || 'error' in value) {
    throw new Error('Chưa xác minh được dữ liệu lương. Vui lòng tải lại.');
  }
  return value as Record<string, unknown>;
}
const amountEvidence = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const dateEvidence = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
function partTimeEvidence(row: Record<string, unknown>): PtWage {
  if (!amountEvidence(row.hourly_rate_vnd) || row.hourly_rate_vnd < 0
    || !amountEvidence(row.balance_vnd) || row.balance_vnd < 0
    || !amountEvidence(row.accrued_minutes) || row.accrued_minutes < 0
    || typeof row.current_shift_open !== 'boolean'
    || (row.current_shift_open && !dateEvidence(row.current_shift_start))
    || !Array.isArray(row.recent_payments) || !row.recent_payments.every(value => {
      if (!value || typeof value !== 'object') return false;
      const payment = value as Record<string, unknown>;
      return amountEvidence(payment.amount_vnd) && payment.amount_vnd >= 0 && dateEvidence(payment.paid_at);
    }) || ['live_accrual_active','standby_accrual_enabled','current_shift_cap_reached'].some(key =>
      row[key] !== undefined && row[key] !== null && typeof row[key] !== 'boolean')) {
    throw new Error('Chưa xác minh được số dư lương Part-time. Vui lòng tải lại.');
  }
  return row as PtWage;
}

function ScopedDealerSalaryScreen({link, compact=false}:{link:UseDealerLinkResult; compact?:boolean}) {
  const { t, i18n } = useTranslation();
  const { dealer, isDealer, loading: linkLoading, source } = link;
  const dealerId = dealer?.dealerId ?? null;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [empType, setEmpType] = useState<string | null>(null);
  const [pt, setPt] = useState<PtWage | null>(null);
  const [ft, setFt] = useState<FtPayslip | null>(null);

  const ptFetchedAt = useRef<number>(Date.now());
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const readGeneration = useRef(0);
  useEffect(() => () => { readGeneration.current += 1; }, []);

  const load = useCallback(async (background = false) => {
    if (!dealerId || !isDealer || linkLoading) return;
    const generation = ++readGeneration.current;
    if (!background) { setLoading(true); setError(null); }
    try {
      if (source === "mock") {
        setEmpType("part_time");
        setPt(mockDealerPtWage());
        ptFetchedAt.current = Date.now();
        setFt(null);
        return;
      }

      const { data: ptw, error: e1 } = await observeTrackerContextRead(db.rpc("get_my_pt_wage", { p_dealer_id: dealerId }));
      if (generation !== readGeneration.current) return;
      if (e1) throw e1;
      const wage = salaryEvidence(ptw);
      if (wage.dealer_id !== dealerId || wage.club_id !== dealer?.clubId) throw new Error('Chưa xác minh được phạm vi lương dealer. Vui lòng tải lại.');
      const et = wage.employment_type;
      if (et !== 'part_time' && et !== 'full_time') throw new Error('Chưa xác minh được loại hợp đồng lương. Vui lòng tải lại.');
      setError(null);
      setEmpType(et);
      if (et === "part_time") {
        setPt(partTimeEvidence(wage));
        ptFetchedAt.current = Date.now();
        setFt(null);
      } else {
        // A background PT refresh can discover a new FT contract before payroll arrives.
        if (background) setLoading(true);
        const { data: ftp, error: e2 } = await observeTrackerContextRead(db.rpc("get_my_dealer_payroll", { p_dealer_id: dealerId }));
        if (generation !== readGeneration.current) return;
        if (e2) throw e2;
        const saved = salaryEvidence(ftp);
        if (saved.dealer_id !== dealerId || typeof saved.has_data !== 'boolean' || (saved.has_data && (
          !amountEvidence(saved.net_pay_vnd)
          ||(saved.monthly_salary_vnd!=null&&!amountEvidence(saved.monthly_salary_vnd))
          ||(saved.total_hours!=null&&(typeof saved.total_hours!=='number'||!Number.isFinite(saved.total_hours)))
        ))) {
          throw new Error('Chưa xác minh được bảng lương đã lưu. Vui lòng tải lại.');
        }
        setFt(saved as FtPayslip);
        setPt(null);
      }
    } catch (e: unknown) {
      if (generation !== readGeneration.current) return;
      setError(e instanceof Error && e.message === "tracker_context_read_timeout" ? "timeout" : "unverified");
    } finally {
      if (generation === readGeneration.current) setLoading(false);
    }
  }, [dealerId, dealer?.clubId, isDealer, linkLoading, source]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const shiftOpen = pt?.current_shift_open;
  useEffect(() => {
    if (source !== "live" || empType !== "part_time" || loading) return;
    // The first read already populated the screen. Keep the last verified
    // balance visible while checking whether another device closed this shift.
    let initial = true;
    return startLiveReportRefresh(async () => {
      if (initial) { initial = false; return; }
      await load(true);
    }, shiftOpen && !error ? 5_000 : 60_000);
  }, [source, empType, shiftOpen, error, loading, load]);
  const Header = !compact && (
    <>
      <h1 className="text-xl font-display font-bold text-foreground mb-1">{t("dealer.salary.title", "Lương của tôi")}</h1>
      <p className="text-[12px] text-muted-foreground mb-3">
        {dealer?.clubName ? `${dealer.clubName} · ` : ""}{dealer?.fullName ?? t("dealer.salary.you", "Bạn")}
      </p>
    </>
  );

  if (compact && (linkLoading || loading)) return <Skeleton className="h-14 w-full" />;
  if (linkLoading) {
    return <div className="[overflow-wrap:anywhere]">{Header}<Skeleton className="h-40 w-full rounded-2xl mb-3" /><Skeleton className="h-56 w-full rounded-2xl" /></div>;
  }
  if (!isDealer || !dealerId) {
    return (
      <div className="[overflow-wrap:anywhere]">{Header}
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-[13px] text-muted-foreground">
          {t("dealer.salary.notLinked", "Tài khoản chưa liên kết với hồ sơ dealer nào.")}
        </div>
      </div>
    );
  }
  if (loading) return <div className="[overflow-wrap:anywhere]">{Header}<Skeleton className="h-40 w-full rounded-2xl mb-3" /><Skeleton className="h-56 w-full rounded-2xl" /></div>;
  if (error) {
    return (
      <div className="[overflow-wrap:anywhere]">{Header}
        <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-center text-[13px] text-destructive">
          {error === "timeout" ? t("dealer.salary.timeout", "Quá thời gian tải lương. Vui lòng thử lại.")
            : t("dealer.salary.failed", "Chưa xác minh được dữ liệu lương. Vui lòng tải lại.")}
          <button type="button" className="ml-2 min-h-11 underline" onClick={() => { void load(); }}>{t("dealer.salary.retry", "Thử lại")}</button>
        </div>
      </div>
    );
  }

  // ── PART-TIME: live balance ────────────────────────────────────────────────
  if (empType === "part_time" && pt) {
    const rate = pt.hourly_rate_vnd ?? 0;
    const open = !!pt.current_shift_open;
    const accrual = getPtWageAccrualPresentation(pt);
    const policy = accrual.mode === "continuous_standby" ? "standby" : pt.current_shift_cap_reached ? "cap" : "checkin";
    const liveDeltaMs = accrual.isLiveAccruing ? Math.max(0, nowMs - ptFetchedAt.current) : 0;
    const liveBalance = projectPtWageBalanceVnd(
      pt.balance_vnd ?? 0,
      rate,
      liveDeltaMs,
      accrual.isLiveAccruing,
    );
    if (compact) return <>
      <p className="text-xs text-muted-foreground">{t("dealer.salary.unpaidBalance")}</p>
      <p className="text-xl font-bold tabular-nums text-primary">{formatVND(liveBalance)}</p>
    </>;
    const ratePerSecond = ptWageRatePerSecondVnd(rate);
    const shiftMs = open && pt.current_shift_start ? nowMs - new Date(pt.current_shift_start).getTime() : 0;
    const accruedH = (((pt.accrued_minutes ?? 0) * 60_000) + liveDeltaMs) / 3_600_000;
    const history = pt.recent_payments ?? [];
    return (
      <div className="[overflow-wrap:anywhere]">{Header}
        {source === "mock" && (
          <div className="mb-3 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-[12px] text-primary">
            <div className="font-bold">{t("dealer.salary.preview", "Bản xem trước khách hàng")}</div>
            <div className="mt-0.5 text-muted-foreground">{t("dealer.salary.sample", "Dữ liệu mẫu · chỉ xem · không phát sinh thanh toán.")}</div>
          </div>
        )}
        <div className="rounded-2xl border border-border bg-card p-4 mb-3">
          <div className="flex flex-wrap items-center justify-between gap-y-1">
            {open ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-primary">
                <span className="w-2 h-2 rounded-full bg-primary motion-safe:animate-pulse" />{t("dealer.salary.onShift", "Đang làm")}
              </span>
            ) : (
              <span className="text-[12px] text-muted-foreground">{t("dealer.salary.offShift", "Nghỉ")}</span>
            )}
            <span className="text-[12px] text-muted-foreground">{t("dealer.salary.rate", "Bán thời gian · {{rate}}/giờ", {rate: formatVND(rate)})}</span>
          </div>
          <div className="text-center my-4">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{t("dealer.salary.unpaidBalance", "Số dư chưa thanh toán · tạm tính")}</div>
            <div
              className="font-mono font-bold text-primary mt-1"
              style={{ fontSize: "clamp(1.25rem, 7vw, 2.125rem)" }}
              data-testid="dealer-live-wage-balance"
            >
              {formatVND(liveBalance)}
            </div>
          </div>
          <div className="flex items-center justify-center flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted-foreground">
            {open && (
              <span><Clock className="w-3.5 h-3.5 inline-block -mt-0.5 mr-1" />{t("dealer.salary.thisShift", "ca này")}{" "}
                <span className="font-mono text-foreground">{fmtHMS(shiftMs)}</span></span>
            )}
            <span>{t("dealer.salary.accrued", "tích luỹ")}{" "}<span className="font-mono text-foreground">{accruedH.toFixed(2)}h</span></span>
          </div>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground mt-3">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>{t("dealer.salary."+policy+"Note", accrual.note)}</span>
          </div>
          <div className="text-center text-[11px] font-medium text-muted-foreground mt-1">
            {t("dealer.salary."+policy, accrual.label)}
          </div>
          {accrual.isLiveAccruing && ratePerSecond > 0 && (
            <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary motion-safe:animate-pulse" aria-hidden="true" />
              {t("dealer.salary.liveRate", "Đang tăng khoảng {{amount}}/giây", {
                amount: formatVND(Math.round(ratePerSecond)),
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-dashed border-border bg-card/60 px-3 py-2.5 mb-3">
          <Lock className="w-4 h-4 text-muted-foreground shrink-0" />
          <span className="text-[12px] text-muted-foreground">{t("dealer.salary.readOnly", "CLB quản lý việc chi trả và cập nhật số dư.")}</span>
        </div>

        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          <div className="flex items-center gap-2 px-4 py-2.5">
            <History className="w-4 h-4 text-muted-foreground" />
            <span className="text-[13px] font-bold text-foreground">{t("dealer.salary.history", "Lịch sử thanh toán")}</span>
          </div>
          {history.length === 0 ? (
            <div className="px-4 py-3 text-[12px] text-muted-foreground">{t("dealer.salary.noHistory", "Chưa có lịch sử thanh toán")}</div>
          ) : (
            <ul className="divide-y divide-border">
              {history.map((h, i) => (
                <li key={i} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-y-1 gap-2">
                    <span className="text-[13px] text-muted-foreground">
                      {new Date(h.paid_at).toLocaleDateString(i18n.language)}{h.payment_method ? ` · ${h.payment_method === "bank" || h.payment_method === "bank_transfer" ? t("dealer.salary.bank", "Chuyển khoản") : h.payment_method === "cash" ? t("dealer.salary.cash", "Tiền mặt") : h.payment_method}` : ""}
                    </span>
                    <span className="font-mono text-[13px] font-bold text-foreground">{formatVND(h.amount_vnd)}</span>
                  </div>
                  {typeof h.id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(h.id) && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {t("dealer.salary.receiptId", "Mã chứng từ")}
                      <span className="block select-all break-all font-mono text-foreground">{h.id}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  // ── FULL-TIME: saved payslip ───────────────────────────────────────────────
  if (!ft || ft.has_data === false) {
    return (
      <div className="[overflow-wrap:anywhere]">{Header}
        <div className="rounded-2xl border border-border bg-card p-6 text-center">
          <Wallet className="w-8 h-8 mx-auto mb-2 text-muted-foreground opacity-50" />
          <div className="text-[13px] text-muted-foreground">{t("dealer.salary.notClosed", "Chưa chốt bảng lương tháng này")}</div>
        </div>
      </div>
    );
  }
  const unpaid = ft.payment_status === "unpaid";
  const paid = ft.payment_status === "paid" || ft.payment_status === "reconciled";
  const closed = ["locked", "payment_prepared", "paid", "reconciled"].includes(ft.period_status ?? "");
  const draft = ["draft", "rejected", "submitted", "approved"].includes(ft.period_status ?? "");
  const adj = ft.total_adjustments_vnd ?? 0;
  return (
    <div className="[overflow-wrap:anywhere]">{Header}
      <div className="rounded-2xl border border-border bg-card p-4 mb-3">
        <div className="flex flex-wrap items-center justify-between gap-y-1">
          <div>
            <div className="flex items-center gap-1.5 text-[13px] font-bold text-foreground">
              <Wallet className="w-4 h-4 text-muted-foreground" />
              {t("dealer.salary.payslip", "Bảng lương")} {ft.period_month && ft.period_year ? t("dealer.salary.month", "Tháng")+" "+ft.period_month+"/"+ft.period_year : null}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">{closed
              ? t("dealer.salary.ftClosed", "Full-time · đã chốt")
              : draft ? t("dealer.salary.ftNotClosed", "Full-time · chưa chốt")
                : t("dealer.salary.ftUnverified", "Full-time · chưa xác minh trạng thái chốt")}</div>
          </div>
          <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${paid ? "text-primary border-primary/40 bg-primary/10" : unpaid ? "text-amber-800 dark:text-amber-300 border-amber-500/40 bg-amber-500/10" : "text-muted-foreground border-border"}`}>
            {paid ? t("dealer.salary.paid", "Đã trả") : unpaid ? t("dealer.salary.unpaid", "Chưa trả") : t("dealer.salary.paymentUnknown", "Chưa xác minh")}
          </span>
        </div>
        <div className="text-center my-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{t("dealer.salary.net", "Thực lãnh")}</div>
          <div className="font-mono font-bold text-primary mt-1" style={{ fontSize: "clamp(1.25rem, 7vw, 2rem)" }}>{formatVND(ft.net_pay_vnd ?? 0)}</div>
        </div>
      </div>

      {!compact && <div className="rounded-2xl border border-border bg-card divide-y divide-border mb-3">
        <Row label={t("dealer.salary.monthlySalary", "Lương tháng")} value={ft.monthly_salary_vnd==null?t("dealer.salary.noValue", "Chưa có dữ liệu"):formatVND(ft.monthly_salary_vnd)} />
        <Row label={t("dealer.salary.hours", "Giờ làm")} value={ft.total_hours==null?t("dealer.salary.noValue", "Chưa có dữ liệu"):`${Number.isInteger(ft.total_hours) ? ft.total_hours.toFixed(1) : ft.total_hours}h`} />
        {(ft.ot_pay_vnd ?? 0) > 0 && <Row label={t("dealer.salary.ot", "Tăng ca (OT)")} value={`+${formatVND(ft.ot_pay_vnd ?? 0)}`} positive />}
        {(ft.bhxh_deduction_vnd ?? 0) > 0 && <Row label={t("dealer.salary.social", "BHXH")} value={`−${formatVND(ft.bhxh_deduction_vnd ?? 0)}`} negative />}
        {(ft.bhyt_deduction_vnd ?? 0) > 0 && <Row label={t("dealer.salary.health", "BHYT")} value={`−${formatVND(ft.bhyt_deduction_vnd ?? 0)}`} negative />}
        {(ft.bhtn_deduction_vnd ?? 0) > 0 && <Row label={t("dealer.salary.job", "BHTN")} value={`−${formatVND(ft.bhtn_deduction_vnd ?? 0)}`} negative />}
        {(ft.pit_deduction_vnd ?? 0) > 0 && <Row label={t("dealer.salary.pit", "Thuế TNCN")} value={`−${formatVND(ft.pit_deduction_vnd ?? 0)}`} negative />}
        {adj !== 0 && <Row label={t("dealer.salary.adjustments", "Điều chỉnh")} value={`${adj > 0 ? "+" : "−"}${formatVND(Math.abs(adj))}`} positive={adj > 0} negative={adj < 0} />}
        <Row label={t("dealer.salary.net", "Thực lãnh")} value={formatVND(ft.net_pay_vnd ?? 0)} strong />
      </div>}

      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Info className="w-3.5 h-3.5" />{t("dealer.salary.ftSavedNote", "Số liệu từ bảng lương đã lưu của CLB.")}
      </div>
    </div>
  );
}

function Row({ label, value, positive, negative, strong }: {
  label: string; value: string; positive?: boolean; negative?: boolean; strong?: boolean;
}) {
  const valueColor = strong ? "text-primary" : positive ? "text-primary" : negative ? "text-destructive" : "text-foreground";
  return (
    <div className="flex flex-wrap items-center justify-between gap-y-1 px-4 py-3">
      <span className={`text-[13px] ${strong ? "font-bold text-foreground" : "text-muted-foreground"}`}>{label}</span>
      <span className={`font-mono text-[13px] font-bold ${valueColor ?? ""}`}>{value}</span>
    </div>
  );
}
