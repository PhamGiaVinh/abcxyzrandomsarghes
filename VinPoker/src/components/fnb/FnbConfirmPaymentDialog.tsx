import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatVND } from "@/lib/format";
import { Loader2, Check } from "lucide-react";
import type {FnbPaymentQuote} from '@/lib/fnbPaymentQuote';

export function FnbConfirmPaymentDialog({ order, open, onOpenChange, confirming, onConfirm, loading, error, onReload,locationLabel }: {
  order: FnbPaymentQuote | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  confirming: boolean;
  onConfirm: () => void;
  loading: boolean;
  error: string | null;
  onReload: () => void;
  locationLabel?:string;
}) {
  return (
    <Dialog open={open} onOpenChange={value => {if(!confirming)onOpenChange(value);}}>
      <DialogContent className="sm:max-w-md bg-popover border border-border text-foreground">
        <DialogHeader>
          <DialogTitle>Thu tiền (trả trước)</DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Xác nhận đã thu tiền — sau khi thu, đơn trừ kho &amp; xuống bếp.
          </DialogDescription>
        </DialogHeader>

        {loading && <p role="status" className="text-sm text-muted-foreground">Đang tải báo giá hiện tại…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {(order?.status==='paid'||order?.status==='shipped') && <p role="status" className="text-sm">Đơn này đã thu tiền trước đó.</p>}
        {order && !loading && (
          <div className="space-y-3">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{locationLabel??(order.table_label ? `Bàn: ${order.table_label}` : order.table_ref?'Đơn tại bàn':"Khách lẻ")}{order.guest_seat!=null?` · Ghế ${order.guest_seat}`:''}</span>
              <span>{order.customer_name ?? ""}</span>
            </div>
            <div className="space-y-1 max-h-56 overflow-y-auto">
              {order.items.map((it) => (
                <div key={it.id} className="flex justify-between gap-3 text-sm">
                  <span><span className="font-mono text-muted-foreground mr-1.5">{it.qty}×</span>{it.name_snapshot}</span>
                  <span className="font-mono">{formatVND(it.unit_price_snapshot * it.qty)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-border pt-2 flex justify-between font-semibold">
              <span>Tổng cộng</span><span className="font-mono">{formatVND(order.subtotal_vnd)}</span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-3 pt-2">
          {error && <Button variant="outline" disabled={confirming||loading} onClick={onReload}>Tải lại báo giá</Button>}
          <Button variant="outline" className="border-border text-foreground" onClick={() => onOpenChange(false)} disabled={confirming}>
            Để sau
          </Button>
          <Button className="bg-success hover:bg-success/90 text-success-foreground" onClick={onConfirm} disabled={confirming || loading || !!error || order?.status!=='pending'}>
            {confirming ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Check className="w-4 h-4 mr-1" />}
            Thu tiền
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
