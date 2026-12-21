import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatVND } from "@/lib/format";

type Receipt = { refund_id: string; refund_due_vnd: number };
type RefundRpc = (
  name: "fnb_cancel_prepared_line" | "fnb_get_line_refund_due",
  args: { p_order_id: string; p_line_id: string; p_reason?: string },
) => Promise<{ data: (Receipt & { order_id: string; line_id: string; status: string }) | null; error: unknown }>;

export function PreparedLineRefund({ orderId, lineId, label, cancelled, onChanged }: {
  orderId: string; lineId: string; label: string; cancelled: boolean; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);

  async function request(read: boolean) {
    if (lock.current || (!read && !reason.trim())) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const { data, error } = await (supabase.rpc as unknown as RefundRpc)(
        read ? "fnb_get_line_refund_due" : "fnb_cancel_prepared_line",
        { p_order_id: orderId, p_line_id: lineId, ...(read ? {} : { p_reason: reason.trim() }) },
      );
      if (error || data?.status !== "refund_due" || data.order_id !== orderId || data.line_id !== lineId ||
          typeof data.refund_id !== "string" || !data.refund_id.trim() ||
          !Number.isSafeInteger(data.refund_due_vnd) || data.refund_due_vnd <= 0) {
        setFailed(true);
        return;
      }
      setReceipt(data);
      if (!read) onChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  // The parent keys this control by session, order and line.
  useEffect(() => {
    if (cancelled && !receipt) void request(true);
  }, [cancelled, receipt]);

  if (receipt) return <div role="status" className="mt-1 space-y-1 text-foreground">
    <strong>Phải hoàn {formatVND(receipt.refund_due_vnd)}</strong>
    <p>Đã ghi hao hụt, không nhập lại kho. Chưa xác nhận trả tiền.</p>
    <p>Mã khoản hoàn <span className="select-all break-all font-mono">{receipt.refund_id}</span></p>
  </div>;
  if (failed) return <div role="alert">
    Chưa xác minh được khoản hoàn. Kiểm tra chứng từ trước khi trả tiền.
    <Button variant="outline" size="sm" onClick={() => { onChanged(); void request(true); }}>Tra lại khoản hoàn</Button>
  </div>;
  if (cancelled || (busy && !open)) return <p>Đang tra khoản hoàn…</p>;
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Hủy món đã làm</Button>;
  return <fieldset disabled={busy} className="my-2 space-y-2 rounded-md border p-3 text-foreground">
    <legend>Hủy toàn bộ dòng {label}</legend>
    <p>Ghi hao hụt, không nhập lại kho và lập khoản phải hoàn riêng. Các món khác được giữ nguyên.</p>
    <label className="block">Lý do hủy
      <input className="mt-1 block w-full rounded border bg-background p-2" maxLength={500}
        value={reason} onChange={e => setReason(e.target.value)} />
    </label>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => { setOpen(false); setReason(""); }}>Quay lại</Button>
      <Button size="sm" variant="destructive" disabled={!reason.trim() || busy} onClick={() => void request(false)}>
        {busy ? "Đang xác nhận…" : "Xác nhận hủy món"}
      </Button>
    </div>
  </fieldset>;
}
