import { z } from "zod";
import { department, departments, instant } from "./OwnerSupportDayQueue";

const stamp = z.string().datetime({offset:true});
const count = z.number().int().safe().nonnegative();
const schema = z.object({
  counts: z.record(department, z.object({late:count,within:count,unrated:count,replied:count})),
  cases: z.array(z.object({
    id:z.string().uuid(), dept:department, opened:stamp, due:stamp.nullable(),
    revision:z.number().int().positive().nullable(), reply:z.string().uuid().nullable(), at:stamp.nullable(),
  })),
});
const labels = {late:"Quá hạn",within:"Còn hạn",unrated:"Chưa có hạn",replied:"Đã phản hồi"};
const statuses = ["late","within","unrated","replied"] as const;
type Ticket = z.infer<typeof schema>["cases"][number];
function status(row: Ticket, end: number) {
  if (row.reply) return "replied";
  if (!row.due) return "unrated";
  return instant(row.due) < end ? "late" : "within";
}

export function readSlaAtClose({value,tickets,end,zone}:{
  value:unknown; tickets:string[]; end:string; zone:string;
}) {
  const missing: null = null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) return missing;
  const {counts,cases} = parsed.data;
  const cutoff = instant(end);
  const expected = new Set(tickets);
  const replies = new Set<string>();
  const groups = new Map<Ticket["dept"],Ticket[]>();
  if (expected.size !== tickets.length || !Number.isFinite(cutoff)) return missing;
  for (const row of cases) {
    const opened = instant(row.opened);
    if (!expected.delete(row.id) || !(opened < cutoff) ||
      (row.due && (!row.revision || !(instant(row.due) >= opened))) ||
      (row.reply === null) !== (row.at === null) ||
      (row.at && !(instant(row.at) >= opened && instant(row.at) < cutoff))) return missing;
    if (row.reply) {
      if (replies.has(row.reply)) return missing;
      replies.add(row.reply);
    }
    const group = groups.get(row.dept) ?? [];
    group.push(row);
    groups.set(row.dept,group);
  }
  if (expected.size || groups.size !== Object.keys(counts).length) return missing;
  for (const [dept,rows] of groups) {
    if (statuses.some(key => counts[dept]?.[key] !== rows.filter(r => status(r,cutoff) === key).length)) return missing;
  }
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("vi-VN",{dateStyle:"short",timeStyle:"medium",timeZone:zone});
  } catch { return missing; }
  const byTicket = new Map(cases.map(row => {
    const state = status(row,cutoff);
    return [row.id,{late:state==="late",label:departments[row.dept]+" · "+labels[state],
      deadline:row.due ? clock.format(Date.parse(row.due)) : null}] as const;
  }));
  return { byTicket, counts, groups, clock, cutoff };
}

export default function SlaAtClose({snapshot}:{snapshot:ReturnType<typeof readSlaAtClose>}) {
  if (!snapshot) return <p>Chưa đủ dữ liệu hạn phản hồi lúc 06:00.</p>;
  const {groups,counts,clock,cutoff}=snapshot;
  if (!groups.size) return <p>Không có phiếu nhân viên còn mở lúc 06:00.</p>;
  return <section className="space-y-2 border-t border-white/10 py-3">
    <h3 className="font-semibold">Hạn phản hồi lúc 06:00</h3>
    <p className="text-sm">Chỉ tính phiếu nhân viên còn mở khi chốt ngày. Hạn theo lịch áp dụng lúc mở phiếu.
      Xem danh sách hiện tại trước khi phân công.</p>
    {[...groups].sort(([a],[b]) => counts[b]!.late-counts[a]!.late).map(([dept,rows]) => {
      const c = counts[dept]!;
      return <details key={dept}>
        <summary className="cursor-pointer py-2">{departments[dept]} · {c.late} quá hạn · {rows.length-c.replied} chờ phản hồi</summary>
        <p className="text-sm">Còn hạn · {c.within} · Chưa có hạn · {c.unrated} · Đã phản hồi · {c.replied}</p>
        <ul className="max-h-64 overflow-auto break-words text-sm">
          {rows.map(row => <li key={row.id} className="py-2">
            <strong>{labels[status(row,cutoff)]}</strong> · Mở {clock.format(Date.parse(row.opened))}
            <p className="break-all">Phiếu {row.id}</p>
            {row.revision && <p>Chính sách {row.revision}{row.due && " · Hạn " + clock.format(Date.parse(row.due))}</p>}
            {row.at && <p className="break-all">Phản hồi {clock.format(Date.parse(row.at))} · Mã gửi {row.reply}</p>}
          </li>)}
        </ul>
      </details>;
    })}
  </section>;
}
