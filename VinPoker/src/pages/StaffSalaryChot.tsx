import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Coins,
  Lock,
  Send,
  ThumbsDown,
  ThumbsUp,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { FEATURES } from "@/lib/featureFlags";
import { formatVND } from "@/lib/format";
import {financeBusinessToday} from '@/lib/financeSummaryRead';
import { staffSalarySource } from "@/lib/staffSalary/dataSource";
import { useTranslation } from 'react-i18next';
import { useSalaryActions, useSalaryClubs, useStaffSalaryMonth } from "@/hooks/staffSalary/useStaffSalary";
import type { SalaryPeriodStatus, SalaryRow } from "@/lib/staffSalary/types";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

function statusTone(status: SalaryPeriodStatus): string {
  if (status === "approved") return "border-primary/40 bg-primary/10 text-primary";
  if (status === "submitted") return "border-amber-500/40 bg-amber-500/10 text-amber-400";
  if (status === "rejected") return "border-red-500/40 bg-red-500/10 text-red-400";
  return "border-border bg-card text-muted-foreground";
}

function currentYM(): { year: number; month: number } {
  const [year,month]=financeBusinessToday().split('-').map(Number);
  return {year,month};
}

function shiftYM(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export default function StaffSalaryChot({ embedded, scopedClubId }: { embedded?: boolean; scopedClubId?: string } = {}) {
  const { t } = useTranslation('translation', { keyPrefix: 'staffMonth' });
  const { loading: authLoading, user, isAdmin, isClubOwner } = useAuth();
  const [searchParams] = useSearchParams();
  const source = staffSalarySource();
  const preview = source === "mock";
  const mockPreview = preview && searchParams.get("preview") === "mock";
  const previewAllowed = isAdmin || isClubOwner;
  const allowed = FEATURES.staffSalaryChot ? !!user : previewAllowed || mockPreview;

  const [clubId, setClubId] = useState("");
  const [ym, setYM] = useState(currentYM);
  const { year, month } = ym;

  const clubsQuery = useSalaryClubs(source, allowed);
  const clubs = useMemo(() => clubsQuery.isError ? [] : clubsQuery.data ?? [], [clubsQuery.data, clubsQuery.isError]);
  const activeClubId = scopedClubId === undefined
    ? (clubs.find((c) => c.id === clubId)?.id || clubs[0]?.id || null)
    : clubs.find((club) => club.id === scopedClubId)?.id ?? null;
  const activeClub = clubs.find((c) => c.id === activeClubId) ?? null;

  const monthQuery = useStaffSalaryMonth(source, activeClubId, year, month);
  const actions = useSalaryActions(source, activeClubId, year, month);

  useEffect(() => {
    if (!clubId && clubs[0]?.id) setClubId(clubs[0].id);
  }, [clubId, clubs]);

  if (authLoading || clubsQuery.isLoading) return <ChotSkeleton />;
  // Embedded (accountant workspace): the parent already gates access — never redirect.
  if (!allowed && !embedded) return <Navigate to="/club/admin" replace />;
  if (clubsQuery.isPaused || monthQuery.isPaused) {
    return <Card role="status" className="p-6 text-sm text-muted-foreground">
      {t('offline')}
    </Card>;
  }

  const view = monthQuery.data;
  const status: SalaryPeriodStatus = view?.status ?? "prepared";
  const hasRuns = view?.hasRuns ?? false;
  const rows = hasRuns ? view?.lockedRows ?? [] : view?.previewRows ?? [];
  const useGrants = FEATURES.staffMonthDelegation && !preview;
  const canApprove = useGrants ? view?.actions?.approve === true : activeClub?.role === "owner";
  const canMarkPaid = useGrants ? view?.actions?.pay === true : activeClub?.role === "owner";
  const busy =
    !view || clubsQuery.isFetching || monthQuery.isFetching ||
    actions.chot.isPending ||
    actions.submit.isPending ||
    actions.approve.isPending ||
    actions.reject.isPending;

  return (
    <div className={embedded ? "space-y-4" : "container mx-auto max-w-5xl px-4 py-6 space-y-4"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl text-primary">{t('title')}</h1>
            <Badge variant="outline" className={preview ? "text-[10px] border-primary/40 text-primary" : "text-[10px]"}>
              {preview ? "PREVIEW · MOCK" : "LIVE"}
            </Badge>
          </div>
          <p className="text-[12px] text-muted-foreground max-w-2xl">
            {t('summary')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setYM((s) => shiftYM(s.year, s.month, -1))} aria-label={t('previous')}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div className="h-9 min-w-24 rounded-md border border-border bg-card px-3 inline-flex items-center justify-center text-sm font-bold tabular-nums">
            {String(month).padStart(2, "0")}/{year}
          </div>
          <Button variant="outline" size="sm" onClick={() => setYM((s) => shiftYM(s.year, s.month, 1))} aria-label={t('next')}>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </header>

      {preview && (
        <Card className="p-3 border-primary/30 bg-primary/10 text-[12px] text-primary">
          {t('demo')}
        </Card>
      )}

      {clubsQuery.isError ? (
        <Card role="alert" className="p-6 border-border text-sm text-destructive">
          {t('clubsError')} <Button variant="outline" size="sm" onClick={() => void clubsQuery.refetch()}>{t('retry')}</Button>
        </Card>
      ) : !activeClubId ? (
        <Card className="p-6 border-border text-sm text-muted-foreground">
          {t('noClub')}
        </Card>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard icon={Coins} label={t('gross')} value={view ? formatVND(view.totalGrossVnd) : "—"} />
            <MetricCard icon={Wallet} label={t('net')} value={view ? formatVND(view.totalNetVnd) : "—"} />
            <MetricCard icon={Users} label={t('staff')} value={view ? `${rows.length}` : "—"} />
            <MetricCard icon={BadgeCheck} label={t('status')} value={!view ? t('unknown') : hasRuns ? t(status) : t('draft')} />
          </div>

          <Card className="p-4 border-border bg-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  {t('payroll')} {String(month).padStart(2, "0")}/{year}
                </h2>
                <p className="text-[12px] text-muted-foreground">
                  {activeClub?.name ?? t('club')} · {!view ? t('unknown') : hasRuns ? t('final') : t('estimate')}
                </p>
              </div>
              {scopedClubId === undefined && clubs.length > 1 && (
                <div className="w-full sm:w-64">
                  <Select value={activeClubId ?? ""} onValueChange={setClubId}>
                    <SelectTrigger className="bg-background border-border">
                      <SelectValue placeholder={t('club')} />
                    </SelectTrigger>
                    <SelectContent>
                      {clubs.map((club) => (
                        <SelectItem key={club.id} value={club.id}>
                          {club.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {status === "rejected" && view?.rejectedReason && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-400">
                {t('reason')} · {view.rejectedReason}
              </div>
            )}

            {monthQuery.isError ? (
              <div role="alert" className="text-sm text-destructive">
                {t('error')} <Button variant="outline" size="sm" onClick={() => void monthQuery.refetch()}>{t('retry')}</Button>
              </div>
            ) : monthQuery.isLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-14 rounded-xl" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                {t('empty')}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {rows.map((row) => (
                  <SalaryRowItem
                    key={JSON.stringify([user?.id, source, activeClubId, activeClub?.name, year, month,
                      row.runId, row.staffId, row.fullName, row.netVnd])}
                    clubName={activeClub?.name ?? t('club')}
                    period={`${String(month).padStart(2, "0")}/${year}`}
                    row={row}
                    showPaymentStatus={hasRuns && status === "approved"}
                    canMarkPaid={canMarkPaid}
                    onMarkPaid={() => row.runId && actions.markPaid.mutate(row.runId)}
                    markPaidPending={busy || actions.markPaid.isPending}
                  />
                ))}
              </div>
            )}
          </Card>

          <ActionBar
            hasRuns={hasRuns}
            status={status}
            canApprove={canApprove}
            busy={busy}
            hasRows={rows.length > 0}
            onChot={() => actions.chot.mutate()}
            onSubmit={() => actions.submit.mutate(undefined)}
            onApprove={() => actions.approve.mutate()}
            onReject={() => {
              const reason = window.prompt(t('reason')) ?? undefined;
              if (reason !== undefined) actions.reject.mutate(reason || undefined);
            }}
          />
        </div>
      )}
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <Card className="p-3 border-border bg-card">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icon className="w-3.5 h-3.5 text-primary" />
        {label}
      </div>
      <div className="mt-1 text-base font-bold tabular-nums text-foreground">{value}</div>
    </Card>
  );
}

function SalaryRowItem({
  clubName,
  period,
  row,
  showPaymentStatus,
  canMarkPaid,
  onMarkPaid,
  markPaidPending,
}: {
  clubName: string;
  period: string;
  row: SalaryRow;
  showPaymentStatus: boolean;
  canMarkPaid: boolean;
  onMarkPaid: () => void;
  markPaidPending: boolean;
}) {
  const { t } = useTranslation('translation', { keyPrefix: 'staffMonth' });
  const paid = row.status === "paid";
  const meta =
    row.employmentType === "part_time"
      ? "PT"
      : t('days', {days: row.workedDays ?? 0});
  return (
    <div className="py-3 flex flex-wrap items-center gap-3">
      <div className="flex-1 min-w-[8rem]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-foreground break-words">{row.fullName}</span>
          <Badge variant="outline" className="text-[10px]">
            {["cashier", "service", "security"].includes(row.department) ? t(row.department) : row.department}
          </Badge>
          <span className="text-[11px] text-muted-foreground">{meta}</span>
          {row.alreadyLocked && <span className="text-[10px] text-amber-400">{t('locked')}</span>}
        </div>
        {row.employmentType === "part_time" && (
          <p className="text-[11px] text-muted-foreground">{t('daily')}</p>
        )}
        {(row.manualBhxhVnd > 0 || row.manualTaxVnd > 0) && (
          <p className="text-[11px] text-muted-foreground">
            {t('insurance')} {formatVND(row.manualBhxhVnd)} · {t('tax')} {formatVND(row.manualTaxVnd)}
          </p>
        )}
      </div>
      <div className="text-right max-w-full break-words">
        <div className="font-bold tabular-nums text-foreground">{formatVND(row.netVnd)}</div>
        <div className="text-[11px] text-muted-foreground tabular-nums">{t('gross')} {formatVND(row.grossVnd)}</div>
      </div>
      {showPaymentStatus && row.employmentType === "full_time" &&
        (paid ? (
          <span className="text-[11px] font-bold text-primary shrink-0 inline-flex items-center gap-1">
            <BadgeCheck className="w-3.5 h-3.5" /> {t('paid')}
          </span>
        ) : !canMarkPaid || !row.runId || row.status !== "locked" ? (
          <span className="text-[11px] text-muted-foreground shrink-0">
            {row.status === "locked" ? t('unpaid') : t('unknown')}
          </span>
        ) : (
          <AlertDialog key={String(markPaidPending)}>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal py-2" disabled={markPaidPending}>
                {t('mark')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-xl p-5 [overflow-wrap:anywhere]">
              <AlertDialogHeader>
                <AlertDialogTitle>{t('cashTitle')}</AlertDialogTitle>
                <AlertDialogDescription>{t('cashHint')}</AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-1 rounded-lg border bg-muted/40 p-4">
                <p className="text-sm text-muted-foreground">{clubName} · {period}</p>
                <p className="font-semibold"><bdi>{row.fullName}</bdi></p>
                <p className="text-xs text-muted-foreground">ID · <bdi>{row.staffId}</bdi></p>
                <p className="pt-2 text-sm text-muted-foreground">{t('net')}</p>
                <p className="text-2xl font-bold tabular-nums">{formatVND(row.netVnd)}</p>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel className="h-auto min-h-11 whitespace-normal">{t('cashBack')}</AlertDialogCancel>
                <AlertDialogAction className="h-auto min-h-11 whitespace-normal" disabled={markPaidPending} onClick={onMarkPaid}>
                  {t('cashConfirm')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ))}
    </div>
  );
}

function ActionBar({
  hasRuns,
  status,
  canApprove,
  busy,
  hasRows,
  onChot,
  onSubmit,
  onApprove,
  onReject,
}: {
  hasRuns: boolean;
  status: SalaryPeriodStatus;
  canApprove: boolean;
  busy: boolean;
  hasRows: boolean;
  onChot: () => void;
  onSubmit: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const { t } = useTranslation('translation', { keyPrefix: 'staffMonth' });
  if (!hasRuns) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-muted-foreground">{t('lockHint')}</p>
        <Button disabled={busy || !hasRows} onClick={onChot}>
          <Lock className="w-4 h-4 mr-1.5" /> {t('lock')}
        </Button>
      </div>
    );
  }
  if (status === "prepared" || status === "rejected") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-muted-foreground">{t('submitHint')}</p>
        <Button disabled={busy} onClick={onSubmit}>
          <Send className="w-4 h-4 mr-1.5" /> {status === "rejected" ? t('again') : t('submit')}
        </Button>
      </div>
    );
  }
  if (status === "submitted") {
    return canApprove ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onReject}>
          <ThumbsDown className="w-4 h-4 mr-1.5" /> {t('reject')}
        </Button>
        <Button disabled={busy} onClick={onApprove}>
          <ThumbsUp className="w-4 h-4 mr-1.5" /> {t('approve')}
        </Button>
      </div>
    ) : (
      <p className="text-[12px] text-muted-foreground text-right">{t('pending')}</p>
    );
  }
  return (
    <p className="text-xs text-primary inline-flex items-start gap-2 w-full">
      <BadgeCheck className="w-4 h-4" /> {t('note')}
    </p>
  );
}

function ChotSkeleton() {
  return (
    <div className="container mx-auto max-w-5xl px-4 py-6 space-y-3">
      <Skeleton className="h-9 w-56" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}
