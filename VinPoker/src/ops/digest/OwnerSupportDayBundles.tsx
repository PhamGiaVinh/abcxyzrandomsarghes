import { z } from "zod";

const groups = [
  ["partial", "PARTIALLY_CONFIRMED", "Thành công một phần"],
  ["review", "NEEDS_REVIEW", "Cần nhân viên kiểm tra"],
  ["confirmed", "CONFIRMED", "Đủ dịch vụ"],
  ["expired", "EXPIRED", "Hết hạn"],
  ["cancelled", "CANCELLED", "Đã hủy"],
] as const;
const id = z.string().uuid().regex(/^[a-f0-9-]+$/);
const count = z.number().int().nonnegative().safe();
const schema = z.object({
  counts: z.object({partial:count, review:count, confirmed:count, expired:count, cancelled:count, undated:count}),
  sources: z.record(id, z.object({
    status:z.enum(["PARTIALLY_CONFIRMED","NEEDS_REVIEW","CONFIRMED","EXPIRED","CANCELLED"]),
    at:z.string().datetime({offset:true}),
  })),
  undatedSources:z.array(id),
});

export default function Bundles({value,start,end,zone}:{
  value:unknown; start:string; end:string; zone:string;
}) {
  if (value === undefined) return null;
  const invalid = <p role="status">Chưa đối soát được hành trình kết hợp</p>;
  const parsed = schema.safeParse(value);
  if (!parsed.success) return invalid;
  const {counts,sources,undatedSources} = parsed.data;
  const rows = Object.entries(sources);
  const lo = Date.parse(start), hi = Date.parse(end);
  if (counts.undated !== undatedSources.length ||
    new Set([...Object.keys(sources), ...undatedSources]).size !== rows.length + undatedSources.length ||
    rows.some(([,r]) => !(lo <= Date.parse(r.at) && Date.parse(r.at) < hi))) return invalid;
  const sections = groups.map(([key,status,label]) => ({
    key,label, items:rows.filter(([,r]) => r.status === status),
  }));
  if (sections.some(s => s.items.length !== counts[s.key])) return invalid;
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("vi-VN", {timeZone:zone,dateStyle:"short",timeStyle:"medium"});
  } catch { return invalid; }
  return <section aria-label="Hành trình kết hợp">
    <h3 className="pt-3 font-semibold">Hành trình kết hợp</h3>
    <p className="text-xs">Mỗi hành trình tính một lần, dù có nhiều đơn dịch vụ. Giờ theo {zone}.</p>
    {sections.map(({key,label,items}) => <details key={key} className="border-t border-white/10">
      <summary className="cursor-pointer py-3">
        <strong className="float-right pl-2 tabular-nums">{counts[key]}</strong>
        <span>{label}</span>
      </summary>
      {items.length ? <ul className="max-h-44 overflow-auto break-all text-xs">
        {items.map(([ref,r]) => <li key={ref} className="py-1">
          <time dateTime={r.at}>{clock.format(Date.parse(r.at))}</time><br />{ref}
        </li>)}
      </ul> : <p className="text-xs">Không có hành trình trong nhóm này.</p>}
    </details>)}
    {counts.undated > 0 && <details className="border-t border-white/10">
      <summary className="cursor-pointer py-3">Chưa phân bổ theo ngày · {counts.undated}</summary>
      <p className="text-xs">Toàn CLB, thiếu thời điểm xử lý. Chưa tính vào số liệu trong ngày.</p>
      <ul className="max-h-44 overflow-auto break-all text-xs">
        {undatedSources.map(ref => <li key={ref}>{ref}</li>)}
      </ul>
    </details>}
  </section>;
}
