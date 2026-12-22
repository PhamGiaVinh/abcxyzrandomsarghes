import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { assertFinanceCalendarRange, financeBusinessToday } from "@/lib/financeSummaryRead";
import { readFnbReceipt, type FnbReceipt } from "@/lib/fnbReceipt";
import { formatVND } from "@/lib/format";

type Scope = { actorId: string; clubId: string; from: string; to: string; epoch: number; report: object };

export function OwnerBankReceipt(props: Scope) {
  const { actorId, clubId, from, to, epoch } = props;
  return <ReceiptLookup key={JSON.stringify([actorId, clubId, from, to, epoch])} {...props} />;
}

async function findPaidOrder({ actorId, clubId, from, to }: Scope, code: string, signal: AbortSignal) {
  assertFinanceCalendarRange(from, to);
  const { supabase } = await import("@/integrations/supabase/client");
  const endExclusive = new Date(Date.parse(to + "T00:00:00+07:00") + 86400000);
  // A user can own one club and have a different role at another.
  const owner = await supabase.from("clubs").select("id").eq("id", clubId)
    .eq("owner_id", actorId).abortSignal(signal).maybeSingle();
  if (owner.error) throw owner.error;
  if (owner.data?.id !== clubId || signal.aborted) return null;

  const orders = await supabase.from("fnb_orders").select("id")
    .eq("club_id", clubId).eq("reference_code", code).eq("payment_method", "bank_transfer")
    .gte("paid_at", from + "T00:00:00+07:00").lt("paid_at", endExclusive.toISOString())
    .in("status", ["paid", "shipped"]).limit(2).abortSignal(signal);
  if (orders.error) throw orders.error;
  if (orders.data?.length !== 1 || signal.aborted) return null;

  return orders.data[0].id;
}

async function lookup(scope: Scope, code: string, signal: AbortSignal) {
  const { clubId, from, to } = scope;
  const orderId = await findPaidOrder(scope, code, signal);
  if (!orderId || signal.aborted) return null;
  const { supabase } = await import("@/integrations/supabase/client");
  const receipt = await readFnbReceipt(supabase, clubId, orderId);
  const day = financeBusinessToday(new Date(receipt.paidAt));
  if (receipt.clubId !== clubId || receipt.orderId !== orderId || receipt.reference !== code
    || receipt.paymentMethod !== "bank_transfer" || receipt.complimentary || day < from || day > to) return null;
  return receipt;
}

function ReceiptLookup(scope: Scope) {
  const [input, setInput] = useState("");
  const [receipt, setReceipt] = useState<FnbReceipt | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  const lastChecked = useRef(scope.report);
  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, []);

  // A refund can be offset by another sale. Recheck the exact ID on a fresh
  // report, without reloading the receipt lines or starting another timer loop.
  useEffect(() => {
    if (!receipt?.reference || lastChecked.current === scope.report) return;
    const request = new AbortController();
    let active = true;
    function clear(text: string) {
      if (!active) return;
      setReceipt(null);
      setMessage(text);
    }
    const unavailable = "Chưa xác minh được trạng thái hóa đơn. Vui lòng thử lại.";
    const timeout = setTimeout(() => {
      clear(unavailable);
      request.abort();
    }, 4000);
    void findPaidOrder(scope, receipt.reference, request.signal).then(id => {
      if (!active) return;
      lastChecked.current = scope.report;
      if (id !== receipt.orderId) clear("Hóa đơn không còn trong danh sách đã thu. Vui lòng tra cứu lại.");
    }).catch(() => clear(unavailable))
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [receipt, scope.report, scope.actorId, scope.clubId, scope.from, scope.to]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const code = input.trim().toUpperCase();
    if (!code || busy) return;
    const request = new AbortController();
    lastChecked.current = scope.report;
    current.current = request;
    setBusy(true);
    setMessage("");
    setReceipt(null);
    const timeout = setTimeout(() => request.abort(), 15000);
    try {
      const result = await lookup(scope, code, request.signal);
      if (request.signal.aborted) return;
      setReceipt(result);
      if (!result) setMessage("Không tìm thấy một hóa đơn duy nhất. Kiểm tra mã, CLB và ngày thu.");
    } catch {
      if (!request.signal.aborted) setMessage("Chưa xác minh được hóa đơn. Vui lòng thử lại.");
    } finally {
      clearTimeout(timeout);
      if (current.current === request) {
        if (request.signal.aborted) setMessage("Tra cứu quá hạn. Vui lòng thử lại.");
        setBusy(false);
      }
    }
  }

  return (
    <div className="space-y-2 border-t border-border/50 pt-3">
      <form onSubmit={submit} className="space-y-2">
        <Label htmlFor="owner-fnb-reference">Mã chuyển khoản F&B</Label>
        <div className="flex flex-wrap gap-2">
          <Input id="owner-fnb-reference" className="min-w-0 flex-1 basis-36" autoComplete="off"
            placeholder="FNB-…" maxLength={64} value={input} onChange={event => {
              current.current?.abort();
              current.current = null;
              setBusy(false);
              setReceipt(null);
              setMessage("");
              setInput(event.target.value);
            }} />
          <Button type="submit" variant="outline" disabled={busy || !input.trim()}>{busy ? "Đang tìm…" : "Tra cứu"}</Button>
        </div>
      </form>
      <div role="status" className="break-words text-xs">
        {message}
        {receipt && <div className="space-y-2">
          <p className="font-semibold">{receipt.reference} · {new Date(receipt.paidAt).toLocaleString("vi-VN", {timeZone:"Asia/Ho_Chi_Minh"})}</p>
          {receipt.items.map(item => <div key={item.id} className="flex justify-between gap-2">
            <span className="min-w-0">{item.quantity} × {item.name}{item.cancelled ? " · Đã hủy" : ""}</span>
            <span className="shrink-0">{formatVND(item.unitPrice)} / món</span>
          </div>)}
          {receipt.items.some(item => item.cancelled) ? <>
            <p className="font-semibold">Đã thu ban đầu {formatVND(receipt.total)}</p>
            <p>Kiểm tra chứng từ hoàn riêng cho món đã hủy.</p>
          </> : <p className="font-semibold">Đã thu {formatVND(receipt.total)}</p>}
        </div>}
      </div>
    </div>
  );
}
