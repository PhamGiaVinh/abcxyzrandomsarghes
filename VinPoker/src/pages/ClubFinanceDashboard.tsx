import { useFinanceExport } from "@/ops/finance/useFinanceExport";
import { SavedFinanceViews } from "@/ops/finance/SavedFinanceViews";
import { PeriodComparison } from "@/ops/finance/PeriodComparison";
import { FinanceCards, ReportFreshness } from "@/ops/finance/FinanceCards";
import { MetricValue } from "@/components/ui/MetricValue";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { formatVND } from "@/lib/format";
import { exportToExcel } from "@/lib/exportExcel";
import { useClubFinanceSummary } from "@/hooks/useClubFinanceSummary";
import {financeBusinessToday, financeReadErrorKey} from '@/lib/financeSummaryRead';
import {startLiveReportRefresh} from '@/lib/liveReportRefresh';
import {
  PAYROLL_STATUS_META, AGING_BUCKETS, formatVndShort,
  type PayrollStatusKey,
} from "@/lib/clubFinance";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter,
} from "@/components/ui/table";
import {
  Coins, Users, ChevronDown, Clock, ShieldCheck, Download, RefreshCw,
  Building2, PieChart as PieChartIcon, AlertCircle, Trophy,
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  PieChart, Pie, Cell, BarChart, Bar,
} from "recharts";

const todayISO = () => financeBusinessToday();
const rangeStartISO = (days: number) => financeBusinessToday(new Date(Date.now()-(days-1)*86400000));
const monthStartISO = () => todayISO().slice(0,7)+'-01';

const REV_COLORS = { staking: "#58d6ac", payout: "#7aaeff", rake: "#e6c084", fnb: "#e98974" };

const tooltipStyle = {
  background: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontSize: 12,
  color: "hsl(var(--popover-foreground))",
} as const;

const ClubFinanceDashboard = () => {
  const { t, i18n } = useTranslation();
  const compact = useMemo(() => new Intl.NumberFormat(i18n.language, {notation: "compact", maximumFractionDigits: 1}), [i18n.language]);
  const axisAmount = (value: number) => i18n.language === "vi" ? formatVndShort(value) : compact.format(value);
  const { user, isAdmin, isClubAdmin, isClubOwner, loading: authLoading, rolesLoading, authError, rolesError } = useAuth();
  const [searchParams] = useSearchParams();
  const [from, setFrom] = useState(() => searchParams.get("from") ?? rangeStartISO(30));
  const [to, setTo] = useState(() => searchParams.get("to") ?? todayISO());
  const [clubFilter, setClubFilter] = useState(() => searchParams.get("club") ?? "all");
  const [relativeRange,setRelativeRange]=useState<7|30|'month'|null>(() => searchParams.has('from') || searchParams.has('to') ? null : 30);
  useEffect(()=>{
    if(relativeRange===null)return;
    return startLiveReportRefresh(async()=>{
      setFrom(relativeRange==='month'?monthStartISO():rangeStartISO(relativeRange));
      setTo(todayISO());
    });
  },[relativeRange]);

  const { loading, error, errorKey, clubs, summary, reload, updatedAt } = useClubFinanceSummary({ from, to, clubFilter });

  const canExport = useFinanceExport(loading, updatedAt);
  const invalidDates = error === "FINANCE_SUMMARY_INVALID: calendar range";
  const datePanel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (invalidDates && datePanel.current) datePanel.current.open = true;
  }, [invalidDates]);

  const payrollAmounts = useMemo(() => {
    if (!summary) return [];
    return (Object.keys(summary.statusTotals) as PayrollStatusKey[])
      .map((k) => ({ key: k, label: t("financeDetails." + k), value: summary.statusTotals[k], tone: PAYROLL_STATUS_META[k].tone }))
      .filter((d) => d.value !== 0);
  }, [summary, t]);

  const agingData = useMemo(
    () => (summary ? AGING_BUCKETS.map((b) => ({ label: b.label, value: summary.aging[b.key], tone: b.tone })) : []),
    [summary],
  );
  const costClubs = useMemo(
    () => (summary ? summary.perClub.filter((c) => c.cost !== 0 || c.revenue !== 0).slice(0, 8) : []),
    [summary],
  );
  const costBarScale = Math.max(...costClubs.map((club) => Math.abs(club.cost)), 1);

  // Visible to club_admin, super_admin, OR club owner (clubs.owner_id). After all hooks (rules-of-hooks).
  if (authLoading || rolesLoading) return <p role="status" className="p-6">{t("financeFilters.checking")}</p>;
  if (authError || rolesError) return <p role="alert" className="p-6">{t("financeFilters.denied")}</p>;
  if (!(isClubAdmin || isClubOwner)) {
    return <Navigate to="/" replace />;
  }

  const showClubBreakdown = isAdmin || isClubOwner;
  const exportXlsx = (report: "clubs" | "periods" | "pt" | "ft") => {
    if (!summary || !canExport() || error) return;
    if (report === "clubs") return exportToExcel(
      summary.perClub.map((c, i) => ({ ...c, _stt: i + 1 })),
      [
        { header: "STT", get: (r) => r._stt },
        { header: "CÂU LẠC BỘ", get: (r) => r.name },
        { header: "DOANH THU (₫)", get: (r) => r.revenue },
        { header: "CHI PHÍ ĐÃ GHI NHẬN (₫)", get: (r) => r.cost },
        { header: "CÒN LẠI SAU CHI PHÍ (₫)", get: (r) => r.net },
      ],
      `tai-chinh-clb_${from}_${to}`,
      "TỔNG HỢP THEO CLB",
    );
    if (report === "periods" && summary.perPeriod.length) return exportToExcel(
      summary.perPeriod.map((p, i) => ({ ...p, _stt: i + 1 })),
      [
        { header: "STT", get: (r) => r._stt },
        { header: "CLB", get: (r) => r.clubName },
        { header: "KỲ", get: (r) => r.periodKey },
        { header: "TỔNG LƯƠNG (₫)", get: (r) => r.gross },
        { header: "LƯƠNG NET (₫)", get: (r) => r.net },
        { header: "TRẠNG THÁI", get: (r) => PAYROLL_STATUS_META[r.status].label },
      ],
      `tai-chinh-clb-ky-luong_${from}_${to}`,
      "THEO KỲ LƯƠNG DEALER",
    );
    if(report === "pt" && summary.dealerLive) return exportToExcel(
      [{...summary.dealerLive,clubScope:clubFilter==='all'?'Tất cả CLB được quyền xem':clubs.find(c=>c.id===clubFilter)?.name??'CLB đã chọn'}],
      [
        {header:'PHẠM VI CLB',get:r=>r.clubScope},
        {header:'CẬP NHẬT (UTC+7)',get:r=>new Date(r.asOf).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})},
        {header:'PT CHƯA CHỐT · DEALER ĐANG HOẠT ĐỘNG (₫)',get:r=>r.ptActiveUnfinalizedBalance},
        {header:'PT ĐÃ CHỐT CHƯA TRẢ (₫)',get:r=>r.ptFinalizedUnpaidBalance},
        {header:'TỔNG PT DEALER CHƯA TRẢ (₫)',get:r=>r.ptTotalUnpaid},
      ],
      'tai-chinh-clb-luong-dealer-pt-hien-tai',
      'PT DEALER HIỆN TẠI',
    );
    if(report === "ft" && summary.dealerFtLive) return exportToExcel(
      [{...summary.dealerFtLive,clubScope:clubFilter==='all'?'Tất cả CLB được quyền xem':clubs.find(c=>c.id===clubFilter)?.name??'CLB đã chọn'}],
      [
        {header:'PHẠM VI CLB',get:r=>r.clubScope},
        {header:'CẬP NHẬT (UTC+7)',get:r=>new Date(r.asOf).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})},
        {header:'KỲ DỰ TÍNH',get:r=>r.period},
        {header:'DEALER FT GROSS DỰ TÍNH (₫)',get:r=>r.gross},
        {header:'DEALER FT NET DỰ TÍNH (₫)',get:r=>r.net},
        {header:'CƠ SỞ DỰ TÍNH',get:()=> 'Ca đang mở theo giờ chuẩn; chỉ dealer chưa được ghi nhận trong kỳ'},
      ],
      'tai-chinh-clb-du-tinh-dealer-ft-hien-tai',
      'DEALER FT DỰ TÍNH',
    );
  };

  const exportButton = (kind: "periods" | "pt" | "ft") => (
    <Button type="button" size="sm" variant="outline"
      className="h-auto min-h-11 max-w-full whitespace-normal [overflow-wrap:anywhere]"
      disabled={!canExport() || !summary || !!error} onClick={() => exportXlsx(kind)}>
      <Download aria-hidden className="mr-2 size-4 shrink-0" />
      {t("financeExports." + kind)}
    </Button>
  );

  const r = summary?.revenue;
  const seg = (v: number) => (r && r.total > 0 ? (v / r.total) * 100 : 0);

  return (
    <div className="min-w-0 space-y-5 font-sans">
      <div className="vb-masthead vb-work flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{t("financeWorkspace.title")}</h1>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("financeFilters.intro")}</p>
        </div>
        <Badge variant="outline" className="max-w-[40%] shrink-0 whitespace-normal text-center text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{t(isAdmin ? "financeFilters.admin" : "financeFilters.owner")}</Badge>
      </div>

      <section aria-label={t("financeFilters.filters")} className="rounded-xl border border-border/70 bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          {showClubBreakdown && (
            <div className="min-w-0 flex-1">
              <Label className="text-xs text-muted-foreground">{t("financeFilters.club")}</Label>
              <Select value={clubFilter} onValueChange={setClubFilter}>
                <SelectTrigger aria-label={t("financeFilters.club")} className="mt-1 h-11 w-full min-w-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("financeFilters.all")}</SelectItem>
                  {clubs.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex shrink-0 gap-2">
            <Button aria-label={t("financeFilters.refresh")} size="sm" variant="outline" className="h-11 w-11 px-3 sm:w-auto" onClick={reload} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /><span className="ml-2 hidden sm:inline">{t("financeFilters.refresh")}</span>
            </Button>
            <Button aria-label={t("financeFilters.export")} size="sm" variant="outline" className="h-11 w-11 px-3 sm:w-auto" onClick={() => exportXlsx("clubs")} disabled={!canExport() || !summary || !!error}>
              <Download className="h-4 w-4" /><span className="ml-2 hidden sm:inline">{t("financeFilters.export")}</span>
            </Button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-muted/40 p-1">
          <Button size="sm" variant={relativeRange===7?'secondary':'ghost'} aria-pressed={relativeRange===7} className="h-auto min-h-11 min-w-0 whitespace-normal px-1 text-xs [overflow-wrap:anywhere]" onClick={() => { setRelativeRange(7);setFrom(rangeStartISO(7)); setTo(todayISO()); }}>{t("financeFilters.days",{n:7})}</Button>
          <Button size="sm" variant={relativeRange===30?'secondary':'ghost'} aria-pressed={relativeRange===30} className="h-auto min-h-11 min-w-0 whitespace-normal px-1 text-xs [overflow-wrap:anywhere]" onClick={() => { setRelativeRange(30);setFrom(rangeStartISO(30)); setTo(todayISO()); }}>{t("financeFilters.days",{n:30})}</Button>
          <Button size="sm" variant={relativeRange==='month'?'secondary':'ghost'} aria-pressed={relativeRange==='month'} className="h-auto min-h-11 min-w-0 whitespace-normal px-1 text-xs [overflow-wrap:anywhere]" onClick={() => { setRelativeRange('month');setFrom(monthStartISO()); setTo(todayISO()); }}>{t("financeFilters.month")}</Button>
        </div>
        <details ref={datePanel} className="mt-3 text-xs">
          <summary className="flex cursor-pointer list-none min-h-11 flex-wrap items-center justify-between gap-2 py-1 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="tabular-nums">{from.split('-').reverse().join('/')} – {to.split('-').reverse().join('/')}</span>
            <span className="shrink-0 font-medium text-foreground">{t("financeFilters.edit")}</span>
          </summary>
          <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 border-t sm:grid-cols-2 border-border/60 pt-3">
            <div className="min-w-0"><Label htmlFor="owner-finance-from" className="text-xs text-muted-foreground">{t("financeFilters.from")}</Label><Input id="owner-finance-from" type="date" aria-invalid={invalidDates} aria-describedby={invalidDates ? "finance-report-error" : undefined} value={from} onChange={(e) => {setRelativeRange(null);setFrom(e.target.value);}} className="mt-1 h-11 min-w-0 max-w-full text-base sm:text-sm" /></div>
            <div className="min-w-0"><Label htmlFor="owner-finance-to" className="text-xs text-muted-foreground">{t("financeFilters.to")}</Label><Input id="owner-finance-to" type="date" aria-invalid={invalidDates} aria-describedby={invalidDates ? "finance-report-error" : undefined} value={to} onChange={(e) => {setRelativeRange(null);setTo(e.target.value);}} className="mt-1 h-11 min-w-0 max-w-full text-base sm:text-sm" /></div>
          </div>
        </details>
        {user && showClubBreakdown && summary && !error && <SavedFinanceViews actor={user.id} clubs={clubs}
          current={{club:clubFilter,range:relativeRange,from,to}} apply={v=>{
            setClubFilter(v.club);
            setRelativeRange(v.range);
            setFrom(v.range===null?v.from:v.range==="month"?monthStartISO():rangeStartISO(v.range));
            setTo(v.range===null?v.to:todayISO());
          }}/>}
      </section>
      {error ? (
        <Card role="alert" id="finance-report-error" className="flex flex-wrap items-center gap-3 border-destructive/40 bg-destructive/10 p-4 text-sm">
          <AlertCircle aria-hidden className="size-4 shrink-0 text-destructive" />
          <p className="min-w-0 flex-1">
            {t(invalidDates ? "financeFilters.invalid" : errorKey ?? financeReadErrorKey(new Error(error)))}
          </p>
          {!invalidDates && <Button type="button" variant="outline" className="min-h-11" disabled={loading} onClick={reload}>
            {t("financeFilters.retry")}
          </Button>}
        </Card>
      ) : !summary ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)}
        </div>
      ) : (
        <>
          <ReportFreshness loading={loading} updatedAt={updatedAt} />
          <FinanceCards updatedAt={updatedAt} scope={JSON.stringify([clubFilter, from, to, summary.perClub.map(c => c.clubId).sort()])}
            summary={summary} recordedCost={summary.perClub.length ? summary.perClub.reduce((sum, row) => sum + row.cost, 0) : null} />
          <PeriodComparison clubFilter={clubFilter} from={from} to={to} summary={summary} loading={loading} updatedAt={updatedAt}/>
          <div key={JSON.stringify([clubFilter, from, to])} className="grid gap-3 sm:grid-cols-3">
            <Kpi icon={<Users className="w-3.5 h-3.5" />} label={t("financeDetails.payroll")} value={formatVND(summary.cost.payrollNet)} hint={t("financeDetails.saved")} accent="text-destructive" />
            <Kpi icon={<Clock className="w-3.5 h-3.5" />} label={t("financeDetails.openPay")} value={formatVND(summary.unpaidTotal)} hint={t("financeDetails.within")} accent="text-warning" />
            <Kpi icon={<ShieldCheck className="w-3.5 h-3.5" />} label={t("financeDetails.reconciled")} value={formatVND(summary.reconciledTotal)} hint={t("financeDetails.done")} accent="text-success" />
          </div>

          {/* Net formula note */}
          <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
            <span className="text-foreground/80">{t("financeDetails.formula")}</span>
            <span>·</span>
            <span className="text-warning/90">{t("financeDetails.pending")}</span>
            <span>·</span>
            <span>{t("financeDetails.excluded")}</span>
          </div>

          <details className="group rounded-xl border border-border/70 bg-card px-4 py-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium">
              {t("financeDetails.estimates")}
              <ChevronDown aria-hidden className="size-5 shrink-0 group-open:rotate-180" />
            </summary>
            <p className="mt-1 text-xs text-muted-foreground">{t("financeDetails.separate")}</p>
            <div className="mb-2 mt-4 space-y-3">
          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <h2 className="text-sm font-semibold">{t("financeDetails.staffTitle")}</h2>
            {summary.staffLive ? <>
              <dl className="grid gap-3 sm:grid-cols-3">
                <PayReading label={t("financeDetails.ftGross")} amount={summary.staffLive.ftProvisionalGross} />
                <PayReading label={t("financeDetails.ftNet")} amount={summary.staffLive.ftProvisionalNet} />
                <PayReading label={t("financeDetails.ptDue")} amount={summary.staffLive.ptUnpaidBalance} />
              </dl>
              <p className="text-xs text-muted-foreground">{t("financeDetails.staffNote", {period: summary.staffLive.ftPeriod})}</p>
            </> : <p className="text-sm text-muted-foreground">{t("financeDetails.staffMissing")}</p>}
          </Card>

          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <h2 className="text-sm font-semibold">{t("financeDetails.ftTitle")}</h2>
            {summary.dealerFtLive ? <>
              <dl className="grid gap-3 sm:grid-cols-2">
                <PayReading label={t("financeDetails.dealerGross")} amount={summary.dealerFtLive.gross} />
                <PayReading label={t("financeDetails.dealerNet")} amount={summary.dealerFtLive.net} />
              </dl>
              <p className="text-xs text-muted-foreground">{t("financeDetails.ftNote", {period: summary.dealerFtLive.period})}</p>
              {exportButton("ft")}
            </> : <p className="text-sm text-muted-foreground">{t("financeDetails.ftMissing")}</p>}
          </Card>

          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <h2 className="text-sm font-semibold">{t("financeDetails.ptTitle")}</h2>
            {summary.dealerLive ? <>
              <dl className="grid gap-3 sm:grid-cols-3">
                <PayReading label={t("financeDetails.activeDue")} amount={summary.dealerLive.ptActiveUnfinalizedBalance} />
                <PayReading label={t("financeDetails.finalDue")} amount={summary.dealerLive.ptFinalizedUnpaidBalance} />
                <PayReading label={t("financeDetails.totalDue")} amount={summary.dealerLive.ptTotalUnpaid} />
              </dl>
              <p className="text-xs text-muted-foreground">{t("financeDetails.ptNote")}</p>
              {exportButton("pt")}
            </> : <p className="text-sm text-muted-foreground">{t("financeDetails.ptMissing")}</p>}
          </Card>

            </div>
          </details>

          {/* Revenue breakdown — two SEPARATE streams: Giải đấu (rake) vs Staking (phí) */}
          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold"><PieChartIcon className="w-4 h-4 text-primary" /> {t("financeDetails.revenueMix")}</div>
              <div className="text-sm font-bold text-primary">{formatVND(summary.revenue.total)}</div>
            </div>
            {/* top-level: tournament rake vs staking fees (kept separate) */}
            {summary.revenue.total>0&&[summary.revenue.rake,summary.revenue.serviceFee,summary.revenue.stakingFees,summary.revenue.payoutFees,summary.revenue.fnb].every(v=>v>=0)&&<div className="flex h-3.5 rounded-full overflow-hidden bg-muted">
              <div style={{ width: `${seg(summary.revenue.rake+summary.revenue.serviceFee)}%`, background: REV_COLORS.rake }} />
              <div style={{ width: `${seg(summary.revenue.stakingFees + summary.revenue.payoutFees)}%`, background: REV_COLORS.staking }} />
              {summary.fnbAvailable&&<div style={{width:`${seg(summary.revenue.fnb)}%`,background:REV_COLORS.fnb}}/>}
            </div>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              <LegendDot color={REV_COLORS.rake} label={t("financeDetails.eventFees")} value={formatVND(summary.revenue.rake+summary.revenue.serviceFee)} />
              <LegendDot color={REV_COLORS.staking} label={t("financeDetails.stakeFees")} value={formatVND(summary.revenue.stakingFees + summary.revenue.payoutFees)} />
              {summary.fnbAvailable ? (
                <LegendDot color={REV_COLORS.fnb} label={t("financeDetails.foodIncome")} value={formatVND(summary.revenue.fnb)} />
              ) : (
                <span className="flex items-center gap-1 text-muted-foreground/70">
                  <span className="inline-block w-2 h-2 rounded-[2px] border border-dashed border-muted-foreground/60" />
                    {t("financeDetails.foodMissing")}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {/* GIẢI ĐẤU */}
              <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-1.5">
                <div className="text-xs font-semibold text-foreground/90 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" style={{ color: REV_COLORS.rake }} /> {t("financeDetails.events")}
                </div>
                  <Line label={t("financeDetails.rake")} value={formatVND(summary.revenue.rake)} strong />
                  <Line label={t("financeDetails.service")} value={formatVND(summary.revenue.serviceFee)} />
                <Line label={t("financeDetails.online")} value={formatVND(summary.revenue.rakeOnline)} sub />
                <Line label={t("financeDetails.offline")} value={formatVND(summary.revenue.rakeOffline)} sub />
                <Line label={t("financeDetails.again")} value={formatVND(summary.revenue.rakeReentry)} sub />
                <div className="h-px bg-border/50 my-1" />
                <Line label={t("financeDetails.actual")} value={formatVND(summary.revenue.rakeActual)} muted />
                <Line
                  label={t("financeDetails.variance")}
                  value={`${summary.revenue.rakeVariance >= 0 ? "+" : ""}${formatVND(summary.revenue.rakeVariance)}`}
                  tone={summary.revenue.rakeVariance < 0 ? "hsl(var(--destructive))" : "hsl(var(--success))"}
                />
              </div>
              {/* STAKING */}
              <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-1.5">
                <div className="text-xs font-semibold text-foreground/90 flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5" style={{ color: REV_COLORS.staking }} /> Staking
                </div>
                <Line label={t("financeDetails.fixed")} value={formatVND(summary.revenue.stakingFixed)} />
                <Line label={t("financeDetails.percent")} value={formatVND(summary.revenue.stakingPercent)} />
                <Line label={t("financeDetails.archive")} value={formatVND(summary.revenue.stakingArchive)} />
                <Line label={t("financeDetails.payout")} value={formatVND(summary.revenue.payoutFees)} />
              </div>
              {/* Display verified server F&B movements, including zero and refund-only periods. */}
              {summary.fnbAvailable && (
                <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-foreground/90 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5" style={{ color: REV_COLORS.fnb }} /> {t("financeDetails.food")}
                  </div>
                  <Line label={t("financeDetails.afterRefund")} value={formatVND(summary.revenue.fnb)} strong />
                  <Line label={t("financeDetails.cogs")} value={formatVND(summary.cost.fnbCogs)} tone="hsl(var(--destructive))" />
                  {summary.cost.compCogs !== 0 && (
                    <Line label={t("financeDetails.comp")} value={formatVND(summary.cost.compCogs)} tone="hsl(var(--destructive))" />
                  )}
                  <div className="h-px bg-border/50 my-1" />
                  <Line label={t("financeDetails.foodMargin")} value={formatVND(summary.revenue.fnb - summary.cost.fnbCogs)} strong tone={REV_COLORS.fnb} />
                </div>
              )}
            </div>

            <div className="text-[10px] text-muted-foreground/80 pt-0.5">
                {t("financeDetails.feesNote")}
            </div>
          </Card>

          {/* Charts: trend + donut */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 gradient-card border-primary/20">
              <div className="text-sm font-semibold mb-2">{t("financeDetails.trend")}</div>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={summary.trend} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="key" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} />
                    <YAxis tickFormatter={(v) => axisAmount(Number(v))} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={48} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatVND(Number(v))} />
                    <Area type="monotone" dataKey="revenue" name={t("financeDetails.income")} stroke="hsl(var(--success))" fill="hsl(var(--success) / .12)" strokeWidth={2} />
                    <Area type="monotone" dataKey="cost" name={t("financeDetails.cost")} stroke="hsl(var(--destructive))" fill="hsl(var(--destructive) / .10)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-4 gradient-card border-primary/20">
              <div className="text-sm font-semibold mb-2">{t("financeDetails.payState")}</div>
              {payrollAmounts.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">{t("financeDetails.noPeriods")}</div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  {payrollAmounts.every(d => d.value > 0) && <div className="h-[200px] min-w-0 flex-[1_1_180px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={payrollAmounts} dataKey="value" nameKey="label" innerRadius={48} outerRadius={78} paddingAngle={2} stroke="none">
                          {payrollAmounts.map((d) => <Cell key={d.key} fill={d.tone} />)}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatVND(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>}
                  <ul aria-label={t("financeDetails.payState")} className="min-w-0 flex-[1_1_225px] space-y-2 text-xs">
                    {payrollAmounts.map((d) => (
                      <li key={d.key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <LegendDot color={d.tone} label={d.label} />
                        <span className="ms-auto text-end font-medium tabular-nums [overflow-wrap:anywhere]">{formatVND(d.value)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          </div>

          {/* Charts: aging + cost-by-club (admin) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 gradient-card border-primary/20">
              <div className="text-sm font-semibold mb-2">{t("financeDetails.aging")}</div>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={agingData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} />
                    <YAxis tickFormatter={(v) => axisAmount(Number(v))} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={48} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatVND(Number(v))} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                    <Bar name={t("financeDetails.openPay")} dataKey="value" radius={[4, 4, 0, 0]}>
                      {agingData.map((a, i) => <Cell key={i} fill={a.tone} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            {showClubBreakdown && (
              <Card role="region" aria-label={t("financeDetails.byClub")} className="p-4 gradient-card border-primary/20">
                <div className="text-sm font-semibold mb-2 flex items-center gap-2"><Building2 className="w-4 h-4 text-primary" /> {t("financeDetails.byClub")}</div>
                <p className="text-xs text-muted-foreground mb-2">{t("financeDetails.bars")}</p>
                <p className="text-xs text-muted-foreground mb-2">{t("financeDetails.range", {from, to})}</p>
                {costClubs.length > 0 && <p className="text-xs text-muted-foreground mb-2">
                  {costClubs.some((club) => club.cost !== 0)
                    ? t("financeDetails.scale", {amount: formatVND(costBarScale), n: costClubs.length})
                    : t("financeDetails.zero")}
                </p>}
                <div className="space-y-2.5">
                  {costClubs.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-6 text-center">{t("financeDetails.empty")}</div>
                  ) : costClubs.map((c) => {
                    return (
                      <div key={c.clubId}>
                        <div className="flex justify-between text-[11px] mb-1"><span className="truncate">{c.name}</span><span>{formatVND(c.cost)}</span></div>
                        <div className="h-2 rounded bg-muted overflow-hidden"><div className="h-2 rounded" style={{ width: `${(Math.abs(c.cost) / costBarScale) * 100}%`, background: "hsl(var(--destructive))" }} /></div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </div>

          {/* Per-club table */}
          {showClubBreakdown && summary.perClub.length > 0 && (
            <Card className="p-0 gradient-card border-primary/20 overflow-hidden">
              <div className="px-4 py-3 border-b border-border/50 text-sm font-semibold">{t("financeDetails.compare")}</div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("financeFilters.club")}</TableHead>
                      <TableHead className="text-right">{t("financeDetails.income")}</TableHead>
                      <TableHead className="text-right">{t("financeDetails.cost")}</TableHead>
                      <TableHead className="text-right">{t("financeDetails.remaining")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.perClub.map((c) => (
                      <TableRow key={c.clubId} className="cursor-pointer" onClick={() => setClubFilter(c.clubId)}>
                        <TableCell className="py-0 text-sm font-medium">
                          <button type="button" className="min-h-11 text-left underline underline-offset-4 [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={event => { event.stopPropagation(); setClubFilter(c.clubId); }}>
                            {c.name}
                          </button>
                        </TableCell>
                        <TableCell className="text-right text-xs text-primary">{formatVND(c.revenue)}</TableCell>
                        <TableCell className="text-right text-xs text-destructive">{formatVND(c.cost)}</TableCell>
                        <TableCell className="text-right text-xs font-bold">{formatVND(c.net)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell className="font-bold">{t("financeDetails.total")}</TableCell>
                      <TableCell className="text-right text-primary">{formatVND(summary.revenue.total)}</TableCell>
                      <TableCell className="text-right text-destructive">{formatVND(summary.perClub.reduce((total,club)=>total+club.cost,0))}</TableCell>
                      <TableCell className="text-right font-bold">{formatVND(summary.net)}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </Card>
          )}

          {/* Per-period table */}
          <Card className="p-0 gradient-card border-primary/20 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-4 py-3 text-sm font-semibold">
              {t("financeDetails.periods")}
              {summary.perPeriod.length > 0 && exportButton("periods")}
            </div>
            <div className="overflow-x-auto">
              <Table className="max-sm:block">
                <TableHeader className="max-sm:sr-only">
                  <TableRow>
                    {showClubBreakdown && <TableHead>{t("financeFilters.club")}</TableHead>}
                    <TableHead>{t("financeDetails.period")}</TableHead>
                    <TableHead className="text-right">{t("financeDetails.gross")}</TableHead>
                    <TableHead className="text-right">{t("financeDetails.net")}</TableHead>
                    <TableHead className="text-right">{t("financeDetails.state")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="max-sm:block">
                  {summary.perPeriod.length === 0 ? (
                    <TableRow><TableCell colSpan={showClubBreakdown ? 5 : 4} className="text-center text-muted-foreground py-8">{t("financeDetails.noPeriods")}</TableCell></TableRow>
                  ) : summary.perPeriod.map((p) => (
                    <TableRow key={p.id} className="max-sm:grid max-sm:grid-cols-2 max-sm:gap-2 max-sm:p-4 max-sm:[overflow-wrap:anywhere] max-sm:[&>td]:p-0">
                      {showClubBreakdown && <TableCell className="text-xs max-sm:font-semibold">{p.clubName}</TableCell>}
                      <TableCell className="text-sm font-medium max-sm:col-start-1 max-sm:text-muted-foreground">{p.periodKey}</TableCell>
                      <TableCell className="text-right text-xs max-sm:col-start-1 max-sm:text-left max-sm:text-sm">
                        <span aria-hidden="true" className="block text-xs font-normal text-muted-foreground sm:hidden">{t("financeDetails.gross")}</span>
                        {formatVND(p.gross)}
                      </TableCell>
                      <TableCell className="text-right text-xs font-bold text-primary max-sm:text-sm">
                        <span aria-hidden="true" className="block text-xs font-normal text-muted-foreground sm:hidden">{t("financeDetails.net")}</span>
                        {formatVND(p.net)}
                      </TableCell>
                      <TableCell className="text-right max-sm:col-start-2 max-sm:row-start-1">
                        <Badge variant="secondary" className="text-[9px] max-sm:max-w-full max-sm:text-xs" style={{ background: `${PAYROLL_STATUS_META[p.status].tone}22`, color: PAYROLL_STATUS_META[p.status].tone }}>
                          {t("financeDetails." + p.status)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
};

function Kpi({ icon, label, value, hint, accent, highlight }: {
  icon: React.ReactNode; label: string; value: string; hint?: string; accent?: string; highlight?: boolean;
}) {
  return (
    <Card className={`min-w-0 p-3 sm:p-4 ${highlight ? "col-span-2 md:col-span-1 border-primary/30 bg-primary/5" : "border-border/70 bg-card"}`}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}{label}</div>
      <div className={`break-words text-xl font-semibold tabular-nums tracking-tight mt-2 ${accent ?? "text-foreground"}`}><MetricValue value={value} /></div>
      {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
    </Card>
  );
}

function PayReading({label, amount}: {label: string; amount: number}) {
  return <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm sm:block">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="ms-auto text-end font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-start">{formatVND(amount)}</dd>
  </div>;
}

function Line({ label, value, strong, muted, sub, tone }: {
  label: string; value: string; strong?: boolean; muted?: boolean; sub?: boolean; tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 text-xs [overflow-wrap:anywhere]">
      <span className={muted ? "text-muted-foreground/60" : sub ? "text-muted-foreground pl-1" : "text-muted-foreground"}>{label}</span>
      <span className={`ms-auto text-end font-mono ${strong ? "font-bold text-primary" : "text-foreground/90"}`} style={tone ? { color: tone } : undefined}>{value}</span>
    </div>
  );
}

function LegendDot({ color, label, value }: { color: string; label: string; value?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
      <span className="inline-block w-2 h-2 rounded-[2px]" style={{ background: color }} />
      {label}{value ? ` · ${value}` : ""}
    </span>
  );
}

export default ClubFinanceDashboard;
