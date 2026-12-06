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
  const operations: MetricProps[] = [
    { metricKey: "registrations", label: "Đăng ký", value: formatCount(report.registrations), icon: TicketCheck },
    { metricKey: "attendance", label: "Người tham dự", value: formatCount(report.attendance), icon: UserCheck },
    { metricKey: "entries", label: "Entries", value: formatCount(report.entries), icon: UsersRound },
    { metricKey: "staff", label: "Nhân sự", value: formatCount(report.staffCount), icon: BriefcaseBusiness },
  ];
  const money: MetricProps[] = [
    { metricKey: "rake_retained_vnd", label: "Rake giữ lại", value: formatMoney(report.rakeAmount), icon: Coins, tone: "positive" },
    { metricKey: "fnb_net_revenue_vnd", label: "Doanh thu F&B", value: formatMoney(report.fnbAmount), icon: UtensilsCrossed, tone: report.fnbAmount < 0 ? "warning" : "positive" },
    { metricKey: "pending_liabilities_vnd", label: "Payout đang chờ", value: formatMoney(report.outstandingPayoutAmount), icon: WalletCards, tone: "warning" },
    { metricKey: "payroll_provisional_vnd", label: "Lương tạm tính", value: formatMoney(report.provisionalPayrollAmount), icon: ReceiptText, tone: "warning" },
  ];

  return (
    <div className="grid gap-4 xl:grid-cols-[0.86fr_1.14fr]">
      <MetricSection title="Nhịp vận hành" description="Lượng người và nguồn lực trong ngày" metrics={operations} />
      <MetricSection title="Dòng tiền vận hành" description="Giá trị lấy nguyên từ Digest đã tạo" metrics={money} />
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
};

function Metric({ metricKey, label, value, icon: Icon, tone = "neutral" }: MetricProps) {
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
      <dt className="min-w-0 flex-1 text-sm text-[#91a49b]">{label}</dt>
      <dd className={`shrink-0 text-right font-mono text-base font-semibold tabular-nums sm:text-lg ${toneClass}`}>{value}</dd>
    </div>
  );
}

function formatCount(value: number): string {
  return value.toLocaleString("vi-VN");
}

function formatMoney(value: number): string {
  return `${value.toLocaleString("vi-VN")} ₫`;
}

function slug(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase().replace(/[^a-z0-9]+/gu, "-");
}
