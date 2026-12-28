import { z } from "zod";

const stages = ["unknown", "pending", "queued", "suppressed"] as const;
const labels = {
  unknown: "Chưa rõ kết quả",
  pending: "Chờ biên nhận",
  queued: "Chờ gửi",
  suppressed: "Đã chặn",
};
const count = z.number().int().nonnegative().safe();
const schema = z.object({
  sources: z.record(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/), z.enum(stages)),
  counts: z.object({ total: count, unknown: count, pending: count, queued: count, suppressed: count }),
});

export default function ReplyDelivery({ value, unconfirmed }: {
  value: unknown;
  unconfirmed?: string[];
}) {
  const result = schema.safeParse(value);
  const missing = <p className="text-sm">Chưa đủ dữ liệu để phân loại tin bot lúc 06:00.</p>;
  if (!result.success || !unconfirmed) return missing;
  const { sources, counts } = result.data;
  if (counts.total !== unconfirmed.length || Object.keys(sources).length !== counts.total ||
    new Set(unconfirmed).size !== counts.total || unconfirmed.some(id => sources[id] === undefined)) return missing;
  const groups = stages.map(stage => ({ stage, ids: unconfirmed.filter(id => sources[id] === stage) }));
  if (groups.some(({ stage, ids }) => ids.length !== counts[stage])) return missing;

  return <section className="space-y-2 rounded-xl border border-white/10 p-3">
    <h3 className="font-semibold">Tin bot chưa xác nhận lúc 06:00 · {counts.total}</h3>
    <p className="text-sm">Chỉ tính tin vào hàng đợi trong ngày vận hành. Kiểm tra biên nhận trước khi gửi lại.</p>
    {groups.map(({ stage, ids }) => ids.length
      ? <details key={stage}>
        <summary className="cursor-pointer py-2">{labels[stage]} · {ids.length}</summary>
        <ul className="break-all font-mono text-sm">{ids.map(id => <li key={id}>{id}</li>)}</ul>
      </details>
      : <p key={stage}>{labels[stage]} · 0</p>)}
  </section>;
}
