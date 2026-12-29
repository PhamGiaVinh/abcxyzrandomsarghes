import { MetricValue } from "@/components/ui/MetricValue";
import { isCashierManualBankEnabled } from "@/lib/featureFlags";
import { useEffect, useState } from "react";
import { z } from "zod";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { startLiveReportRefresh } from "@/lib/liveReportRefresh";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import type { FinanceRange } from "./financeReadAdapter";
import CashierFundingSummary from "./CashierFundingSummary";
import { cashierFundingSummary } from "./cashierFundingContract";

const amount = z.number().refine(Number.isSafeInteger);
const cashflow = z.object({
  ok: z.literal(true),
  club_id: z.string(),
  from: z.string(),
  to: z.string(),
  cash_flow: z.object({ cash_in: amount, cash_out: amount, prize_cash_out: amount.optional(),
    dealer_pt_cash_out: amount.optional(), club_expense_cash_out: amount.optional(),
    bank_in: amount, bank_out: amount, unallocated_bank: amount }),
  unmatched_verified_bank: amount,
  entry_allocation: z.object({ prize_delta: amount, fees_delta: amount, unclassified_entries: z.number().int().nonnegative() }),
  closed_shift_variance: amount,
  drawer_adjustments: amount,
  v04_funding: cashierFundingSummary.optional(),
});
type Cashflow = z.infer<typeof cashflow>;
const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} VND`;

export default function CashierCashflowPanel({ clubId, range, sessionEpoch }: { clubId: string; range: FinanceRange; sessionEpoch?: number }) {
  const client = useSupabaseClient();
  const [last, setState] = useState<{ data: Cashflow | null; error: string | null; epoch?: number }>({ data: null, error: null });
  // Pending receipts cover the whole club. Only period totals expire when the cutoff advances.
  const sameScope = last.data?.club_id === clubId && last.epoch === sessionEpoch;
  const state = last.data && !(sameScope && Date.parse(last.data.from) === Date.parse(range.from)
    && Date.parse(last.data.to) === Date.parse(range.to)) ? { data: null, error: null } : last;
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data, error } = await observeTrackerContextRead(client.rpc("cashier_cashflow_range_v1" as never, {
          p_club_id: clubId, p_from: range.from, p_to: range.to,
        } as never));
        if (error) throw error;
        const result = cashflow.parse(data);
        if (result.club_id !== clubId || Date.parse(result.from) !== Date.parse(range.from)
          || Date.parse(result.to) !== Date.parse(range.to)) throw new Error("CASHFLOW_SCOPE_MISMATCH");
        if (result.v04_funding && (result.v04_funding.flow_scope !== "club_range"
          || Date.parse(result.v04_funding.as_of) !== Date.parse(range.to))) throw new Error("FUNDING_SCOPE_MISMATCH");
        if (active) setState({ data: result, error: null, epoch: sessionEpoch });
      } catch {
        if (active) setState({ data: null, error: "Không tải được sổ dòng tiền Cashier V1." });
      }
    };
    const stop = startLiveReportRefresh(load, 30_000);
    return () => { active = false; stop(); };
  }, [client, clubId, range.from, range.to, sessionEpoch]);

  return <section className="mt-5 rounded-2xl border border-emerald-300/20 bg-[#191215] p-4 sm:p-5">
    <h2 className="font-semibold text-white">Dòng tiền Cashier V1 · sổ giao dịch đã ghi nhận</h2>
    <p className="mt-1 text-xs text-[#c7b4aa]">Theo thời điểm giao dịch/đóng ca thực tế. Không cộng các số này thêm lần nữa vào tổng P&amp;L phía trên; dữ liệu cũ chưa được đối chiếu chuyển đổi.</p>
    {state.error ? <p role="alert" className="mt-3 text-sm text-amber-200">{state.error}</p>
      : !state.data ? <p className="mt-3 text-sm text-[#c7b4aa]">Đang tải sổ Cashier…</p>
        : <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <Cell label="Tiền mặt nhận" value={money(state.data.cash_flow.cash_in)} />
            <Cell label="Tiền mặt hoàn" value={money(state.data.cash_flow.cash_out)} />
            {state.data.cash_flow.prize_cash_out !== undefined && (
              <Cell label="Thưởng đã chi từ két" value={money(state.data.cash_flow.prize_cash_out)} />
            )}
            {state.data.cash_flow.dealer_pt_cash_out !== undefined && (
              <Cell label="Lương dealer PT đã chi từ két" value={money(state.data.cash_flow.dealer_pt_cash_out)} />
            )}
            {state.data.cash_flow.club_expense_cash_out !== undefined && (
              <Cell label="Chi phí CLB đã chi từ két" value={money(state.data.cash_flow.club_expense_cash_out)} />
            )}
            <Cell label="Ngân hàng nhận" value={money(state.data.cash_flow.bank_in)} />
            <Cell label="Ngân hàng hoàn đã ghi" value={money(state.data.cash_flow.bank_out)} />
            <Cell label="Tiền ngân hàng chưa phân bổ" value={money(state.data.cash_flow.unallocated_bank)} />
            <Cell label="SePay xác minh chưa ghép" value={money(state.data.unmatched_verified_bank)} />
            <Cell label="Biến động quỹ thưởng" value={money(state.data.entry_allocation.prize_delta)} />
            <Cell label="Phí theo giá đã chốt" value={money(state.data.entry_allocation.fees_delta)} />
            <Cell label="Chênh lệch két đã chốt" value={money(state.data.closed_shift_variance)} />
            <Cell label="Điều chỉnh két ghi bổ sung" value={money(state.data.drawer_adjustments)} />
          </div>
          {state.data.v04_funding && <CashierFundingSummary data={state.data.v04_funding} />}
          {state.data.entry_allocation.unclassified_entries > 0 && <p className="mt-3 text-xs text-amber-200">
            {state.data.entry_allocation.unclassified_entries} lượt cũ thiếu chi tiết giá đã lưu; không phân bổ phí bằng giá tour hiện tại.
          </p>}
        </>}
    {sameScope && !!sessionEpoch && isCashierManualBankEnabled() && (
      <PendingBankReceipts key={JSON.stringify([clubId, sessionEpoch])} clubId={clubId} />
    )}
  </section>;
}

function Cell({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-white/10 p-3"><span className="text-xs text-[#c7b4aa]">{label}</span>
    <strong className="mt-1 block font-mono text-sm text-white"><MetricValue value={value} /></strong></div>;
}

const receiptRows = z.array(z.object({
  id: z.string().uuid(), club_id: z.string().uuid(),
  tournament_id: z.string().uuid(), registration_id: z.string().uuid(),
  tournament_name: z.string().nullable(), reference_code: z.string().nullable(),
  bank_reference: z.string().trim().min(1), amount: z.number().int().safe().positive(),
  reconciliation_state: z.enum(["pending", "reconciled"]), bank_transaction_id: z.string().uuid().nullable(),
})).max(200);

const pendingReceipts = z.object({
  version: z.literal(1),
  club_id: z.string().uuid(),
  registration_id: z.null(),
  as_of: z.string().datetime({ offset: true }),
  receipts: z.unknown(),
  pending_count: z.number().int().safe().nonnegative(),
  pending_amount: z.number().int().safe().nonnegative(),
}).refine(row => (row.pending_count === 0) === (row.pending_amount === 0));

function ReceiptDetails({ summary }: { summary: z.infer<typeof pendingReceipts> }) {
  if (!summary.pending_count) return null;
  const result = receiptRows.safeParse(summary.receipts);
  const unavailable = <p>Chưa có chi tiết đầy đủ để đối chiếu các phiếu.</p>;
  if (!result.success || result.data.some(row => row.club_id !== summary.club_id ||
    (row.reconciliation_state === "pending") !== (row.bank_transaction_id === null))) return unavailable;

  const rows = result.data.filter(row => row.reconciliation_state === "pending");
  const partial = rows.length < summary.pending_count;
  const subtotal = rows.reduce((sum, row) => sum + row.amount, 0);
  if (!rows.length || rows.length > summary.pending_count || new Set(rows.map(row => row.id)).size !== rows.length ||
    (partial ? subtotal >= summary.pending_amount : subtotal !== summary.pending_amount)) return unavailable;

  return <details className="mt-2">
    <summary className="cursor-pointer py-2 font-medium">Xem {rows.length} trong {summary.pending_count} phiếu chờ đối soát</summary>
    {partial && <p className="text-xs text-[#9fb1a6]">Danh sách chỉ gồm các phiếu chờ trong 200 giao dịch gần nhất.</p>}
    <ul className="divide-y divide-white/10">
      {rows.map(row => <li key={row.id} className="space-y-1 break-words py-3">
        <div className="flex flex-wrap justify-between gap-2">
          <strong className="break-all">{row.bank_reference}</strong>
          <span>{money(row.amount)}</span>
        </div>
        <p>{row.tournament_name || row.tournament_id} · Đăng ký {row.reference_code || row.registration_id}</p>
        <p className="break-all text-xs text-[#9fb1a6]">Mã phiếu {row.id}</p>
      </li>)}
    </ul>
  </details>;
}

function PendingBankReceipts({ clubId }: { clubId: string }) {
  const client = useSupabaseClient();
  const [summary, setSummary] = useState<z.infer<typeof pendingReceipts> | "error" | null>(null);
  useEffect(() => {
    let active = true;
    const stop = startLiveReportRefresh(async () => {
      try {
        const { data, error } = await observeTrackerContextRead(client.rpc("get_cashier_manual_bank_workspace_v1" as never, {
          p_club_id: clubId, p_registration_id: null, p_bank_transaction_id: null,
        } as never));
        if (error) throw error;
        const row = pendingReceipts.parse(data);
        if (row.club_id !== clubId) throw new Error("BANK_SCOPE_MISMATCH");
        if (active) setSummary(row);
      } catch {
        if (active) setSummary("error");
      }
    }, 30_000);
    return () => { active = false; stop(); };
  }, [client, clubId]);

  return <div className="mt-3 rounded-xl border border-white/10 p-3 text-sm text-white">
    <h3 className="font-semibold">Chuyển khoản đã ghi nhận, chờ đối soát toàn CLB</h3>
    {summary === "error" ? <p role="alert">Không tải được số phiếu chờ đối soát.</p>
      : !summary ? <p>Đang tải số phiếu…</p>
      : <>
        <strong>{summary.pending_count} phiếu · {money(summary.pending_amount)}</strong>
        <ReceiptDetails summary={summary} />
        <p className="text-xs text-[#9fb1a6]">Cập nhật {new Date(summary.as_of).toLocaleString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
        })} (giờ Việt Nam). Gồm cả phiếu ngoài kỳ. Không cộng thêm vào tiền nhận trong kỳ.</p>
      </>}
  </div>;
}
