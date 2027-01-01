import { z } from "zod";
const elapsed = z.number().finite().nonnegative().nullable();
const fields = ["take", "reply", "close"] as const;
const labels = {
  take: "Đến khi nhân viên nhận phiếu",
  reply: "Đến phản hồi đầu có biên nhận",
  close: "Đến khi đóng phiếu",
};
export const timingSchema = z.object({
  take: elapsed,
  reply: elapsed,
  close: elapsed,
  cases: z.array(
    z.object({
      id: z.string().uuid(),
      opened: z.boolean(),
      closed: z.boolean(),
      take_id: z.string().regex(/^\d+$/).nullable(),
      request_id: z.string().uuid().nullable(),
      take_seconds: elapsed,
      reply_seconds: elapsed,
      close_seconds: elapsed,
    }).refine((c) =>
      (c.opened || c.closed) &&
      (c.take_id === null) === (c.take_seconds === null) &&
      (c.request_id === null) === (c.reply_seconds === null) &&
      (c.opened || (c.take_seconds === null && c.reply_seconds === null)) &&
      (c.closed || c.close_seconds === null)
    ),
  ),
}).refine((t) =>
  new Set(t.cases.map((c) => c.id)).size === t.cases.length &&
  (["take_id", "request_id"] as const).every(key => {
    const refs = t.cases.map(c => c[key]).filter(id => id !== null);
    return new Set(refs).size === refs.length;
  }) &&
  fields.every((k) => {
    const values = t.cases.map((c) => c[`${k}_seconds` as const]).filter((
      v,
    ): v is number => v !== null).sort((a, b) => a - b);
    if (!values.length) return t[k] === null;
    const mid = Math.floor(values.length / 2);
    const median = (values[mid] + values[Math.floor((values.length - 1) / 2)]) /
      2;
    return t[k] !== null && Math.abs(t[k] - median) <= 0.000501;
  })
);

export function timingMatchesSources(report: {
  timing?: z.infer<typeof timingSchema>;
  sources?: { opened?: string[]; closed?: string[] };
  closedForRelink?: string[];
}) {
  if (!report.timing) return true;
  if (!report.sources?.opened || !report.sources.closed) return false;
  const removed = new Set(report.closedForRelink);
  const opened = new Set(report.sources.opened.filter(id => !removed.has(id)));
  const closed = new Set(report.sources.closed.filter(id => !removed.has(id)));
  return report.timing.cases.length === new Set([...opened, ...closed]).size &&
    report.timing.cases.every(c => opened.has(c.id) === c.opened && closed.has(c.id) === c.closed);
}

function format(s: number | null) {
  if (s === null) return "Chưa có dữ liệu";
  return (s >= 3600 ? Math.floor(s / 3600) + " giờ " : "") +
    (s >= 60 ? Math.floor(s % 3600 / 60) + " phút " : "") +
    (s % 60).toLocaleString("vi-VN", { maximumFractionDigits: 3 }) + " giây";
}
export function Timing({ value }: { value: z.infer<typeof timingSchema> }) {
  return (
    <section className="space-y-2 border-t border-white/10 pt-3">
      <h3 className="font-semibold">Thời gian sau bàn giao</h3>
      <p className="text-sm">
        Trung vị tính từ khi mở phiếu. Hai dòng đầu theo phiếu mở trong ngày,
        dòng cuối theo phiếu đóng trong ngày. Loại phiếu đóng do đổi liên kết.
      </p>
      {fields.map((k) => {
        const group = value.cases.filter((c) =>
          k === "close" ? c.closed : c.opened
        );
        const key = `${k}_seconds` as const;
        return (
          <details key={k}>
            <summary className="cursor-pointer py-2">
              {labels[k]} · {format(value[k])} ·{" "}
              {group.filter((c) => c[key] !== null).length}/{group.length}{" "}
              phiếu có số đo
            </summary>
            <ul className="max-h-44 overflow-auto break-all text-xs">
              {group.map((c) => (
                <li key={c.id}>
                  {c.id} · {format(c[key])}
                  {k === "take" && c.take_id && " · Sự kiện " + c.take_id}
                  {k === "reply" && c.request_id && " · Mã gửi " + c.request_id}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
