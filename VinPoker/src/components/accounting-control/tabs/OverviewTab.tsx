import { useTranslation } from "react-i18next";
import { Info, PlugZap, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatVND } from "@/lib/format";
import { MOCK_ENTRY_FORECAST, MOCK_OVERVIEW } from "../mock/mockData";
import { LiabilityCard } from "../shared/LiabilityCard";
import { MoneyCard } from "../shared/MoneyCard";
import { TabShell } from "../shared/TabShell";

/** Số thật (read-only) từ get_club_finance_summary cho khối "Tiền của club". */
export interface LiveOverviewData {
  periodLabel: string;
  retainedRevenue: number; // revenue.total — phí/rake club thực giữ
  directCosts: number; // cost.payrollNet — lương đã lưu, gồm khoản PT theo nguồn SQL
  contribution: number; // net — đã trừ lương, COGS và chi phí CLB ghi nhận; chưa gồm overlay GTD
}

export interface LiveOverviewState {
  active: boolean; // flag ON
  loading: boolean;
  error: string | null;
  errorKey?: string;
  data: LiveOverviewData | null;
}

// Only the design preview may render sample amounts.
export function OverviewTab({
  onNavigate,
  data = MOCK_OVERVIEW,
  live,
}: {
  onNavigate: (id: string) => void;
  data?: { [K in keyof typeof MOCK_OVERVIEW]: K extends 'periodLabel' ? string : number };
  live?: LiveOverviewState;
}) {
  const { t } = useTranslation();
  const isLive = !!live?.active;
  const liveData = live?.data ?? null;
  const showLiveNumbers = isLive && !live?.loading && !live?.error && !!liveData;

  return (
    <TabShell
      title="Tổng quan tháng"
      question="Tháng này club thực giữ lại bao nhiêu — và đang giữ hộ/nợ ai bao nhiêu?"
      doctrine={[
        "Tiền pool giải và ký quỹ là tiền pass-through/khoản phải trả — không bao giờ được tính là doanh thu của club.",
        "Kỳ chưa chốt sổ thì mọi con số đều là Tạm tính; chỉ thành Đã chốt sau sự kiện đóng sổ, sửa bằng bút toán điều chỉnh.",
      ]}
    >
      <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2.5">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-amber-400/80" />
        <p className="text-[12px] leading-relaxed text-foreground/85">
          Doanh thu giữ lại ≠ tổng buy-in. Prize pool và escrow là tiền pass-through/liability,
          không phải doanh thu.
        </p>
      </div>

      {showLiveNumbers && (
        <div className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2.5">
          <PlugZap className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
          <p className="text-[12px] leading-relaxed text-foreground/85">
            {t("financeRead.provisionalPayroll")}
          </p>
        </div>
      )}

      {isLive && live?.error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5">
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0 text-destructive" />
          <p className="text-[12px] leading-relaxed text-foreground/85">
            {t(live.errorKey ?? "financeRead.unavailable")}
          </p>
        </div>
      )}

      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
        {isLive ? showLiveNumbers ? liveData!.periodLabel : "Chưa xác minh kỳ báo cáo" : data.periodLabel}
      </p>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-[12px] font-semibold uppercase tracking-wider text-foreground/80">
            Tiền của CLB
          </h3>
          {isLive && !showLiveNumbers ? <div role="status" className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
            {live?.loading ? "Đang tải số liệu tài chính…" : "Chưa xác minh số liệu tài chính. Không hiển thị số tiền thay thế."}
          </div> : <div className="grid gap-2">
            <MoneyCard
              label="Doanh thu giữ lại"
              amount={showLiveNumbers ? liveData!.retainedRevenue : data.retainedRevenue}
              state="provisional"
              kind="revenue"
              sub="Phí giải + phí staking club thực giữ — không gồm tiền pool"
            />
            <MoneyCard
              label={showLiveNumbers ? "Chi phí lương (đã lưu, gồm PT)" : "Chi phí trực tiếp"}
              amount={showLiveNumbers ? liveData!.directCosts : data.directCosts}
              state="provisional"
              kind="cost"
              sub={showLiveNumbers ? "Net đã lưu, gồm khoản PT theo nguồn tài chính — không cộng PT lần nữa" : "Chưa gồm lương PT (chờ #656 R2) — xem Cảnh báo"}
            />
            {!isLive && (
              <MoneyCard label="Bù đắp GTD" amount={data.gtdSubsidy} state="provisional" kind="cost" />
            )}
            <MoneyCard
              label={
                showLiveNumbers
                  ? "Biên đóng góp theo báo cáo tài chính"
                  : "Biên đóng góp (chưa trừ chi phí vận hành chung)"
              }
              amount={showLiveNumbers ? liveData!.contribution : data.contribution}
              state="provisional"
              sub={showLiveNumbers ? "Đã trừ lương (gồm PT), COGS F&B và chi phí CLB đã ghi nhận; chưa gồm bù đắp GTD." : undefined}
            />
          </div>}
        </div>

        <div className="space-y-2">
          <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[#d4b46a]/90">
            Tiền giữ hộ (không phải của club)
          </h3>
          {isLive ? (
            <p className="rounded-lg border border-border bg-card/50 p-4 text-sm text-muted-foreground">
              {t("financeRead.holdingsUnavailable")}
            </p>
          ) : <div className="grid gap-2">
            <LiabilityCard
              label="Tiền pool giải (pass-through)"
              amount={data.passThroughPool}
              state="provisional"
              note="Tiền của người chơi — chảy qua club để trả thưởng"
            />
            <LiabilityCard label="Còn phải trả giải" amount={data.payoutOwed} state="provisional" />
            <LiabilityCard label="Ký quỹ staking" amount={data.escrowHeld} state="provisional" />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#d4b46a]/30 bg-[#d4b46a]/[0.06] px-3 py-2">
              <span className="text-[12px] text-[#d4b46a]/90">Tổng đang giữ hộ / còn phải trả</span>
              <span className="text-sm font-semibold tabular-nums text-[#d4b46a]">
                {formatVND(data.liabilitiesHeld)}
              </span>
            </div>
          </div>}
        </div>
      </div>

      {!isLive && (
        <>
          <MoneyCard
            label="Dự báo entries giải tới"
            amount={MOCK_ENTRY_FORECAST}
            state="forecast"
            unit="count"
            sub="Số entries dự phóng (không phải tiền) — dùng để ước rủi ro GTD trước giải"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card/60 px-3 py-2.5">
            <span className="text-sm text-foreground/90">
              Cảnh báo đang mở: <span className="font-semibold text-amber-400">{data.openAlerts}</span>
            </span>
            <Button variant="outline" size="sm" onClick={() => onNavigate("alerts")}>
              Xem Cảnh báo lệch số →
            </Button>
          </div>
        </>
      )}
    </TabShell>
  );
}
