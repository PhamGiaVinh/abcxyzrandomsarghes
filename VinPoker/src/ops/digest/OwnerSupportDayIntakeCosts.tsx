import { z } from "zod";
import { usd } from "./OwnerSupportDaySnapshotCosts";

const evidence = z.record(z.string().uuid(), z.object({
  source: z.string(),
  request: z.string().uuid(),
  day: z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(s =>
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
  ).nullable(),
  state: z.enum(["used", "no_hold", "stopped", "pending"]),
  micros: z.string().regex(/^(0|[1-9]\d{0,15})$/).refine(s => Number.isSafeInteger(Number(s))).nullable(),
}).refine(r =>
  (r.day === null) === (r.state === "no_hold") &&
  (r.micros === null) === (r.state === "pending") &&
  (r.state === "used" || r.state === "pending" || r.micros === "0")
));
type Item = z.infer<typeof evidence>[string];
const labels = {
  used: "Đã gọi model", stopped: "Dừng trước khi gọi", no_hold: "Không giữ ngân sách", pending: "Chờ đối soát",
};

function mean(rows: Item[]) {
  if (!rows.length) return "Không áp dụng";
  if (rows.some(r => r.micros === null)) return "Chờ đối soát";
  const total = rows.reduce((sum, row) => sum + BigInt(row.micros!), 0n);
  const n = BigInt(rows.length);
  return usd((total + n / 2n) / n);
}

export default function IntakeCosts({ value, cases, resolved }: {
  value: unknown;
  cases: Record<string, {source?: string; outcome?: string}>;
  resolved: string[] | undefined;
}) {
  if (value === undefined) return null;
  const parsed = evidence.safeParse(value);
  const ids = Object.keys(cases);
  const votes = new Set(resolved);
  const missing = <p>Chi phí câu hỏi mở đầu · Chưa đủ dữ liệu</p>;
  if (!parsed.success || !ids.length || Object.keys(parsed.data).length !== ids.length) return missing;
  const byCase = parsed.data;
  if (ids.some(id => byCase[id]?.source !== cases[id].source ||
      (cases[id].outcome === "verified" && !votes.has(cases[id].source))) ||
      new Set(ids.map(id => byCase[id].request)).size !== ids.length) return missing;
  const rows = ids.map(id => byCase[id]);
  const verified = ids.filter(id => cases[id].outcome === "verified").map(id => byCase[id]);
  const without = rows.filter(r => r.state === "no_hold" || r.state === "stopped").length;
  const pending = rows.filter(r => r.state === "pending").length;
  const share = (without / rows.length).toLocaleString("vi-VN", { style: "percent", maximumFractionDigits: 1 });
  const confirmed = mean(verified);
  return <section aria-label="Chi phí câu hỏi mở đầu" className="my-3 space-y-1 rounded-lg bg-white/5 p-3 text-sm tabular-nums">
    <h4 className="font-semibold">Chi phí câu hỏi mở đầu</h4>
    <p>Không ghi nhận gọi model · {without}/{rows.length} ({share})</p>
    {pending > 0 && <p>Chưa rõ · {pending}/{rows.length}</p>}
    <p>Mỗi yêu cầu · {mean(rows)}</p>
    <p>Khách xác nhận AI đã giải quyết · {confirmed}{confirmed.endsWith(" USD") ? "/yêu cầu" : ""}</p>
    <details>
      <summary className="cursor-pointer py-2">Đối chiếu {rows.length} yêu cầu · {verified.length} có xác nhận</summary>
      <p className="text-xs text-white/75">Chỉ tính câu hỏi đầu tiên. Ngày giữ ngân sách có thể khác ngày mở yêu cầu.</p>
      <ul className="max-h-80 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
        {ids.map(id => {
          const item = byCase[id];
          return <li key={id} className="space-y-1 py-3">
            <p className="font-medium">{labels[item.state]}{item.micros !== null && " · " + usd(BigInt(item.micros))}</p>
            <p>Nguồn {item.source}{cases[id].outcome === "verified" && " · Khách đã xác nhận"}</p>
            <p className="text-xs">Yêu cầu · {id}</p>
            {item.day && <>
              <p className="text-xs">Ngày giữ ngân sách · {item.day}</p>
              <p className="text-xs">Mã đối soát · {item.request}</p>
            </>}
          </li>;
        })}
      </ul>
    </details>
  </section>;
}
