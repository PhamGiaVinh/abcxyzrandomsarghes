import { MetricValue } from "@/components/ui/MetricValue";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { formatVND } from "@/lib/format";
import { createExcelWorkbook } from "@/lib/exportExcel";
import { useClubFinanceSummary } from "@/hooks/useClubFinanceSummary";
import { OwnerBankReceipt } from "@/components/fnb/OwnerBankReceipt";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import {financeBusinessToday, financeReadErrorKey} from '@/lib/financeSummaryRead';
import {startLiveReportRefresh} from '@/lib/liveReportRefresh';
import {wageMonthRange} from '@/lib/wageMinuteRange';
import AccountantWageAllocation from '@/components/accountant/AccountantWageAllocation';
import {
  PAYROLL_STATUS_META, AGING_BUCKETS, margin, formatPct, formatVndShort,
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
  Coins, Users, TrendingUp, Clock, ShieldCheck, Download, RefreshCw,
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
  const { user, session, isAdmin, isClubAdmin, isClubOwner, loading: authLoading, rolesLoading, authError, rolesError } = useAuth();
  if (authLoading || rolesLoading) return <p role="status" className="p-6">Đang xác minh quyền CLB…</p>;
  if (authError || rolesError) return <p role="alert" className="p-6">Chưa xác minh được quyền CLB. Vui lòng tải lại trang.</p>;
  if (!(isClubAdmin || isClubOwner)) {
    if (!user && !session) return <Navigate to="/auth?next=%2Fclub%2Fadmin%2Ffinance" replace />;
    return <Navigate to="/" replace />;
  }

  return <AuthorizedFinanceDashboard isAdmin={isAdmin} isClubOwner={isClubOwner} />;
};

const AuthorizedFinanceDashboard = ({ isAdmin, isClubOwner }: { isAdmin: boolean; isClubOwner: boolean }) => {
  const { t } = useTranslation();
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

  const { loading, error, clubs, summary, reload, readForExport } = useClubFinanceSummary({ from, to, clubFilter });
  const expenseClubId=clubFilter!=='all'?clubFilter:clubs.length===1?clubs[0].id:null;
  const wholeWageMonth = useMemo(() => {
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])-01$/.test(from)) return false;
    return wageMonthRange(from + 'T00:00:00+07:00').to.slice(0, 10) === to;
  }, [from, to]);

  const donut = useMemo(() => {
    if (!summary) return [];
    return (Object.keys(summary.statusTotals) as PayrollStatusKey[])
      .map((k) => ({ key: k, label: PAYROLL_STATUS_META[k].label, value: summary.statusTotals[k], tone: PAYROLL_STATUS_META[k].tone }))
      .filter((d) => d.value > 0);
  }, [summary]);

  const agingData = useMemo(
    () => (summary ? AGING_BUCKETS.map((b) => ({ label: b.label, value: summary.aging[b.key], tone: b.tone })) : []),
    [summary],
  );
  const costClubs = useMemo(
    () => (summary ? summary.perClub.filter((c) => c.cost !== 0 || c.revenue !== 0).slice(0, 8) : []),
    [summary],
  );
  const costBarScale = Math.max(...costClubs.map((club) => Math.abs(club.cost)), 1);

  const { user, session } = useAuth();
  const receiptClub = clubFilter === "all"
    ? (clubs.length === 1 ? clubs[0] : undefined)
    : clubs.find(club => club.id === clubFilter);
  const exporting = useRef(false);
  const exportXlsx = async () => {
    if (!summary || loading || error || exporting.current) return;
    exporting.current = true;
    try {
      const verified = await readForExport();
      if (!verified || document.visibilityState === "hidden") return;
      const { summary, clubs } = verified;
      const clubScope = clubFilter==='all'?'Tất cả CLB được quyền xem':clubs.find(c=>c.id===clubFilter)?.name??'CLB đã chọn';
      const fileScope = clubFilter === 'all' ? 'tat-ca-clb' :
        clubScope.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
          .replace(/[^a-z0-9]+/g, '-').slice(0, 36).replace(/^-+|-+$/g, '') || 'clb';
      const batch = crypto.randomUUID().slice(-12);
      const suffix = `${fileScope}_${batch}`;
      const book = createExcelWorkbook(`tai-chinh-clb_${from}_${to}_${suffix}`);
      book.addSheet(
        summary.perClub.map((c, i) => ({ ...c, _stt: i + 1 })),
        [
          { header: "STT", get: (r) => r._stt },
          { header: "CÂU LẠC BỘ", get: (r) => r.name },
          { header: "DOANH THU (₫)", get: (r) => r.revenue },
          { header: "CHI PHÍ ĐÃ GHI NHẬN (₫)", get: (r) => r.cost },
          { header: "CÒN LẠI SAU CHI PHÍ (₫)", get: (r) => r.net },
        ],
        "TỔNG HỢP THEO CLB",
      );
      book.addSheet(
        summary.perPeriod.map((p, i) => ({ ...p, _stt: i + 1 })),
        [
          { header: "STT", get: (r) => r._stt },
          { header: "CLB", get: (r) => r.clubName },
          { header: "KỲ", get: (r) => r.periodKey },
          { header: "TỔNG LƯƠNG (₫)", get: (r) => r.gross },
          { header: "LƯƠNG NET (₫)", get: (r) => r.net },
          { header: "TRẠNG THÁI", get: (r) => PAYROLL_STATUS_META[r.status].label },
        ],
        "THEO KỲ LƯƠNG DEALER",
      );
      if(summary.dealerLive) book.addSheet(
        [{...summary.dealerLive,clubScope}],
        [
          {header:'PHẠM VI CLB',get:r=>r.clubScope},
          {header:'CẬP NHẬT (UTC+7)',get:r=>new Date(r.asOf).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})},
          {header:'PT CHƯA CHỐT · DEALER ĐANG HOẠT ĐỘNG (₫)',get:r=>r.ptActiveUnfinalizedBalance},
          {header:'PT ĐÃ CHỐT CHƯA TRẢ (₫)',get:r=>r.ptFinalizedUnpaidBalance},
          {header:'TỔNG PT DEALER CHƯA TRẢ (₫)',get:r=>r.ptTotalUnpaid},
        ],
        'PT DEALER HIỆN TẠI',
      );
      if(summary.dealerFtLive) book.addSheet(
        [{...summary.dealerFtLive,clubScope}],
        [
          {header:'PHẠM VI CLB',get:r=>r.clubScope},
          {header:'CẬP NHẬT (UTC+7)',get:r=>new Date(r.asOf).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})},
          {header:'KỲ DỰ TÍNH',get:r=>r.period},
          {header:'DEALER FT GROSS DỰ TÍNH (₫)',get:r=>r.gross},
          {header:'DEALER FT NET DỰ TÍNH (₫)',get:r=>r.net},
          {header:'CƠ SỞ DỰ TÍNH',get:()=> 'Ca đang mở theo giờ chuẩn; chỉ dealer chưa được ghi nhận trong kỳ'},
        ],
        'DEALER FT DỰ TÍNH',
      );
      if (summary.fnbAvailable) book.addSheet(
        [{ clubScope, from, to, revenue: summary.revenue.fnb, cogs: summary.cost.fnbCogs, comp: summary.cost.compCogs }],
        [
          { header: "PHẠM VI CLB", get: r => r.clubScope },
          { header: "TỪ NGÀY (UTC+7)", get: r => r.from },
          { header: "ĐẾN NGÀY (UTC+7)", get: r => r.to },
          { header: "DOANH THU F&B (₫)", get: r => r.revenue },
          { header: "GIÁ VỐN F&B (₫)", get: r => r.cogs },
          { header: "GIÁ VỐN HÀNG TẶNG (₫)", get: r => r.comp },
        ],
        "F&B THEO KỲ",
      );
      book.save();
    } finally {
      exporting.current = false;
    }
  };

  const r = summary?.revenue;
  const seg = (v: number) => (r && r.total > 0 ? (v / r.total) * 100 : 0);

  return (
    <div className="min-w-0 space-y-5 font-sans">
      <div className="vb-masthead vb-work flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">Tài chính &amp; Đối soát</h1>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Theo dõi khoản đã ghi nhận. Lương tạm tính được tách riêng.</p>
        </div>
        <Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">{isAdmin ? "Quản trị" : "Chủ CLB"}</Badge>
      </div>

      <section aria-label="Bộ lọc báo cáo" className="rounded-xl border border-border/70 bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          {(isAdmin || isClubOwner) && (
            <div className="min-w-0 flex-1">
              <Label className="text-xs text-muted-foreground">Câu lạc bộ</Label>
              <Select value={clubFilter} onValueChange={setClubFilter}>
                <SelectTrigger aria-label="Câu lạc bộ" className="mt-1 h-11 w-full min-w-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả các CLB</SelectItem>
                  {clubs.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex shrink-0 gap-2">
            <Button aria-label="Làm mới" size="sm" variant="outline" className="h-11 w-11 px-3 sm:w-auto" onClick={reload} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /><span className="ml-2 hidden sm:inline">Làm mới</span>
            </Button>
            <Button aria-label="Xuất Excel" size="sm" variant="outline" className="h-11 w-11 px-3 sm:w-auto" onClick={exportXlsx} disabled={loading || !summary || !!error}>
              <Download className="h-4 w-4" /><span className="ml-2 hidden sm:inline">Xuất Excel</span>
            </Button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-muted/40 p-1">
          <Button size="sm" variant={relativeRange===7?'secondary':'ghost'} aria-pressed={relativeRange===7} className="h-11 text-xs" onClick={() => { setRelativeRange(7);setFrom(rangeStartISO(7)); setTo(todayISO()); }}>7 ngày</Button>
          <Button size="sm" variant={relativeRange===30?'secondary':'ghost'} aria-pressed={relativeRange===30} className="h-11 text-xs" onClick={() => { setRelativeRange(30);setFrom(rangeStartISO(30)); setTo(todayISO()); }}>30 ngày</Button>
          <Button size="sm" variant={relativeRange==='month'?'secondary':'ghost'} aria-pressed={relativeRange==='month'} className="h-11 text-xs" onClick={() => { setRelativeRange('month');setFrom(monthStartISO()); setTo(todayISO()); }}>Tháng này</Button>
        </div>
        <details className="mt-3 text-xs">
          <summary className="flex cursor-pointer list-none min-h-11 items-center justify-between gap-2 py-1 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="tabular-nums">{from.split('-').reverse().join('/')} – {to.split('-').reverse().join('/')}</span>
            <span className="shrink-0 font-medium text-foreground">Đổi ngày</span>
          </summary>
          <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 border-t sm:grid-cols-2 border-border/60 pt-3">
            <div className="min-w-0"><Label htmlFor="owner-finance-from" className="text-xs text-muted-foreground">Từ ngày</Label><Input id="owner-finance-from" type="date" value={from} onChange={(e) => {setRelativeRange(null);setFrom(e.target.value);}} className="mt-1 h-10 min-w-0 max-w-full text-base sm:text-sm" /></div>
            <div className="min-w-0"><Label htmlFor="owner-finance-to" className="text-xs text-muted-foreground">Đến ngày</Label><Input id="owner-finance-to" type="date" value={to} onChange={(e) => {setRelativeRange(null);setTo(e.target.value);}} className="mt-1 h-10 min-w-0 max-w-full text-base sm:text-sm" /></div>
          </div>
        </details>
      </section>
      {error && (
        <Card className="p-4 border-destructive/40 bg-destructive/10 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-destructive" /> {error === "finance_report_event_start_unavailable" ? t(financeReadErrorKey(new Error(error))) : error}
        </Card>
      )}

      {!summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg sm:col-span-2" />)}
        </div>
      ) : (
        <>
          {/* KPI row */}
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
            <Kpi art="red" icon={<Coins className="w-3.5 h-3.5" />} label="Doanh thu ghi nhận" value={formatVND(summary.revenue.total)} hint="Với giải chưa chốt, rake và phí dịch vụ vẫn là số tạm tính." accent="text-primary" />
            <Kpi art="black-red" icon={<Users className="w-3.5 h-3.5" />} label="Chi phí lương" value={formatVND(summary.cost.payrollNet)} hint="đã lưu" accent="text-destructive" />
            <Kpi art="gold" icon={<TrendingUp className="w-3.5 h-3.5" />} label="Còn lại sau chi phí" value={formatVND(summary.net)} hint={summary.revenue.total > 0
              ? `biên ${formatPct(margin(summary.net, summary.revenue.total))} · theo số đã ghi nhận`
              : "Chưa xác định biên · doanh thu bằng hoặc dưới 0"} accent="text-primary" />
            <Kpi icon={<Clock className="w-3.5 h-3.5" />} label="Lương ghi nhận chưa trả" value={formatVND(summary.unpaidTotal)} hint="các kỳ trong báo cáo" accent="text-warning" />
            <Kpi icon={<ShieldCheck className="w-3.5 h-3.5" />} label="Đã đối soát" value={formatVND(summary.reconciledTotal)} hint="hoàn tất" accent="text-success" />
          </div>

          {/* Net formula note */}
          <Card role="region" aria-label="Chi phí vận hành đã ghi nhận" className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">Chi phí vận hành đã ghi nhận</h2>
              {summary.cost.clubExpenses===undefined?<p className="text-sm text-muted-foreground">Chưa có dữ liệu chi phí vận hành đã xác minh.</p>
                :<p className="text-lg font-semibold tabular-nums">{formatVND(summary.cost.clubExpenses)}</p>}
              <p className="text-xs text-muted-foreground">Theo ngày phát sinh trong kỳ báo cáo. Đề nghị chưa ghi chi chưa cộng vào số này.</p>
            </div>
            {expenseClubId&&!wholeWageMonth&&<Button variant="outline" asChild>
              <Link to={`/club/admin/expenses?${new URLSearchParams({club:expenseClubId,reportFrom:from,reportTo:to})}`}>Xem đúng kỳ báo cáo</Link>
            </Button>}
            {expenseClubId&&<Button variant="outline" asChild><Link to={`/club/admin/expenses?${new URLSearchParams({club:expenseClubId,month:from.slice(0,7)})}`}>
              Sổ chi phí tháng {from.slice(0,7)}
            </Link></Button>}
          </Card>

          {expenseClubId && wholeWageMonth && <AccountantWageAllocation clubId={expenseClubId} from={from} />}

          <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
            <span className="text-foreground/80">Còn lại sau chi phí: tổng doanh thu trừ lương, giá vốn F&amp;B/COMP và chi phí CLB đã ghi nhận trên server.</span>
            <span>·</span>
            <span className="text-warning/90">Số còn lại chưa trừ lương tạm tính và chi phí chưa ghi nhận. Lãi ròng cuối cùng có thể thay đổi.</span>
            <span>·</span>
            {summary.fnbAvailable ? (
              <span>buy-in, vốn staking, tiền mặt cashier KHÔNG tính vào số này</span>
            ) : (
              <span>buy-in, vốn staking và tiền mặt cashier KHÔNG tính vào số này</span>
            )}
          </div>

          <details className="rounded-xl border border-border/70 bg-card p-4">
            <summary className="cursor-pointer text-sm font-medium">Lương tạm tính và số dư hiện tại</summary>
            <p className="mt-1 text-xs text-muted-foreground">Xem riêng các khoản chưa ghi nhận vào chi phí.</p>
            <div className="mt-4 space-y-3">
          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <h2 className="text-sm font-semibold">Lương nhân viên đang tạm tính · hiện tại</h2>
            {summary.staffLive ? <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="text-sm">FT gross tạm tính: <strong>{formatVND(summary.staffLive.ftProvisionalGross)}</strong></div>
                <div className="text-sm">FT net tạm tính: <strong>{formatVND(summary.staffLive.ftProvisionalNet)}</strong></div>
                <div className="text-sm">PT chưa trả: <strong>{formatVND(summary.staffLive.ptUnpaidBalance)}</strong></div>
              </div>
              <p className="text-xs text-muted-foreground">FT kỳ {summary.staffLive.ftPeriod}; PT là số dư chưa trả hiện tại, có thể gồm ca từ kỳ trước. Chưa cộng các khoản này vào chi phí đã ghi nhận trong khoảng báo cáo.</p>
            </> : <p className="text-sm text-muted-foreground">Chưa xác minh được tổng hợp lương nhân viên ngoài dealer từ backend hiện tại.</p>}
          </Card>

          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <h2 className="text-sm font-semibold">Dealer FT dự tính · kỳ hiện tại chưa ghi nhận</h2>
            {summary.dealerFtLive ? <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="text-sm">Dealer FT gross dự tính: <strong>{formatVND(summary.dealerFtLive.gross)}</strong></div>
                <div className="text-sm">Dealer FT net dự tính: <strong>{formatVND(summary.dealerFtLive.net)}</strong></div>
              </div>
              <p className="text-xs text-muted-foreground">Kỳ {summary.dealerFtLive.period}; chỉ gồm dealer chưa được ghi nhận trong kỳ. Ca đang mở dự tính theo giờ chuẩn, chưa cộng vào chi phí đã ghi nhận.</p>
            </> : <p className="text-sm text-muted-foreground">Chưa có dữ liệu dự tính dealer FT đã xác minh.</p>}
          </Card>

          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <h2 className="text-sm font-semibold">Lương dealer PT chưa trả · hiện tại</h2>
            {summary.dealerLive ? <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="text-sm">Chưa chốt (dealer đang hoạt động): <strong>{formatVND(summary.dealerLive.ptActiveUnfinalizedBalance)}</strong></div>
                <div className="text-sm">Đã chốt, chưa trả: <strong>{formatVND(summary.dealerLive.ptFinalizedUnpaidBalance)}</strong></div>
                <div className="text-sm">Tổng PT dealer chưa trả: <strong>{formatVND(summary.dealerLive.ptTotalUnpaid)}</strong></div>
              </div>
              <p className="text-xs text-muted-foreground">Số dư hiện tại, có thể gồm ca từ kỳ trước. Chưa cộng vào chi phí đã ghi nhận; chi phí PT được ghi nhận khi trả.</p>
            </> : <p className="text-sm text-muted-foreground">Chưa có dữ liệu lương dealer PT đã xác minh.</p>}
          </Card>

            </div>
          </details>

          {/* Revenue breakdown — two SEPARATE streams: Giải đấu (rake) vs Staking (phí) */}
          <Card className="p-4 gradient-card border-primary/20 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold"><PieChartIcon className="w-4 h-4 text-primary" /> Cơ cấu doanh thu ghi nhận</div>
              <div className="text-sm font-bold text-primary">{formatVND(summary.revenue.total)}</div>
            </div>
            {/* top-level: tournament rake vs staking fees (kept separate) */}
            {summary.revenue.total>0&&[summary.revenue.rake,summary.revenue.serviceFee,summary.revenue.stakingFees,summary.revenue.payoutFees,summary.revenue.fnb].every(v=>v>=0)&&<div className="flex h-3.5 rounded-full overflow-hidden bg-muted">
              <div style={{ width: `${seg(summary.revenue.rake+summary.revenue.serviceFee)}%`, background: REV_COLORS.rake }} />
              <div style={{ width: `${seg(summary.revenue.stakingFees + summary.revenue.payoutFees)}%`, background: REV_COLORS.staking }} />
              {summary.fnbAvailable&&<div style={{width:`${seg(summary.revenue.fnb)}%`,background:REV_COLORS.fnb}}/>}
            </div>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              <LegendDot color={REV_COLORS.rake} label="Giải đấu (rake + phí dịch vụ)" value={formatVND(summary.revenue.rake+summary.revenue.serviceFee)} />
              <LegendDot color={REV_COLORS.staking} label="Staking (phí)" value={formatVND(summary.revenue.stakingFees + summary.revenue.payoutFees)} />
              {summary.fnbAvailable ? (
                <LegendDot color={REV_COLORS.fnb} label="F&amp;B (doanh thu)" value={formatVND(summary.revenue.fnb)} />
              ) : (
                <span className="flex items-center gap-1 text-muted-foreground/70">
                  <span className="inline-block w-2 h-2 rounded-[2px] border border-dashed border-muted-foreground/60" />
                  Chưa xác minh được dữ liệu F&amp;B từ backend hiện tại
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {/* GIẢI ĐẤU */}
              <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-1.5">
                <div className="text-xs font-semibold text-foreground/90 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" style={{ color: REV_COLORS.rake }} /> Giải đấu
                </div>
                  <Line label="Rake giải đấu" value={formatVND(summary.revenue.rake)} strong />
                  <Line label="Phí dịch vụ giải đấu" value={formatVND(summary.revenue.serviceFee)} />
                <Line label="• Online" value={formatVND(summary.revenue.rakeOnline)} sub />
                <Line label="• Offline" value={formatVND(summary.revenue.rakeOffline)} sub />
                <Line label="• Re-entry" value={formatVND(summary.revenue.rakeReentry)} sub />
                {summary.revenue.rakeUnclassified!==undefined && summary.revenue.rakeUnclassified>0 && <Line label="• Chưa phân loại" value={formatVND(summary.revenue.rakeUnclassified)} sub />}
                <div className="h-px bg-border/50 my-1" />
                <Line label="Thực thu (đối chiếu)" value={formatVND(summary.revenue.rakeActual)} muted />
                <Line
                  label="Chênh lệch"
                  value={`${summary.revenue.rakeVariance >= 0 ? "+" : ""}${formatVND(summary.revenue.rakeVariance)}`}
                  tone={summary.revenue.rakeVariance < 0 ? "hsl(var(--destructive))" : "hsl(var(--success))"}
                />
              </div>
              {/* STAKING */}
              <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-1.5">
                <div className="text-xs font-semibold text-foreground/90 flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5" style={{ color: REV_COLORS.staking }} /> Staking
                </div>
                <Line label="Phí cố định / dịch vụ" value={formatVND(summary.revenue.stakingFixed)} />
                <Line label="Phí % / giao dịch" value={formatVND(summary.revenue.stakingPercent)} />
                <Line label="Phí lưu trữ" value={formatVND(summary.revenue.stakingArchive)} />
                <Line label="Phí chi trả / ITM / cash-out" value={formatVND(summary.revenue.payoutFees)} />
              </div>
              {/* Display verified server F&B movements, including zero and refund-only periods. */}
              {summary.fnbAvailable && (
                <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-foreground/90 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5" style={{ color: REV_COLORS.fnb }} /> F&amp;B (Đồ ăn / thức uống)
                  </div>
                  <Line label="Doanh thu (sau hoàn)" value={formatVND(summary.revenue.fnb)} strong />
                  <Line label="Giá vốn (COGS)" value={formatVND(summary.cost.fnbCogs)} tone="hsl(var(--destructive))" />
                  {summary.cost.compCogs !== 0 && (
                    <Line label="Giá vốn COMP (miễn phí)" value={formatVND(summary.cost.compCogs)} tone="hsl(var(--destructive))" />
                  )}
                  <div className="h-px bg-border/50 my-1" />
                  <Line label="Doanh thu trừ COGS bán hàng" value={formatVND(summary.revenue.fnb - summary.cost.fnbCogs)} strong tone={REV_COLORS.fnb} />
                  {isClubOwner && user && session && receiptClub && (
                    <OwnerBankReceipt clubId={receiptClub.id} actorId={user.id}
                      epoch={sessionReadEpoch(session)} from={from} to={to} report={summary} />
                  )}
                </div>
              )}
            </div>

            <div className="text-[10px] text-muted-foreground/80 pt-0.5">
              Rake và phí dịch vụ theo từng lượt buy đã thanh toán, dùng giá đã ghi nhận. Buy-in là tiền giải, không tính vào doanh thu này. Phí staking tách riêng, không gộp vào rake.
            </div>
          </Card>

          {/* Charts: trend + donut */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 gradient-card border-primary/20">
              <div className="text-sm font-semibold mb-2">Doanh thu vs Chi phí đã ghi nhận</div>
              <div className="h-[220px] overflow-clip">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={summary.trend} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="key" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} />
                    <YAxis tickFormatter={(v) => formatVndShort(Number(v))} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={48} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatVND(Number(v))} />
                    <Area type="monotone" dataKey="revenue" name="Doanh thu" stroke="hsl(var(--success))" fill="hsl(var(--success) / .12)" strokeWidth={2} />
                    <Area type="monotone" dataKey="cost" name="Chi phí đã ghi nhận" stroke="hsl(var(--destructive))" fill="hsl(var(--destructive) / .10)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-4 gradient-card border-primary/20">
              <div className="text-sm font-semibold mb-2">Trạng thái payroll</div>
              {donut.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">Chưa có kỳ lương trong khoảng này.</div>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="h-[200px] flex-1 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={donut} dataKey="value" nameKey="label" innerRadius={48} outerRadius={78} paddingAngle={2} stroke="none">
                          {donut.map((d) => <Cell key={d.key} fill={d.tone} />)}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatVND(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="text-[11px] text-muted-foreground space-y-1">
                    {donut.map((d) => <LegendDot key={d.key} color={d.tone} label={d.label} />)}
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* Charts: aging + cost-by-club (admin) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 gradient-card border-primary/20">
              <div className="text-sm font-semibold mb-2">Tuổi nợ lương chưa trả</div>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={agingData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} />
                    <YAxis tickFormatter={(v) => formatVndShort(Number(v))} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={48} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatVND(Number(v))} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                      {agingData.map((a, i) => <Cell key={i} fill={a.tone} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            {(isAdmin || isClubOwner) && (
              <Card role="region" aria-label="Chi phí đã ghi nhận theo CLB" className="p-4 gradient-card border-primary/20">
                <div className="text-sm font-semibold mb-2 flex items-center gap-2"><Building2 className="w-4 h-4 text-primary" /> Chi phí đã ghi nhận theo CLB</div>
                <p className="text-xs text-muted-foreground mb-2">Độ dài thanh theo trị tuyệt đối; số âm là khoản giảm chi phí.</p>
                <p className="text-xs text-muted-foreground mb-2">Kỳ {from} – {to} · UTC+7</p>
                {costClubs.length > 0 && <p className="text-xs text-muted-foreground mb-2">
                  {costClubs.some((club) => club.cost !== 0)
                    ? `Mốc 100%: ${formatVND(costBarScale)} · ${costClubs.length} CLB đang hiển thị.`
                    : 'Không có chi phí khác 0 để so chiều dài thanh.'}
                </p>}
                <div className="space-y-2.5">
                  {costClubs.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-6 text-center">Chưa có dữ liệu.</div>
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

          {/* Per-club table (admin) */}
          {isAdmin && summary.perClub.length > 0 && (
            <Card className="p-0 gradient-card border-primary/20 overflow-hidden">
              <div className="px-4 py-3 border-b border-border/50 text-sm font-semibold">So sánh theo câu lạc bộ</div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Câu lạc bộ</TableHead>
                      <TableHead className="text-right">Doanh thu</TableHead>
                      <TableHead className="text-right">Chi phí đã ghi nhận</TableHead>
                      <TableHead className="text-right">Còn lại</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.perClub.map((c) => (
                      <TableRow key={c.clubId} className={isAdmin ? "cursor-pointer" : ""} onClick={() => isAdmin && setClubFilter(c.clubId)}>
                        <TableCell className="text-sm font-medium">{c.name}</TableCell>
                        <TableCell className="text-right text-xs text-primary">{formatVND(c.revenue)}</TableCell>
                        <TableCell className="text-right text-xs text-destructive">{formatVND(c.cost)}</TableCell>
                        <TableCell className="text-right text-xs font-bold">{formatVND(c.net)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell className="font-bold">TỔNG</TableCell>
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
            <div className="px-4 py-3 border-b border-border/50 text-sm font-semibold">Theo kỳ lương dealer</div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {isAdmin && <TableHead>CLB</TableHead>}
                    <TableHead>Kỳ</TableHead>
                    <TableHead className="text-right">Tổng lương</TableHead>
                    <TableHead className="text-right">Lương net</TableHead>
                    <TableHead className="text-right">Trạng thái</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.perPeriod.length === 0 ? (
                    <TableRow><TableCell colSpan={isAdmin ? 5 : 4} className="text-center text-muted-foreground py-8">Không có kỳ lương trong khoảng này.</TableCell></TableRow>
                  ) : summary.perPeriod.map((p) => (
                    <TableRow key={p.id}>
                      {isAdmin && <TableCell className="text-xs">{p.clubName}</TableCell>}
                      <TableCell className="text-sm font-medium">{p.periodKey}</TableCell>
                      <TableCell className="text-right text-xs">{formatVND(p.gross)}</TableCell>
                      <TableCell className="text-right text-xs font-bold text-primary">{formatVND(p.net)}</TableCell>
                      <TableCell className="text-right">
                        <Badge variant="secondary" className="text-[9px]" style={{ background: `${PAYROLL_STATUS_META[p.status].tone}22`, color: PAYROLL_STATUS_META[p.status].tone }}>
                          {PAYROLL_STATUS_META[p.status].label}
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

function Kpi({ icon, label, value, hint, accent, art }: {
  icon: React.ReactNode; label: string; value: string; hint?: string; accent?: string; art?: "red" | "gold" | "black-red";
}) {
  return (
    <Card className={`min-w-0 p-3 sm:p-4 ${art ? `vb-report-card vb-report-${art} sm:col-span-2` : "sm:col-span-3 border-border/70 bg-card"}`}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}{label}</div>
      <div className={`break-words text-xl font-semibold tabular-nums tracking-tight mt-2 ${accent ?? "text-foreground"}`}><MetricValue value={value} /></div>
      {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
    </Card>
  );
}

function Line({ label, value, strong, muted, sub, tone }: {
  label: string; value: string; strong?: boolean; muted?: boolean; sub?: boolean; tone?: string;
}) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3 text-xs">
      <span className={muted ? "text-muted-foreground/60" : sub ? "text-muted-foreground pl-1" : "text-muted-foreground"}>{label}</span>
      <span className={`font-mono ${strong ? "font-bold text-primary" : "text-foreground/90"}`} style={tone ? { color: tone } : undefined}>{value}</span>
    </div>
  );
}

function LegendDot({ color, label, value }: { color: string; label: string; value?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="inline-block w-2 h-2 rounded-[2px]" style={{ background: color }} />
      {label}{value ? ` · ${value}` : ""}
    </span>
  );
}

export default ClubFinanceDashboard;
