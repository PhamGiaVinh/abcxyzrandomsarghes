import {Button} from '@/components/ui/button';
import type {useCashierRefundRecovery} from './useCashierRefundRecovery';

export function CashierRefundRecovery({channel:c}:{channel:ReturnType<typeof useCashierRefundRecovery>}){
 if(!c.enabled)return null;
 return <section aria-label="Khôi phục chứng từ hoàn tiền" className="space-y-2 rounded-xl border border-amber-300/30 bg-[#101c17] p-4 text-sm">
  {c.proof&&c.authorized&&<div role="status" data-testid="cashier-refund-proof" data-refund-id={c.proof.refund_id}>
   <p className="font-semibold">Đã xác minh chi hoàn {c.proof.amount.toLocaleString('vi-VN')} VND · {c.proof.reference_code}</p>
   <p>{c.proof.cash_amount.toLocaleString('vi-VN')} VND tiền mặt · {c.proof.bank_amount.toLocaleString('vi-VN')} VND chuyển khoản</p>
   <p>{new Date(c.proof.paid_at).toLocaleString('vi-VN')} · Chứng từ {c.proof.refund_id.slice(0,8)}</p>
   {!c.matchesIntent&&<p>Phiếu đã được xử lý trước. Đây là khoản chi thực tế trên server; không chi thêm theo yêu cầu đang xem.</p>}
  </div>}
  {c.journalError&&<p role="alert">Không đọc được yêu cầu hoàn đã lưu. Chưa thể tạo yêu cầu chi mới.</p>}
  {c.error&&<p role="alert">{c.error}</p>}
  {c.pending&&!c.proof&&<><p>Đang giữ yêu cầu hoàn trước. Không chi lần hai hoặc tạo yêu cầu thay thế.</p>
   {c.pendingIntent&&<p>{c.pendingIntent.amount.toLocaleString('vi-VN')} VND · {c.pendingIntent.bank_reference?`mã ngân hàng ${c.pendingIntent.bank_reference}`:'hoàn tiền mặt'}</p>}
   {c.outOfScope?<p>Yêu cầu thuộc tour khác. Chọn lại đúng tour để kiểm tra.</p>:<div className="flex flex-wrap gap-2">
    <Button variant="outline" disabled={c.busy||!c.authorized} onClick={c.refresh}>Kiểm tra chứng từ hoàn đang chờ</Button>
    <Button variant="outline" disabled={!c.canRetry} onClick={()=>void c.retry()}>Gửi lại cùng yêu cầu hoàn</Button>
   </div>}</>}
  {c.notice&&<p role="status">{c.notice}</p>}
  {!c.pending&&!c.proof&&!c.error&&!c.journalError&&<p className="text-xs text-[#a9baae]">Chứng từ hoàn được giữ riêng khi danh sách khách thay đổi. Chỉ ghi chi sau khi thực sự đã hoàn tiền.</p>}
 </section>;
}
