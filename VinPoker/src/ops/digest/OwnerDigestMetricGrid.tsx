import {
  BriefcaseBusiness,
  Coins,
  ReceiptText,
  TicketCheck,
  UserCheck,
  UsersRound,
  UtensilsCrossed,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import type { OwnerDailyDigestReport } from "@/ops/digest/ownerDailyDigestReadAdapter";

export function OwnerDigestMetricGrid({ report }: { report: OwnerDailyDigestReport }) {
  const availability = (metrics: MetricProps[]): MetricProps[] => metrics.map(metric => {
    const source = report.metricAvailability?.[metric.metricKey];
    return source?.state === "UNAVAILABLE" ? {
      ...metric, tone: "warning", detail: [...new Set(source.reasonCodes.map(reasonText))].join(" "),
    } : metric;
  });
  const operations: MetricProps[] = [
    { metricKey: "registrations", label: "Người đăng ký", value: formatCount(report.registrations), icon: TicketCheck },
    { metricKey: "attendance", label: "Người tham dự", value: formatCount(report.attendance), icon: UserCheck },
    { metricKey: "entries", label: "Entries", value: formatCount(report.entries), icon: UsersRound },
    { metricKey: "staff", label: "Nhân sự", value: formatCount(report.staffCount), icon: BriefcaseBusiness },
  ];
  const money: MetricProps[] = [
    { metricKey: "rake_retained_vnd", label: "Rake giữ lại", value: formatMoney(report.rakeAmount), icon: Coins, tone: "positive" },
    ...(report.serviceFeeAmount !== undefined ? [{ metricKey: "service_fee_vnd", label: "Phí dịch vụ", value: formatMoney(report.serviceFeeAmount), icon: ReceiptText }] : []),
    { metricKey: "fnb_net_revenue_vnd", label: "Doanh thu F&B", value: formatMoney(report.fnbAmount), icon: UtensilsCrossed, tone: report.fnbAmount !== null && report.fnbAmount < 0 ? "warning" : "positive" },
    { metricKey: "pending_liabilities_vnd", label: "Payout đang chờ", value: formatMoney(report.outstandingPayoutAmount), icon: WalletCards, tone: "warning" },
    { metricKey: "payroll_provisional_vnd", label: "Lương tạm tính", value: formatMoney(report.provisionalPayrollAmount), icon: ReceiptText, tone: "warning" },
  ];

  return (
    <div className="grid gap-4 xl:grid-cols-[0.86fr_1.14fr]">
      <MetricSection title="Nhịp vận hành" description="Lượng người và nguồn lực trong ngày" metrics={availability(operations)} />
      <MetricSection title="Dòng tiền vận hành" description="Giá trị lấy nguyên từ Digest đã tạo" metrics={availability(money)} />
    </div>
  );
}

function MetricSection({ title, description, metrics }: {
  title: string;
  description: string;
  metrics: MetricProps[];
}) {
  return (
    <section className="rounded-3xl border border-white/8 bg-[#07100c] p-4 sm:p-5" aria-labelledby={`digest-${slug(title)}`}>
      <div className="border-b border-white/7 pb-3">
        <h2 id={`digest-${slug(title)}`} className="font-semibold text-white">{title}</h2>
        <p className="mt-1 text-xs text-[#7f9388]">{description}</p>
      </div>
      <dl className="mt-2 divide-y divide-white/7">
        {metrics.map((metric) => <Metric key={metric.label} {...metric} />)}
      </dl>
    </section>
  );
}

type MetricProps = {
  metricKey: string;
  label: string;
  value: string;
  icon: LucideIcon;
  tone?: "neutral" | "positive" | "warning";
  detail?: string;
};

function Metric({ metricKey, label, value, icon: Icon, tone = "neutral", detail }: MetricProps) {
  const toneClass = tone === "positive"
    ? "text-emerald-200"
    : tone === "warning"
      ? "text-amber-100"
      : "text-[#f2ece6]";
  return (
    <div id={`owner-digest-metric-${metricKey}`} tabIndex={-1} className="flex min-h-16 scroll-mt-24 items-center gap-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border border-white/8 bg-white/[0.035] text-[#9fb4a9]">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <dt className="min-w-0 flex-1 text-sm text-[#91a49b]">{label}
        {detail && <span className="mt-1 block text-xs leading-5 text-amber-100">{detail}</span>}
      </dt>
      <dd className={`shrink-0 text-right font-mono text-base font-semibold tabular-nums sm:text-lg ${toneClass}`}>{value}</dd>
    </div>
  );
}

function reasonText(code: string): string {
  const reasons: Record<string, string> = {
    UNVERIFIED_REGISTRATION_PRICE: "Thiếu giá đã ghi nhận khi đăng ký.",
    ENTRY_SOURCE_MISMATCH: "Cần đối chiếu lượt vào giải với đăng ký.",
    REGISTRATION_CLUB_MISMATCH: "Cần đối chiếu CLB của đăng ký.",
    MISSING_TOURNAMENT_START: "Thiếu giờ bắt đầu giải.",
    INVALID_ATTENDANCE_INTERVAL: "Cần đối chiếu giờ vào và ra ca.",
    PAYOUT_SOURCE_INCONSISTENT: "Cần đối chiếu giải thưởng và khoản đã trả.",
    PAYROLL_SOURCE_INCONSISTENT: "Cần đối chiếu bảng lương và khoản đã trả.",
    INVALID_METRIC_AMOUNT: "Số liệu nguồn cần được kiểm tra.",
  };
  return reasons[code] ?? "Số liệu nguồn chưa đủ để xác định.";
}

function formatCount(value: number | null): string {
  return value === null ? "Chưa xác định" : value.toLocaleString("vi-VN");
}

function formatMoney(value: number | null): string {
  return value === null ? "Chưa xác định" : `${value.toLocaleString("vi-VN")} ₫`;
}

function slug(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase().replace(/[^a-z0-9]+/gu, "-");
}
