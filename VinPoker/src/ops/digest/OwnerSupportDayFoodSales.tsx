import { z } from "zod";

const amount = z.number().int().nonnegative().safe();
const uuid = z.string().uuid();
const sales = z.object({
  sales: amount.nullable(),
  reversals: amount.nullable(),
  review: z.array(uuid),
  sources: z.array(z.object({
    order: uuid, payment: uuid, cancel: uuid.nullable(), amount, sale: z.boolean(),
  })),
}).refine((r) => {
  const orders = [...r.review, ...r.sources.map((s) => s.order)];
  const events = r.sources.flatMap((s) => s.cancel ? [s.payment, s.cancel] : [s.payment]);
  if (new Set(orders).size !== orders.length || new Set(events).size !== events.length ||
    r.sources.some((s) => !s.sale && !s.cancel)) return false;
  if (r.review.length) return r.sales === null && r.reversals === null;
  return r.sales === r.sources.reduce((n, s) => n + (s.sale ? s.amount : 0), 0) &&
    r.reversals === r.sources.reduce((n, s) => n + (s.cancel ? s.amount : 0), 0);
});

export default function FoodSales({ value }: { value: unknown }) {
  const result = sales.safeParse(value);
  if (!result.success) return <p>Chưa đối soát được doanh thu F&B do bot tạo.</p>;
  const r = result.data;
  return <section className="space-y-2 border-t border-white/10 py-3 text-sm">
    <h4 className="font-semibold">Doanh thu F&B từ đơn bot tạo</h4>
    <p>Tính theo ngày thu và ngày hủy, gồm cả đơn tạo trước đó. Loại đơn tặng.</p>
    {r.sales === null || r.reversals === null ? (
      <details>
        <summary>Chưa công bố tổng · {r.review.length} đơn cần đối soát</summary>
        {r.review.map((id) => <p key={id} className="break-all">{id}</p>)}
      </details>
    ) : <>
      <p>Đã thu · {r.sales.toLocaleString("vi-VN")} ₫</p>
      <p>Giảm trừ do hủy · {r.reversals.toLocaleString("vi-VN")} ₫</p>
    </>}
    <p>Giảm trừ theo sổ F&B. Việc hoàn tiền cho khách cần chứng từ riêng.</p>
    {r.sources.length > 0 && <details>
      <summary>Đơn đã đối soát · {r.sources.length}</summary>
      <ul className="max-h-64 overflow-auto break-all">
        {r.sources.map((s) => <li key={s.order} className="py-2">
          <p>Đơn {s.order} · {s.amount.toLocaleString("vi-VN")} ₫</p>
          <p>{s.sale ? "Thu trong kỳ" : "Thu kỳ trước"} · {s.payment}</p>
          {s.cancel && <p>Hủy trong kỳ · {s.cancel}</p>}
        </li>)}
      </ul>
    </details>}
  </section>;
}
