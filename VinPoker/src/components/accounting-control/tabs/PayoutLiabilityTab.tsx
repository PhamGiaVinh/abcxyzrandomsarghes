import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { AlertTriangle, PlugZap } from "lucide-react";
import { formatVND } from "@/lib/format";
import { MOCK_PAYOUT } from "../mock/mockData";
import type { PayoutRow } from "../mock/types";
import { DataStateBadge } from "../shared/DataStateBadge";
import { LiabilityCard } from "../shared/LiabilityCard";
import { MoneyCard } from "../shared/MoneyCard";
import { TabShell } from "../shared/TabShell";

/** Số thật (read-only) từ get_club_payout_liability. */
export interface LivePayoutData {
  periodLabel: string;
  owedTotal: number;
  paidTotal: number;
  outstandingTotal: number;
  perTournament: {
    tournamentId: string;
    name: string;
    closeDate: string | null;
    isClosed: boolean;
    hasFinishedPlace: boolean;
    owed: number | null; // null = chưa chốt
    paid: number;
    outstanding: number | null;
    finishersCount: number;
    liabilityScope?: 'ORDINARY'|'INDIVIDUAL'|'GLOBAL';
    isPartial?: boolean;
  }[];
  aging: { d0_1: number; d2_7: number; d8p: number };
}

export interface LivePayoutState {
  active: boolean;
  loading: boolean;
  error: string | null;
  notApplied: boolean;
  data: LivePayoutData | null;
}


const dm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—");

function OwedRow({ row }: { row: PayoutRow }) {
  return (
    <div className="py-2 border-b border-border/60 last:border-b-0 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-[11px] w-12 text-muted-foreground">Hạng {row.rank}</span>
      <span className="text-sm text-foreground/90 flex-1 min-w-[90px]">{row.playerMasked}</span>
      <span className="text-sm font-semibold tabular-nums text-[#d4b46a]">{formatVND(row.amount)}</span>
      {row.agingDays !== undefined && (
        <span
          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${
            row.agingDays >= 2
              ? "border-amber-500/40 text-amber-400 bg-amber-500/10"
              : "border-border text-muted-foreground bg-transparent"
          }`}
        >
          {row.agingDays} ngày
        </span>
      )}
    </div>
  );
}

/** Card "chênh lệch" đổi hình theo dấu: >0 còn nợ · =0 đủ · <0 trả vượt (cảnh báo). */
function OutstandingCard({ outstanding, incomplete, empty }: { outstanding: number; incomplete: boolean; empty: boolean }) {
  const { t } = useTranslation();
  if (outstanding === 0 && (incomplete || empty)) {
    return <Card className="p-3 md:p-4 h-full space-y-1.5">
      <span className="text-sm font-semibold">{t(empty ? "prizeReport.empty" : "prizeReport.incomplete")}</span>
      <p className="text-[11px] text-muted-foreground">{t(empty ? "prizeReport.emptyNote" : "prizeReport.incompleteNote")}</p>
    </Card>;
  }
  if (outstanding > 0) {
    return <LiabilityCard label={t("prizeReport.due")} amount={outstanding} state="provisional" note={t("prizeReport.formula")} />;
  }
  if (outstanding === 0) {
    return (
      <Card className="p-3 md:p-4 h-full flex flex-col gap-1.5 border-primary/25 bg-primary/[0.05]">
        <span className="text-[11px] uppercase tracking-wider text-primary/80">{t("prizeReport.settled")}</span>
        <div className="text-lg md:text-xl font-semibold tabular-nums text-primary">{formatVND(0)}</div>
        <p className="text-[11px] text-muted-foreground">{t("prizeReport.settledNote")}</p>
      </Card>
    );
  }
  return (
    <Card className="p-3 md:p-4 h-full flex flex-col gap-1.5 border-amber-500/40 bg-amber-500/10">
      <span className="text-[11px] uppercase tracking-wider text-amber-400 flex items-center gap-1">
        <AlertTriangle className="w-3 h-3" /> {t("prizeReport.excess")}
      </span>
      <div className="text-lg md:text-xl font-semibold tabular-nums text-amber-400">{formatVND(Math.abs(outstanding))}</div>
      <p className="text-[11px] text-amber-200/80">{t("prizeReport.excessNote")}</p>
    </Card>
  );
}

function LivePayoutBody({ d }: { d: LivePayoutData }) {
  const { t } = useTranslation();
  const hasPartial=d.perTournament.some(t=>t.isPartial===true);
  return (
    <>
      <div className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2.5">
        <PlugZap className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
        <p className="text-[12px] leading-relaxed text-foreground/85">
          <span className="font-semibold text-primary">{t("prizeReport.source")}</span> · {t("prizeReport.scope")} <span className="text-muted-foreground">{d.periodLabel}</span>
        </p>
      </div>

      {hasPartial&&<p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-foreground/85">{t("prizeReport.partial")}</p>}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <LiabilityCard label={t("prizeReport.total")} amount={d.owedTotal} state="provisional" note={t("prizeReport.totalNote")} />
        <MoneyCard
          label={t("prizeReport.paid")}
          amount={d.paidTotal}
          state="provisional"
          kind="neutral"
          sub={t(d.paidTotal === 0 ? "prizeReport.noPayments" : "prizeReport.paidToDate")}
        />
        <OutstandingCard outstanding={d.outstandingTotal} empty={d.perTournament.length === 0} incomplete={hasPartial||d.perTournament.some((tour) => !tour.hasFinishedPlace)} />
      </div>

      <Card className="p-0 gradient-card overflow-hidden">
        <div className="px-3 py-2 border-b border-border/50 text-[12px] font-semibold flex items-center justify-between">
          <span>{t("prizeReport.byEvent")}</span>
          <DataStateBadge state="provisional" />
        </div>
        <div className="divide-y divide-border/50">
          {d.perTournament.length === 0 && (
            <p className="px-3 py-3 text-[12px] text-muted-foreground">{t("prizeReport.noFinal")}</p>
          )}
          {d.perTournament.map((tour) => (
            <div key={tour.tournamentId} className="px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="text-sm text-foreground/90 flex-1 min-w-[120px]">{tour.name}</span>
                <span className="text-[11px] text-muted-foreground">{dm(tour.closeDate)}</span>
                {tour.isPartial===true ? <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-amber-500/40 text-amber-400 bg-amber-500/10">{t("prizeReport.individual")}</span> : !tour.hasFinishedPlace ? (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-amber-500/40 text-amber-400 bg-amber-500/10">
                    {t("prizeReport.pending")}
                  </span>
                ) : !tour.isClosed ? (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-border text-muted-foreground">
                    {t("prizeReport.ongoing")}
                  </span>
                ) : null}
              </div>
              {tour.hasFinishedPlace && (
                <div className="mt-1 grid gap-2 text-[12px] sm:grid-cols-3 tabular-nums text-muted-foreground">
                  <span>{t("prizeReport.owed")} <span className="text-[#d4b46a]">{formatVND(tour.owed ?? 0)}</span></span>
                  <span>{t("prizeReport.paid")} <span className="text-foreground/80">{formatVND(tour.paid)}</span></span>
                  <span>
                    {t("prizeReport.balance")}{" "}
                    <span className={(tour.outstanding ?? 0) > 0 ? "text-[#d4b46a]" : (tour.outstanding ?? 0) < 0 ? "text-amber-400" : "text-primary"}>
                      {formatVND(tour.outstanding ?? 0)}
                    </span>
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-3 md:p-4">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{t("prizeReport.aging")}</p>
        <div className="grid gap-2 text-[12px] tabular-nums sm:grid-cols-3 [&>span]:flex [&>span]:flex-wrap [&>span]:justify-between [&>span]:gap-x-2 sm:[&>span]:flex-col">
          <span>{t("prizeReport.day")} <span className="text-foreground/80">{formatVND(d.aging.d0_1)}</span></span>
          <span className={d.aging.d2_7 > 0 ? "text-amber-400" : ""}>{t("prizeReport.week")} <span>{formatVND(d.aging.d2_7)}</span></span>
          <span className={d.aging.d8p > 0 ? "text-red-400" : ""}>{t("prizeReport.older")} <span>{formatVND(d.aging.d8p)}</span></span>
        </div>
      </Card>
    </>
  );
}

function MockBody({ payout }: { payout: typeof MOCK_PAYOUT }) {
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <LiabilityCard label="Còn phải trả" amount={payout.owedTotal} state="provisional" />
        <MoneyCard label="Đã trả" amount={payout.paidTotal} state="reconciled" kind="neutral" />
      </div>
      <p className="text-[11px] text-muted-foreground">
        Tổng giải thưởng {formatVND(payout.totalPrizes)} = pool người chơi 440.000.000 ₫ + Bù đắp GTD
        60.000.000 ₫ — GTD giữ đúng cam kết.
      </p>
      <Card className="p-3 md:p-4 gradient-card">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Còn nợ người chơi</p>
        {payout.owedRows.map((r) => (
          <OwedRow key={r.rank} row={r} />
        ))}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Giải thưởng chưa nhận vẫn là khoản phải trả — không bao giờ tự biến thành tiền club.
        </p>
      </Card>
      <Card className="p-3 md:p-4">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Đã trả (3 dòng gần nhất)</p>
        {payout.paidRowsSample.map((r) => (
          <div key={r.rank} className="py-1.5 border-b border-border/40 last:border-b-0 flex items-center gap-3 text-muted-foreground">
            <span className="text-[11px] w-12">Hạng {r.rank}</span>
            <span className="text-[12px] flex-1">{r.playerMasked}</span>
            <span className="text-[12px] tabular-nums">{formatVND(r.amount)}</span>
          </div>
        ))}
        <p className="text-[12px] text-muted-foreground/60 pt-1">…</p>
      </Card>
      <Card className="p-3 border-amber-500/30 bg-amber-500/[0.06]">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-dashed border-amber-500/50 text-amber-400">
              Cảnh báo mẫu
            </span>
            <p className="text-[12px] leading-relaxed text-amber-200/90">
              Payout Edge v1 → v1.1: sửa lỗi đã merge (#656 R1), chờ deploy — số liability coi là Tạm
              tính, xác minh thủ công trước khi trả. Trạng thái thật xác minh qua MODULE_STATUS.
            </p>
          </div>
        </div>
      </Card>
    </>
  );
}

export function PayoutLiabilityTab({
  payout = MOCK_PAYOUT,
  live,
}: {
  payout?: typeof MOCK_PAYOUT;
  live?: LivePayoutState;
}) {
  const { t } = useTranslation();
  const isLive = !!live?.active;
  return (
    <TabShell title={t("accountingControl.payout")} question={t("prizeReport.question")} doctrine={[t("prizeReport.owner"), t("prizeReport.unclaimed")]}>
      {isLive && live?.notApplied ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
          <p className="text-[12px] leading-relaxed text-amber-200/90">
            {t("financeRead.payoutNotApplied")}
          </p>
        </div>
      ) : isLive && live?.loading ? (
        <p role="status" className="text-sm text-muted-foreground">{t("prizeReport.loading")}</p>
      ) : isLive && live?.error ? (
        <p role="alert" className="text-sm text-destructive">{t("prizeReport.failure")} {live.error}</p>
      ) : isLive && live?.data ? (
        <LivePayoutBody d={live.data} />
      ) : isLive ? (
        <p role="status" className="text-sm text-muted-foreground">{t("prizeReport.missing")}</p>
      ) : (
        <MockBody payout={payout} />
      )}

      {/* Doctrine (both modes): bảng thưởng dự kiến vs đóng băng */}
      <div className="space-y-1">
        <p className="text-[11px] text-muted-foreground">
          {t("prizeReport.open")}
        </p>
        <p className="text-[11px] text-muted-foreground">
          {t("prizeReport.frozen")}
        </p>
      </div>
    </TabShell>
  );
}
