import { percentage } from "../../../supabase/functions/telegram-player-assistant/ownerMetrics";
import { z } from "zod";

const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
export const invitationSchema = z.object({
  sent: events, unknown: events, confirmed: events, unresolved: events, rated: events,
}).refine(i => {
  const sent = new Set(i.sent);
  const decisions = [...i.confirmed, ...i.unresolved];
  return sent.size === i.sent.length && new Set(i.unknown).size === i.unknown.length &&
    i.unknown.every(id => !sent.has(id)) && new Set(decisions).size === decisions.length &&
    new Set(i.rated).size === i.rated.length && [...decisions, ...i.rated].every(id => sent.has(id));
});

export function Invitations({ value }: { value?: z.infer<typeof invitationSchema> }) {
  if (!value) return <p>Chưa có dữ liệu lời mời đánh giá.</p>;
  const { sent, unknown } = value;
  const confirmed = new Set(value.confirmed);
  const unresolved = new Set(value.unresolved);
  const rated = new Set(value.rated);
  const answered = confirmed.size + unresolved.size;
  const rate = (n: number) => n + "/" + sent.length + " · " +
    percentage(n, sent.length);
  return <section data-morning="invitations" aria-label="Phản hồi theo lời mời đánh giá" tabIndex={-1}
    className="space-y-2 border-t border-white/10 pt-3">
    <h3 className="font-semibold">Phản hồi theo lời mời đánh giá</h3>
    <p className="text-sm">Tính theo tin có nút đánh giá gửi thành công trong ngày và phản hồi trước 06:00 hôm sau. Một khách có thể nhận nhiều lời mời.</p>
    {sent.length ? <>
      <p>Trả lời câu hỏi giải quyết · {rate(answered)}</p>
      <p>Xác nhận đã giải quyết · {rate(confirmed.size)}</p>
      <p>Báo chưa giải quyết · {rate(unresolved.size)}</p>
      <p>Chưa trả lời về kết quả · {rate(sent.length - answered)}</p>
      <p>Đã chấm sao · {rate(rated.size)}</p>
    </> : <p>Chưa có lời mời đủ bằng chứng để tính tỷ lệ.</p>}
    <details>
      <summary className="cursor-pointer py-3">Đối chiếu {sent.length} lời mời · {unknown.length} tin thiếu bằng chứng</summary>
      <ul className="max-h-44 overflow-auto break-all text-xs">
        {sent.map(id => <li key={id}>{id} · {confirmed.has(id) ? "Đã giải quyết" :
          unresolved.has(id) ? "Chưa giải quyết" : "Chưa trả lời"}{rated.has(id) ? " · Đã chấm sao" : ""}</li>)}
        {unknown.map(id => <li key={id}>{id} · Chưa xác minh lời mời</li>)}
      </ul>
    </details>
  </section>;
}
