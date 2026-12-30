import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  RefreshCw,
  Repeat2,
  ShieldCheck,
} from "lucide-react";
import { OwnerDigestMetricGrid } from "@/ops/digest/OwnerDigestMetricGrid";
import { isOwnerDigestReportDate, type OwnerDailyDigestReport } from "@/ops/digest/ownerDailyDigestReadAdapter";
import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useState } from "react";
import { OwnerDigestAiPanel } from "./OwnerDigestAiPanel";
import type { OwnerDigestAiSource } from "./ownerDigestAiSource";

export type OwnerDigestViewState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "unavailable"; code: string }
  | { kind: "error"; code: string }
  | { kind: "ready"; report: OwnerDailyDigestReport };

export function OwnerDailyDigestView({
  clubName,
  state,
  refreshing,
  environmentLabel,
  onRefresh,
  onChangeClub,
  reportDate = null,
  onReportDateChange,
  ai,
}: {
  clubName: string;
  state: OwnerDigestViewState;
  refreshing: boolean;
  environmentLabel?: string;
  onRefresh: () => void;
  onChangeClub?: () => void;
  reportDate?: string | null;
  onReportDateChange?: (value: string | null) => void;
  ai?: { authContext: unknown; loadSource: () => Promise<OwnerDigestAiSource> };
}) {
  const { t, i18n } = useTranslation();
  const current = state.kind === "ready" ? state.report : null;
  const [denied, setDenied] = useState<OwnerDailyDigestReport | null>(null);
  const onAccessLost = useCallback(() => setDenied(current), [current]);
  const accessLost = current !== null && current === denied;
  const report = accessLost ? null : current;
  const periodFormat = report?.effectiveTimezone && report.windowStartUtc && report.windowEndUtc
    ? new Intl.DateTimeFormat(i18n?.resolvedLanguage || "vi", {
        timeZone: report.effectiveTimezone, day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      })
    : null;
  const financeDates = periodFormat && report?.windowStartUtc && report.windowEndUtc
    ? [...new Set([
        vietnamCalendarDate(Date.parse(report.windowStartUtc)),
        vietnamCalendarDate(Date.parse(report.windowEndUtc) - 1),
      ])].filter(date => date !== report.reportDate)
    : [];
  useEffect(() => {
    const revalidate = () => { if (document.visibilityState !== "hidden") onRefresh(); };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => { window.removeEventListener("focus", revalidate); document.removeEventListener("visibilitychange", revalidate); };
  }, [onRefresh]);
  return (
    <div className="min-w-0 space-y-4" data-owner-digest-report>
      <header className="vb-masthead vb-work">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">
              <ClipboardList className="h-4 w-4" aria-hidden="true" /> Báo cáo ngày
              {environmentLabel && <span className="rounded-full border border-sky-300/20 bg-sky-300/8 px-2 py-1 text-[10px] tracking-wide text-sky-200">{environmentLabel}</span>}
            </div>
            <h1 className="mt-3 max-w-3xl text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
              Một ngày vận hành, nhìn trong 60 giây
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#c7b4aa]">
              {clubName} · Snapshot đọc-chỉ từ Owner Daily Digest. Web không tự cộng lại số tiền hay số liệu nghiệp vụ.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onChangeClub && (
              <button type="button" onClick={onChangeClub}
                className="flex min-h-11 items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-semibold text-[#fff2dc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084]">
                <Repeat2 className="h-4 w-4" aria-hidden="true" /> Đổi CLB
              </button>
            )}
            <button type="button" onClick={onRefresh} disabled={refreshing}
              data-ops-action="daily-digest.refresh"
              className="flex min-h-11 items-center gap-2 rounded-2xl border border-[#e6c084]/40 bg-emerald-300/8 px-4 text-sm font-semibold text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084] disabled:opacity-50">
              <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden="true" /> Làm mới
            </button>
          </div>
        </div>

        {report && (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/7 pt-4">
            <StatusBadge icon={CalendarDays} label={formatReportDate(report.reportDate)} />
            <StatusBadge icon={report.moneyState === "CLOSED" ? CheckCircle2 : AlertTriangle} label={moneyStateLabel(report.moneyState)} tone={report.moneyState === "CLOSED" ? "positive" : "warning"} />
            <StatusBadge icon={ShieldCheck} label={freshnessLabel(report.freshnessState)} tone={report.freshnessState === "FRESH" ? "positive" : "warning"} />
          </div>
        )}
      </header>

      {onReportDateChange && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#191215] px-4 py-3">
          <label htmlFor="owner-digest-date" className="text-sm font-semibold text-[#fff2dc]">
            {t("ownerDigest.dateLabel", "Ngày báo cáo")}
          </label>
          <input id="owner-digest-date" type="date" value={isOwnerDigestReportDate(reportDate) ? reportDate : ""}
            onChange={event => onReportDateChange(event.target.value || null)}
            aria-invalid={reportDate !== null && !isOwnerDigestReportDate(reportDate)}
            className="min-h-11 min-w-0 rounded-xl border border-[#e6c084]/40 bg-[#24171b] px-3 text-sm text-white [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084]" />
          <button type="button" disabled={reportDate === null} onClick={() => onReportDateChange(null)}
            className="min-h-11 rounded-xl border border-white/10 px-3 text-sm text-[#fff2dc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084] disabled:opacity-50">
            {t("ownerDigest.latest", "Mới nhất")}
          </button>
          {reportDate !== null && !isOwnerDigestReportDate(reportDate) && <p role="alert" className="w-full text-sm text-amber-200">
            {t("ownerDigest.invalidDate", "Ngày báo cáo không hợp lệ.")}
          </p>}
        </div>
      )}

      {state.kind === "loading" && <LoadingState />}
      {accessLost && <MessageState icon={ShieldCheck} title="Quyền xem báo cáo đã thay đổi" body="Tải lại để kiểm tra quyền truy cập." />}
      {state.kind === "empty" && <MessageState icon={CalendarDays} title="Chưa có báo cáo cho ngày này" body="Digest chưa tạo snapshot. Hệ thống không hiển thị số 0 thay cho dữ liệu chưa có." />}
      {state.kind === "unavailable" && <MessageState icon={ShieldCheck} title="Báo cáo chưa được mở" body="Đường đọc server production chưa được kích hoạt. Dữ liệu vận hành vẫn được bảo vệ." code={state.code} />}
      {state.kind === "error" && <MessageState icon={AlertTriangle} title="Không đọc được báo cáo" body="Snapshot trả về không đúng contract hoặc không thuộc CLB đang chọn. Không dùng dữ liệu fallback." code={state.code} danger />}
      {report && (
        <>
          <OwnerDigestMetricGrid report={report} />
          {ai && <OwnerDigestAiPanel report={report} {...ai} onAccessLost={onAccessLost} />}
          {periodFormat && report.windowStartUtc && report.windowEndUtc && (
            <p id="owner-digest-period" className="break-words text-sm text-[#b9c8c0]">
              {t("ownerDigest.reportPeriod", "Kỳ báo cáo")}{" "}
              <time dateTime={report.windowStartUtc}>{periodFormat.format(Date.parse(report.windowStartUtc))}</time>
              {" – "}
              <time dateTime={report.windowEndUtc}>{periodFormat.format(Date.parse(report.windowEndUtc))}</time>
              {" "}({report.effectiveTimezone}).{" "}
              {t("ownerDigest.financeScope", "Tài chính tính theo ngày lịch tại Việt Nam. Doanh thu F&B chỉ được cộng khi CLB bật tùy chọn này.")}
              {financeDates.length > 0 && <>{" "}{t("ownerDigest.financeDays", "Chọn ngày giải bắt đầu. Mỗi trang hiển thị trọn ngày lịch. Không cộng tổng hai ngày để tính một ngày vận hành.")}</>}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {[report.reportDate, ...financeDates].map(date => (
              <a
                key={date}
                aria-describedby={periodFormat ? "owner-digest-period" : undefined}
                href={`/club/admin/finance?${new URLSearchParams({ club: report.clubId, from: date, to: date })}`}
                className="inline-flex min-h-11 items-center rounded-xl border border-[#e6c084]/40 px-4 text-sm text-emerald-200"
              >
                {date === report.reportDate ? "Đối chiếu tài chính ngày này" : t("ownerDigest.financeDate",
                  "Đối chiếu tài chính {{date}}", { date: date.split("-").reverse().join("/") })}
              </a>
            ))}
          </div>
          {(report.warningCodes.length > 0 || report.actionCodes.length > 0) && (
            <section className="rounded-2xl border border-amber-300/20 bg-amber-300/7 p-4" aria-label="Lưu ý trong báo cáo">
              {report.warningCodes.length > 0 && <>
                <h2 className="font-semibold text-amber-100">Cần kiểm tra số liệu</h2>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-[#dacabc]">
                  {report.warningCodes.map((code, index) => <li className="break-words" key={index}>{digestNotice(code)}</li>)}
                </ul>
              </>}
              {report.actionCodes.length > 0 && <>
                <h2 className="mt-4 font-semibold text-amber-100">Việc cần xem</h2>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-[#dacabc]">
                  {report.actionCodes.map((code, index) => <li className="break-words" key={index}>{digestNotice(code)}</li>)}
                </ul>
              </>}
            </section>
          )}
          <section className="grid gap-3 md:grid-cols-2" aria-label="Giải thích trạng thái số tiền">
            <Notice title="Payout đang chờ" body="Đây là khoản phải trả, không phải doanh thu của CLB." />
            <Notice title="Lương tạm tính" body="Chưa phải lương đã chốt hoặc đã trả. Sai lệch phải đi qua quy trình duyệt riêng." />
          </section>
          <footer className="flex flex-col gap-2 rounded-2xl border border-white/7 bg-white/[0.025] px-4 py-3 text-xs text-[#7f9388] sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-center gap-2"><Clock3 className="h-4 w-4" aria-hidden="true" /> Tạo lúc {formatGeneratedAt(report.generatedAt)}</span>
            <span>Mã báo cáo {maskId(report.digestId)} · Chỉ đọc</span>
          </footer>
        </>
      )}
    </div>
  );
}

function LoadingState() {
  return <div className="grid gap-4 xl:grid-cols-2" aria-busy="true" aria-label="Đang tải Báo cáo ngày">
    {[0, 1].map((item) => <div key={item} className="h-72 animate-pulse rounded-3xl border border-white/7 bg-[#191215]" />)}
  </div>;
}

function MessageState({ icon: Icon, title, body, code, danger = false }: {
  icon: typeof CalendarDays;
  title: string;
  body: string;
  code?: string;
  danger?: boolean;
}) {
  return <div role="status" className={`flex min-h-72 flex-col items-center justify-center rounded-3xl border px-5 text-center ${danger ? "border-rose-300/20 bg-rose-300/8" : "border-amber-300/20 bg-amber-300/8"}`}>
    <Icon className={`h-8 w-8 ${danger ? "text-rose-200" : "text-amber-200"}`} aria-hidden="true" />
    <h2 className="mt-4 text-lg font-semibold text-white">{title}</h2>
    <p className="mt-2 max-w-xl text-sm leading-6 text-[#dacabc]">{body}</p>
    {code && <code className="mt-3 text-xs text-amber-100">{code}</code>}
  </div>;
}

function Notice({ title, body }: { title: string; body: string }) {
  return <div className="rounded-2xl border border-amber-300/12 bg-amber-300/7 px-4 py-3 text-sm leading-6">
    <strong className="text-amber-100">{title}:</strong> <span className="text-[#dacabc]">{body}</span>
  </div>;
}

function StatusBadge({ icon: Icon, label, tone = "neutral" }: { icon: typeof CalendarDays; label: string; tone?: "neutral" | "positive" | "warning" }) {
  const color = tone === "positive" ? "border-[#e6c084]/40 bg-emerald-300/8 text-emerald-200" : tone === "warning" ? "border-amber-300/20 bg-amber-300/8 text-amber-100" : "border-white/10 bg-white/5 text-[#fff2dc]";
  return <span className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold ${color}`}><Icon className="h-4 w-4" aria-hidden="true" />{label}</span>;
}

function moneyStateLabel(state: OwnerDailyDigestReport["moneyState"]): string {
  if (state === "CLOSED") return "Đã chốt";
  if (state === "PROVISIONAL") return "Tạm tính";
  return "Không có số tiền";
}

function freshnessLabel(state: OwnerDailyDigestReport["freshnessState"]): string {
  if (state === "FRESH") return "Dữ liệu mới";
  if (state === "PARTIAL") return "Dữ liệu chưa đủ";
  return "Dữ liệu đã cũ";
}

function vietnamCalendarDate(timestamp: number): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(timestamp);
}

function formatReportDate(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "long", timeZone: "Asia/Bangkok" }).format(new Date(`${value}T00:00:00+07:00`));
}

function formatGeneratedAt(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));
}

function maskId(value: string): string {
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}

const DIGEST_NOTICES: Record<string, string> = {
  REGISTRATION_FEE_SPLIT_UNAVAILABLE: "Chưa đủ dữ liệu tách phí đăng ký để xác minh rake.",
  FNB_SOURCE_UNAVAILABLE: "Chưa xác minh được nguồn doanh thu F&B.",
  PAYROLL_AMOUNT_UNAVAILABLE: "Chưa xác minh được số tiền lương.",
  PAYOUT_OUTSTANDING: "Còn khoản payout phải trả.",
  ATTENDANCE_BELOW_REGISTRATION: "Số người tham dự thấp hơn số đăng ký.",
  REVIEW_LEGACY_REGISTRATIONS: "Đối chiếu các đăng ký lịch sử và phần phí tương ứng.",
  REVIEW_FNB_CONFIGURATION: "Kiểm tra cấu hình và nguồn dữ liệu F&B.",
  REVIEW_PAYROLL_DATA: "Đối chiếu dữ liệu lương.",
  REVIEW_PAYOUT_OUTSTANDING: "Kiểm tra các khoản payout còn phải trả.",
  REVIEW_ATTENDANCE_GAP: "Đối chiếu đăng ký với người thực tế tham dự.",
  MONEY_PROVISIONAL: "Số tiền trong báo cáo còn tạm tính.",
  LIABILITY_PENDING: "Còn nghĩa vụ phải trả.",
  REVIEW_DAILY_CLOSE: "Kiểm tra việc chốt ngày.",
  REVIEW_PENDING_LIABILITIES: "Đối chiếu các nghĩa vụ còn phải trả.",
};

function digestNotice(code: string): string {
  return DIGEST_NOTICES[code] ?? `Có lưu ý từ báo cáo cần đối chiếu. Mã ${code}`;
}
