import { useTranslation } from "react-i18next";
import { Duration, useAttendanceOnline } from "../attendance/AttendanceDetails";
import { Banknote, Info, Landmark, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useStaffLink } from "@/hooks/staff/useStaffLink";
import { useStaffSalary } from "@/hooks/staff/useStaffSalary";
import { StaffNotLinkedScreen } from "../StaffNotLinkedScreen";
import type { StaffSalaryPaymentView } from "@/types/staffApp";

function fmtVnd(n: number) {
  return new Intl.NumberFormat("vi-VN").format(n) + "đ";
}

export function StaffSalaryScreen() {
  const { t } = useTranslation();
  const online = useAttendanceOnline();
  const { staff, isStaff, loading } = useStaffLink();
  const { salary, isLoading, isError, isPaused, scopeError, refetch, isFetching } = useStaffSalary(staff);

  if (loading) return <SalarySkeleton />;
  if (!isStaff || !staff) return <StaffNotLinkedScreen />;
  if (isError || scopeError || isPaused || !online || (!isLoading && !salary)) return <Card role="alert" className="p-4 space-y-2">
    <h1 className="font-bold">{t("staffPay.error")}</h1>
    <p className="text-sm text-muted-foreground">{t(scopeError ? "staffPay.scope" : "staffPay.retry")}</p>
    {!scopeError && <button type="button" className="min-h-11 underline" disabled={isFetching} onClick={()=>{void refetch();}}>{t("common.retry")}</button>}
  </Card>;

  const isPartTime = (salary?.employmentType ?? staff.employmentType) === "part_time";
  const payments = salary?.recentPayments ?? [];

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <div>
        <h1 className="text-xl font-display font-bold text-foreground">{t("staffPay.title")}</h1>
        <p className="text-sm text-muted-foreground">{staff.clubName}</p>
      </div>

      {isLoading || !salary ? (
        <Skeleton className="h-44 w-full rounded-2xl" />
      ) : isPartTime ? (
        <Card className="p-4 border-border bg-card space-y-3">
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <span className="text-[12px] text-muted-foreground">{t("staffPay.balance")}</span>
            <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
              {t("staffPay.estimate")}
            </span>
          </div>
          <div className="text-[clamp(1.25rem,6.5vw,1.875rem)] font-display font-black tabular-nums text-primary">{fmtVnd(salary.balanceVnd)}</div>
          <div className="text-[12px] text-muted-foreground">
            <Duration minutes={salary.accruedMinutes} /> · {t("staffPay.rate", { amount: fmtVnd(salary.hourlyRateVnd) })}
          </div>
          {salary.currentShiftOpen && (
            <div className="flex items-center gap-2 text-[12px] text-primary">
              <span className="w-1.5 h-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
              {t("staffPay.open")}
            </div>
          )}
          <div className="flex items-start gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            {t("staffPay.disclaimer")}
          </div>
        </Card>
      ) : (
        <Card className="p-4 border-border bg-card space-y-3">
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <span className="text-[12px] text-muted-foreground">{t("staffPay.monthly")}</span>
            <span className="text-[11px] text-muted-foreground">{t("staffPay.cycle")}</span>
          </div>
          <div className="text-[clamp(1.25rem,6.5vw,1.875rem)] font-display font-black tabular-nums text-primary">{salary.monthlySalaryVnd == null
            ? <span className="text-sm text-muted-foreground">{t("staffPay.unknown")}</span>
            : fmtVnd(salary.monthlySalaryVnd)}</div>
          <div className="flex items-start gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            {t("staffPay.monthlyHint")}
          </div>
        </Card>
      )}

      <div>
        <div className="mb-2 flex flex-wrap gap-2 items-center justify-between">
          <h2 className="text-sm font-bold text-foreground">{t("staffPay.received")}</h2>
          <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/15 px-2.5 py-0.5 text-[11px] font-bold text-primary">
            {t("staffPay.closed")}
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
        ) : payments.length === 0 ? (
          <Card className="p-5 border-border text-center text-[13px] text-muted-foreground">
            {t("staffPay.empty")}
          </Card>
        ) : (
          <div className="space-y-2">
            {payments.map((p) => (
              <PaymentRow key={p.id} payment={p} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PaymentRow({ payment }: { payment: StaffSalaryPaymentView }) {
  const { t, i18n } = useTranslation();
  const method = payment.paymentMethod;
  const Icon = method === "cash" ? Banknote : method === "bank" ? Landmark : Wallet;
  const label = t(method === "cash" ? "staffPay.cash" : method === "bank" ? "staffPay.bank" : "staffPay.other");
  return (
    <Card className="p-3 border-border bg-card">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid place-items-center w-10 h-10 rounded-xl bg-primary/10 text-primary shrink-0">
          <Icon className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-[8rem]">
          <div className="font-bold text-foreground">{fmtVnd(payment.amountVnd)}</div>
          <div className="text-[12px] text-muted-foreground">
            <Duration minutes={payment.minutesPaid} /> · {label}
          </div>
        </div>
        <div className="text-[12px] text-muted-foreground text-right"><time dateTime={payment.paidAt}>{new Date(payment.paidAt).toLocaleDateString(i18n.language, { timeZone: "Asia/Ho_Chi_Minh" })}</time></div>
      </div>
    </Card>
  );
}

function SalarySkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-12 w-40 rounded-lg" />
      <Skeleton className="h-44 w-full rounded-2xl" />
      <Skeleton className="h-6 w-28 rounded" />
      {[0, 1].map((i) => (
        <Skeleton key={i} className="h-16 rounded-xl" />
      ))}
    </div>
  );
}
