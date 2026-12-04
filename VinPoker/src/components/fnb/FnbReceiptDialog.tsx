import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readFnbReceipt, type FnbReceipt } from "@/lib/fnbReceipt";
import { formatVND } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const COPY_NAMES = ["Khách", "Quầy", "Lưu hồ sơ", "Bếp"];
const RECEIPT_CSS = `
.fnb-receipt-sheet{color:#111;background:#fff;font:12px/1.45 Inter,Arial,sans-serif;width:80mm;max-width:100%;margin:auto}
.fnb-receipt-copy{box-sizing:border-box;padding:5mm 4mm;overflow-wrap:anywhere;break-after:page;border-bottom:1px dashed #999}
.fnb-receipt-copy *{color:inherit;font-family:inherit}
.fnb-receipt-copy:last-child{break-after:auto;border-bottom:0}
.fnb-receipt-copy h2{font-size:16px;margin:8px 0 2px;text-align:center}
.fnb-receipt-copy p{margin:4px 0}
.fnb-receipt-club{text-align:center;font-size:14px;font-weight:700}
.fnb-receipt-copy-name{text-align:center;font-size:11px}
.fnb-receipt-code{font:10px/1.4 monospace;overflow-wrap:anywhere}
.fnb-receipt-copy table{width:100%;border-collapse:collapse;margin:12px 0;table-layout:fixed}
.fnb-receipt-sheet table,.fnb-receipt-sheet th,.fnb-receipt-sheet td{font-size:12px;line-height:1.45}
.fnb-receipt-copy th{text-align:left;border-bottom:1px solid #111;font-weight:600}
.fnb-receipt-copy th,.fnb-receipt-copy td{padding:5px 2px;vertical-align:top}
.fnb-receipt-copy th:nth-child(2),.fnb-receipt-copy td:nth-child(2){width:24px;text-align:center}
.fnb-receipt-copy th:last-child,.fnb-receipt-copy td:last-child{width:78px;text-align:right;font-variant-numeric:tabular-nums}
.fnb-receipt-total{display:flex;justify-content:space-between;gap:8px;border-top:1px solid #111;padding-top:10px;font-weight:700;font-size:15px}
.fnb-receipt-reprint{text-align:center;font-weight:700;border:1px solid #111;padding:4px;margin:8px 0}
@media print{@page{size:80mm auto;margin:0}html,body{width:80mm;margin:0;padding:0;background:#fff}.fnb-receipt-sheet{max-width:80mm}}
`;

export function FnbReceiptDialog({ clubId, orderId, onClose }: { clubId: string; orderId: string; onClose: () => void }) {
  const [receipt, setReceipt] = useState<FnbReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [copyCount, setCopyCount] = useState(3);
  const [names, setNames] = useState(COPY_NAMES);
  const [selected, setSelected] = useState([1, 2, 3]);
  const [reprint, setReprint] = useState(false);
  const [printing, setPrinting] = useState(false);
  const busy = useRef(false);
  const lifetime = useRef<object | null>(null);
  const popup = useRef<Window | null>(null);
  const preview = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const current = {};
    lifetime.current = current;
    setReceipt(null); setError(null); setNotice("");
    void readFnbReceipt(supabase, clubId, orderId).then(value => {
      if (lifetime.current === current) setReceipt(value);
    }).catch(cause => {
      if (lifetime.current === current) setError(cause instanceof Error ? cause.message : "Chưa đọc được hóa đơn.");
    });
    return () => {
      lifetime.current = null;
      popup.current?.close();
    };
  }, [clubId, orderId, retry]);

  const print = async () => {
    if (!receipt || !preview.current || busy.current || selected.length === 0) return;
    const current = lifetime.current;
    const win = window.open("", "_blank", "width=440,height=720");
    if (!win) { setNotice("Trình duyệt chặn cửa sổ in. Cho phép cửa sổ bật lên rồi thử lại."); return; }
    popup.current = win;
    win.opener = null;
    busy.current = true; setPrinting(true); setNotice("");
    try {
      const latest = await readFnbReceipt(supabase, clubId, orderId);
      if (lifetime.current !== current || win.closed) { win.close(); return; }
      if (JSON.stringify(latest) !== JSON.stringify(receipt)) {
        setReceipt(latest);
        setNotice("Đơn đã thay đổi. Kiểm tra bản xem trước rồi bấm in lại.");
        win.close(); return;
      }
      if (!preview.current) { win.close(); return; }
      win.document.write("<!doctype html><html lang='vi'><head><meta charset='utf-8'><title>Hóa đơn F&B</title><style>" + RECEIPT_CSS + "</style></head><body>" + preview.current.outerHTML + "</body></html>");
      win.document.close();
      win.document.title = "F&B " + (receipt.reference || receipt.orderId);
      win.focus();
      await new Promise<void>(resolve => window.setTimeout(resolve, 250));
      if (lifetime.current === current && !win.closed) {
        win.print();
        setNotice("Đã mở hộp thoại in. Kiểm tra giấy tại máy trước khi giao hóa đơn.");
      } else win.close();
    } catch (cause) {
      win.close();
      if (lifetime.current === current) {
        setReceipt(null);
        setError(cause instanceof Error ? cause.message : "Chưa xác minh được đơn trước khi in.");
      }
    } finally {
      busy.current = false;
      if (lifetime.current === current) setPrinting(false);
    }
  };

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Hóa đơn F&B</DialogTitle><DialogDescription>Chọn các liên cho lần in này. Chọn riêng liên cần in lại khi thiếu giấy hoặc in lỗi.</DialogDescription></DialogHeader>
      {error ? <div role="alert" className="space-y-3 text-sm text-destructive"><p>{error}</p><Button variant="outline" onClick={() => setRetry(value => value + 1)}>Tải lại hóa đơn</Button></div>
        : !receipt ? <p role="status">Đang xác minh đơn đã thanh toán…</p> : <>
          <fieldset disabled={printing} className="space-y-3">
            <label className="flex min-h-11 items-center justify-between gap-3">Số liên
              <select aria-label="Số liên" value={copyCount} className="rounded-md border bg-background p-2" onChange={event => {
                const count = Number(event.target.value); setCopyCount(count); setSelected(Array.from({ length: count }, (_, index) => index + 1));
              }}>{[1, 2, 3, 4].map(count => <option key={count} value={count}>{count}</option>)}</select>
            </label>
            {names.slice(0, copyCount).map((name, index) => <div className="flex items-center gap-3" key={index}>
              <label className="flex min-h-11 shrink-0 items-center gap-2"><input type="checkbox" checked={selected.includes(index + 1)} onChange={event => setSelected(value => event.target.checked ? [...value, index + 1] : value.filter(id => id !== index + 1))} />Liên {index + 1}</label>
              <input aria-label={"Tên liên " + (index + 1)} value={name} maxLength={60} className="min-h-11 min-w-0 flex-1 rounded-md border bg-background px-3" onChange={event => setNames(value => value.map((label, i) => i === index ? event.target.value : label))} />
            </div>)}
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={reprint} onChange={event => setReprint(event.target.checked)} />Đánh dấu bản in lại</label>
          </fieldset>
          <style>{RECEIPT_CSS}</style>
          <div ref={preview} className="fnb-receipt-sheet" aria-label="Xem trước hóa đơn">
            {names.slice(0, copyCount).map((name, index) => selected.includes(index + 1) && <ReceiptCopy key={index} receipt={receipt} name={name} number={index + 1} count={copyCount} reprint={reprint} />)}
          </div>
          <Button disabled={printing || selected.length === 0 || names.slice(0, copyCount).some(name => !name.trim())} onClick={() => { void print(); }}>{printing ? "Đang xác minh…" : "In các liên đã chọn"}</Button>
        </>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    </DialogContent>
  </Dialog>;
}

function ReceiptCopy({ receipt, name, number, count, reprint }: { receipt: FnbReceipt; name: string; number: number; count: number; reprint: boolean }) {
  return <section className="fnb-receipt-copy" aria-label={"Liên " + number + ": " + name}>
    <div className="fnb-receipt-club">{receipt.clubName}</div>
    <h2>HÓA ĐƠN F&amp;B</h2>
    <p className="fnb-receipt-copy-name">Liên {number}/{count} · {name}</p>
    {reprint && <div className="fnb-receipt-reprint">BẢN IN LẠI</div>}
    <p className="fnb-receipt-code">Mã đơn {receipt.orderId}</p>
    {receipt.reference && <p className="fnb-receipt-code">Tham chiếu {receipt.reference}</p>}
    <p>{new Date(receipt.paidAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>
    {receipt.tableLabel && <p>Vị trí {receipt.tableLabel}</p>}
    {receipt.customerName && <p>Khách {receipt.customerName}</p>}
    <table><thead><tr><th>Món</th><th>SL</th><th>Đơn giá</th></tr></thead><tbody>
      {receipt.items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity}</td><td>{formatVND(item.unitPrice)}</td></tr>)}
    </tbody></table>
    <p className="fnb-receipt-total"><span>Tổng theo đơn</span><span>{formatVND(receipt.total)}</span></p>
    <p>{receipt.complimentary ? "Miễn phí theo đơn đã ghi nhận" : receipt.paymentMethod === "cash" ? "Đã thu tiền mặt" : "Đã nhận chuyển khoản"}</p>
  </section>;
}
