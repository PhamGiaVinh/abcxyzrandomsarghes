import { averageUsd } from "../../../supabase/functions/telegram-player-assistant/ownerMetrics";
import { z } from "zod";
export const names = {club:"Toàn CLB",concierge:"CSKH",staff:"Nhân viên",owner:"Chủ CLB",marketing:"Marketing"};
export function usd(value:bigint){
  const digits=value.toString().padStart(7,"0");
  return digits.slice(0,-6)+","+digits.slice(-6)+" USD";
}
const snapshot = z.object({
  currency: z.literal("USD"),
  unit: z.literal("micros"),
  links: z.record(z.string().uuid(), z.object({
    caseId: z.string().uuid(),
    event: z.string().regex(/^\d+:\d+$/),
  })).optional(),
  calls: z.array(z.object({
    request: z.string().uuid(),
    dept: z.enum(["concierge", "staff", "owner", "marketing"]),
    model: z.string().min(1).max(128),
    reserved: z.string().regex(/^[1-9]\d{0,15}$/),
    actual: z.string().regex(/^(0|[1-9]\d{0,15})$/).nullable(),
  })).refine(rows => new Set(rows.map(row => row.request)).size === rows.length),
});

export function SnapshotCosts({ value, closed = [], verified = {} }: {
  value: unknown;
  closed?: string[];
  verified?: Record<string, string>;
}) {
  const parsed = snapshot.safeParse(value);
  if (!parsed.success) return <p>Chi phí AI của bản này chưa có dữ liệu xác minh.</p>;
  const { calls, links } = parsed.data;
  const staffCases = new Set(closed);
  const eligible = Object.keys(verified).length;
  const matched = new Map<string, string | null>();
  for (const call of calls) {
    const link = links?.[call.request];
    if (call.dept !== "concierge" || !link || verified[link.caseId] !== link.event ||
      staffCases.has(link.caseId)) continue;
    // Multiple calls attributed to the same opening question are ambiguous.
    matched.set(link.caseId, matched.has(link.caseId) ? null : call.actual);
  }
  const amounts = [...matched.values()].filter((v): v is string => v !== null);
  const average = eligible && amounts.length === eligible &&
      new Set(Object.values(verified)).size === eligible
    ? averageUsd(amounts.reduce((sum, amount) => sum + BigInt(amount), 0n), eligible)
    : null;
  function attribution(request: string) {
    const link = links?.[request];
    if (!link) return "Chưa gắn phiếu";
    const label = verified[link.caseId] === link.event ? "Phiếu AI" :
      staffCases.has(link.caseId) ? "Phiếu nhân viên" : null;
    return label ? label + " · " + link.caseId + " · Sự kiện " + link.event : "Chưa gắn phiếu";
  }
  if (!calls.length) return <p>Chi phí AI · Chưa ghi nhận lượt gọi trong kỳ.</p>;
  const settled = calls.filter(row => row.actual !== null);
  const actual = settled.reduce((sum, row) => sum + BigInt(row.actual!), 0n);
  const held = calls.reduce((sum, row) => row.actual === null ? sum + BigInt(row.reserved) : sum, 0n);
  return <details className="rounded-xl bg-white/5 p-3">
    <summary className="cursor-pointer">Chi phí AI khi lập bản này · {settled.length}/{calls.length} lượt đã đối soát</summary>
    <p>Đã đối soát · {settled.length ? usd(actual) : "Chưa có dữ liệu"}</p>
    <p>Đang giữ · {usd(held)}</p>
    {eligible > 0 && <>
      <p>Đã đối soát {amounts.length}/{eligible} phiếu AI được khách xác nhận giải quyết.</p>
      <p>{average === null ? "Chưa đủ dữ liệu tính chi phí bình quân" :
        "Chi phí lượt gọi đầu tiên · " + average + "/phiếu AI"}</p>
      <p className="text-xs">Chỉ tính lượt gọi cho câu hỏi mở đầu. Không bao gồm các lượt sau hay chi phí nhân viên.</p>
    </>}
    <p>Ngày ghi nhận là ngày bắt đầu giữ ngân sách.</p>
    <ul className="break-all text-sm">
      {calls.map(row => <li key={row.request}>
        {names[row.dept]} · {row.model} · {row.actual === null
          ? "Đang giữ " + usd(BigInt(row.reserved))
          : "Đã đối soát " + usd(BigInt(row.actual))} · {row.request}
        {row.dept === "concierge" && <p>{attribution(row.request)}</p>}
      </li>)}
    </ul>
  </details>;
}