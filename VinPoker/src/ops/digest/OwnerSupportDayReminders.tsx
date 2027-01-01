import { z } from "zod";

const states = ["accepted","suppressed","unknown","pending"] as const;
const labels = {
  accepted:"Telegram đã nhận", suppressed:"Đã chặn gửi",
  unknown:"Chưa rõ kết quả", pending:"Đang xử lý lúc chốt",
};
const receipts = z.array(z.object({
  id:z.string().uuid(), state:z.enum(states), at:z.string().datetime({offset:true}),
}).strict());

export default function Reminders({value,start,end,zone}:{value:unknown;start:string;end:string;zone:string}) {
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("vi-VN", {timeZone:zone,dateStyle:"short",timeStyle:"medium"});
  } catch {
    return <p className="text-sm">Chưa xác định được múi giờ lời nhắc.</p>;
  }
  const parsed = receipts.safeParse(value);
  const lo = Date.parse(start), hi = Date.parse(end);
  if (!parsed.success || !(hi > lo) ||
      new Set(parsed.data.map(row => row.id)).size !== parsed.data.length ||
      parsed.data.some(row => !(Date.parse(row.at) < hi &&
        (row.state === "pending" || Date.parse(row.at) >= lo)))) {
    return <p className="text-sm">Chưa đủ dữ liệu lời nhắc lịch giải.</p>;
  }
  return <section className="space-y-2 rounded-xl border border-white/10 p-3">
    <h3 className="font-semibold">Lời nhắc lịch giải</h3>
    <p className="text-sm">Ba nhóm đầu tính theo kết quả trong ngày. Telegram nhận tin chưa có nghĩa khách đã đọc.
      Nhóm đang xử lý gồm cả việc từ hôm trước. Kiểm tra biên nhận trước khi gửi lại.</p>
    {states.map(state => {
      const rows = parsed.data.filter(row => row.state === state);
      return rows.length ? <details key={state}>
        <summary className="cursor-pointer py-2">{labels[state]} · {rows.length}</summary>
        <ul className="break-all font-mono text-sm">{rows.map(row =>
          <li key={row.id} className="py-1">
            <time className="block font-sans" dateTime={row.at}>
              {state === "pending" ? "Bắt đầu" : "Kết quả"} · {clock.format(Date.parse(row.at))}
            </time>
            <span>{row.id}</span>
          </li>)}</ul>
      </details> : <p key={state}>{labels[state]} · 0</p>;
    })}
  </section>;
}
