import { z } from "zod";

const amount = z.number().int().nonnegative().safe();
const uuid = z.string().uuid();
const sales = z.object({
  sales: amount.nullable(),
  reversals: amount.nullable(),
  afterCancellations: z.number().int().safe().optional(),
  priorPeriodReversals: amount.optional(),
  review: z.array(uuid),
  sources: z.array(z.object({
    order: uuid, payment: uuid, cancel: uuid.nullable(), amount, sale: z.boolean(), ticket: uuid.optional(), reply: uuid.optional(),
  })),
}).refine((r) => {
  const orders = [...r.review, ...r.sources.map((s) => s.order)];
  const events = r.sources.flatMap((s) => s.cancel ? [s.payment, s.cancel] : [s.payment]);
  if (new Set(orders).size !== orders.length || new Set(events).size !== events.length ||
    r.sources.some((s) => !s.sale && !s.cancel)) return false;
  if (r.afterCancellations !== undefined || r.priorPeriodReversals !== undefined) {
    if (r.review.length || r.sales === null || r.reversals === null ||
        r.afterCancellations !== r.sales - r.reversals ||
        r.priorPeriodReversals !== r.sources.reduce((n, s) => n + (s.sale ? 0 : s.amount), 0)) return false;
  }
  if (r.review.length) return r.sales === null && r.reversals === null;
  return r.sales === r.sources.reduce((n, s) => n + (s.sale ? s.amount : 0), 0) &&
    r.reversals === r.sources.reduce((n, s) => n + (s.cancel ? s.amount : 0), 0);
});

export default function FoodSales({ value, assisted }: { value: unknown; assisted?: unknown }) {
  const bot = sales.safeParse(value);
  const staff = sales.safeParse(assisted);
  const ids = (r: z.infer<typeof sales>) => [...r.review,
    ...r.sources.flatMap(s => [s.order, s.payment, ...(s.cancel ? [s.cancel] : [])])];
  if (bot.success && staff.success) {
    const automatic = new Set(ids(bot.data));
    if (ids(staff.data).some(id => automatic.has(id))) {
      return <p>Cần đối soát F&B vì có chứng từ trùng giữa hai nguồn.</p>;
    }
  }
  return <>
    {bot.success ? <Group r={bot.data} /> : <p>Chưa đối soát được doanh thu F&B do bot tạo.</p>}
    {staff.success && staff.data.sources.every(s => s.ticket && s.reply)
      ? <Group r={staff.data} assisted />
      : <p>Chưa đối soát được doanh thu F&B có AI hỗ trợ.</p>}
  </>;
}

function Group({ r, assisted }: { r: z.infer<typeof sales>; assisted?: boolean }) {
  return <section className="space-y-2 border-t border-white/10 py-3 text-sm">
    <h4 className="font-semibold">{assisted ? "Doanh thu F&B từ đơn nhân viên tạo có AI hỗ trợ" : "Doanh thu F&B từ đơn bot tạo"}</h4>
    {assisted && <p>Chỉ gồm đơn khách xác nhận gắn với phiếu chuyển từ AI cho nhân viên. Khoản thu này chưa chứng minh AI làm tăng doanh thu.</p>}
    <p>Tính theo ngày thu và ngày hủy, gồm cả đơn tạo trước đó. Loại đơn tặng.</p>
    {r.sales === null || r.reversals === null ? (
      <details>
        <summary>Chưa công bố tổng · {r.review.length} đơn cần đối soát</summary>
        {r.review.map((id) => <p key={id} className="break-all">{id}</p>)}
      </details>
    ) : <>
      <p>Đã thu · {r.sales.toLocaleString("vi-VN")} ₫</p>
      <p>Giảm trừ do hủy · {r.reversals.toLocaleString("vi-VN")} ₫</p>
      {r.priorPeriodReversals !== undefined && r.reversals > 0 &&
        <p className="pl-3 text-emerald-100/80">Trong đó, đơn thu kỳ trước · {r.priorPeriodReversals.toLocaleString("vi-VN")} ₫</p>}
      {r.afterCancellations !== undefined && <>
        <p className="font-semibold tabular-nums">Sau giảm trừ · {r.afterCancellations.toLocaleString("vi-VN")} ₫</p>
        {r.afterCancellations < 0 && <p className="text-amber-200">Hủy đơn thu từ kỳ trước có thể làm số sau giảm trừ âm.</p>}
      </>}
    </>}
    <p>Giảm trừ theo sổ F&B. Việc hoàn tiền cho khách cần chứng từ riêng.</p>
    {r.sources.length > 0 && <details>
      <summary>Đơn đã đối soát · {r.sources.length}</summary>
      <ul className="max-h-64 overflow-auto break-all">
        {r.sources.map((s) => <li key={s.order} className="py-2">
          <p>Đơn {s.order} · <span className="whitespace-nowrap tabular-nums">{s.amount.toLocaleString("vi-VN")} ₫</span></p>
          <p>{s.sale ? "Thu trong kỳ" : "Thu kỳ trước"} · {s.payment}</p>
          {assisted && <><p>Phiếu hỗ trợ · {s.ticket}</p><p>Phản hồi nhân viên · {s.reply}</p></>}
          {s.cancel && <p>Hủy trong kỳ · {s.cancel}</p>}
        </li>)}
      </ul>
    </details>}
  </section>;
}
