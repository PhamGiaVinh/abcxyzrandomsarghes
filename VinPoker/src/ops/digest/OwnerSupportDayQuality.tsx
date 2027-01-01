import { z } from "zod";
const count = z.number().int().nonnegative().safe();
const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
export const qualitySchema = z.record(z.enum(["vi","en","zh-CN","ja","ko","th"]), z.object({
    answers: count, offers: count, clarifications: count, resolved: count, unresolved: count,
    medianMs: count.nullable(), timed: count, events,
  }).refine(q => q.resolved + q.unresolved <= q.answers &&
    q.answers + q.offers + q.clarifications === q.events.length &&
    q.timed <= q.events.length && (q.timed === 0) === (q.medianMs === null)));

type Quality = z.infer<typeof qualitySchema>;
type Activity = { answers?: string[]; offers?: string[]; clarifications?: string[]; unconfirmed?: string[] };

export function qualityMatchesSources(quality?: Quality, activity?: Activity) {
  if (!quality) return true;
  if (!activity) return false;
  const rows = Object.values(quality);
  const all = rows.flatMap(q => q.events);
  const seen = new Set(activity.unconfirmed);
  if (new Set(all).size !== all.length) return false;
  return (["answers", "offers", "clarifications"] as const).every(key => {
    const ids = activity[key];
    if (!ids) return false;
    const source = new Set(ids);
    if (source.size !== ids.length || ids.some(id => seen.has(id))) return false;
    ids.forEach(id => seen.add(id));
    return rows.every(q => q.events.filter(id => source.has(id)).length === q[key]) &&
      rows.reduce((sum,q) => sum + q[key],0) === source.size;
  });
}

export function LanguageQuality({ quality }: { quality: Quality }) {
  return <section className="space-y-2 border-t border-white/10 pt-3">
    <h3 className="font-semibold">Chất lượng theo ngôn ngữ</h3>
    <p className="text-sm text-emerald-100/80">
      Chỉ tính tin Telegram đã nhận gửi trước 06:00. Kết quả do khách xác nhận
      cho câu trả lời trong ngày, tính đến lúc chốt.
    </p>
    {!Object.keys(quality).length && <p>Chưa có tin đủ điều kiện.</p>}
    {Object.entries(quality).map(([locale,q]) => (
      <details key={locale} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          {new Intl.DisplayNames("vi",{type:"language"}).of(locale)} · {q.answers} câu trả lời · {q.offers} đề nghị gặp nhân viên
        </summary>
        <p>Hỏi thêm thông tin · {q.clarifications}</p>
        <p>Đã giải quyết · {q.resolved} / Chưa giải quyết · {q.unresolved} / Chưa xác nhận · {q.answers-q.resolved-q.unresolved}</p>
        <p>Thời gian trung vị từ lúc xếp hàng đến khi gửi · {q.medianMs === null ? "Chưa có dữ liệu" : q.medianMs.toLocaleString("vi-VN")+" ms"} ({q.timed} tin)</p>
        <ul className="max-h-44 overflow-auto text-xs">{q.events.map(id => <li key={id}>{id}</li>)}</ul>
      </details>
    ))}
  </section>;
}
