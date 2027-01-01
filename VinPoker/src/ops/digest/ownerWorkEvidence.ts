import { z } from "zod";
export const kinds = {
  faq: "Hỏi đáp",
  registration: "Đăng ký",
  room: "Phòng",
  ride: "Xe",
  food: "Ẩm thực",
  other: "Khác",
};
export const locales = ["vi", "en", "zh-CN", "ja", "ko", "th"] as const;
export const levels = ["Đơn giản", "Trung bình", "Phức tạp"];
export const uuid = z.string().uuid();
const seconds = z.number().int().nonnegative().max(2147483647);
const kind = z.enum(["faq", "registration", "room", "ride", "food", "other"]);
const row = z.object({
  id: uuid,
  previous: uuid.optional(),
  locale: z.enum(locales),
  kind: kind.nullable(),
  complexity: z.number().int().min(1).max(3).nullable(),
  handling: seconds.nullable(),
  rework: seconds.nullable(),
  n: z.number().int().positive().nullable(),
  samples: z.array(uuid).nullable(),
  median: z.number().min(1).max(2147483647).nullable(),
  saved: z.number().nullable(),
}).refine((c) => {
  if (
    [c.complexity, c.handling, c.rework].some((v) =>
      (v === null) !== (c.kind === null)
    )
  ) return false;
  if (c.samples === null) {
    return c.n === null && c.median === null && c.saved === null;
  }
  return c.n === c.samples.length && new Set(c.samples).size === c.n &&
    // The median of integer seconds is integral for odd counts.
    c.median !== null && Number.isInteger(c.median * (c.n % 2 ? 1 : 2)) &&
    c.handling !== null && c.rework !== null &&
    c.saved === (c.previous ? 0 : c.median) - c.handling - c.rework;
});
export const schema = z.object({
  club: z.string(),
  day: z.string(),
  revision: seconds,
  from: z.string(),
  until: z.string(),
  cases: z.array(row),
  // Legacy receipts only carry sample IDs. Require full coverage when present.
  sampleEvidence: z.record(uuid, z.object({
    day: z.string().date(),
    seconds: seconds.min(1),
    kind,
    locale: z.enum(locales),
    complexity: z.number().int().min(1).max(3),
  })).optional(),
  savedSeconds: z.number().nullable(),
});
export type Props = { club: string; day: string; revision: number; ids: string[]; verified?: Record<string,string> };
export function shift(day: string, days: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function verifyWork(data:unknown, {club,day,revision,ids,verified}:Props, start:string, end:string) {
  const r = schema.parse(data);
  // assistant_compute_work joins every case to one reference set per group.
  const references = new Map<string, string>();
  const owners = new Map<string, string>();
  const prior = new Map<string,string>();
  for (const c of r.cases) {
    if (!c.previous) continue;
    if (verified?.[c.id] || verified?.[c.previous] || prior.has(c.previous)) throw Error();
    prior.set(c.previous,c.id);
  }
  // Each chain must start outside the set of follow-up tickets.
  const children = new Set(prior.values());
  for (const root of prior.keys()) {
    if (children.has(root)) continue;
    let ticket = root;
    while (prior.has(ticket)) {
      const next = prior.get(ticket)!;
      prior.delete(ticket);
      ticket = next;
    }
  }
  if (prior.size) throw Error();
  for (const c of r.cases) {
    if (c.kind === null) continue;
    const group = JSON.stringify([c.kind, c.locale, c.complexity]);
    const signature = JSON.stringify([c.median, c.samples?.slice().sort()]);
    if (references.has(group) && references.get(group) !== signature) throw Error();
    if (r.sampleEvidence && c.samples && !references.has(group)) {
      const durations = c.samples.map(id => {
        const sample = r.sampleEvidence![id];
        if (!sample || sample.day < start || sample.day > end ||
          sample.kind !== c.kind || sample.locale !== c.locale ||
          sample.complexity !== c.complexity) throw Error();
        return sample.seconds;
      }).sort((a,b) => a-b);
      const mid = Math.floor(durations.length / 2);
      if ((durations[mid] + durations[durations.length - 1 - mid]) / 2 !== c.median) throw Error();
    }
    references.set(group, signature);
    for (const sample of c.samples ?? []) {
      if (owners.has(sample) && owners.get(sample) !== group) throw Error();
      owners.set(sample, group);
    }
  }
  const keys = new Set(r.cases.map((c) => c.id));
  const total = r.cases.length && r.cases.every((c) => c.saved !== null)
    ? r.cases.reduce((s, c) => s + c.saved!, 0)
    : null;
  if (
    r.club !== club || r.day !== day || r.revision !== revision ||
    r.from !== start || r.until !== end ||
    keys.size !== r.cases.length || keys.size !== ids.length || new Set(ids).size !== ids.length ||
    ids.some((id) => !keys.has(id)) ||
    (r.sampleEvidence && Object.keys(r.sampleEvidence).length !== owners.size) ||
    r.savedSeconds !== total
  ) throw Error();
  return r;
}

export function effortLabel(seconds: number | null) {
  if (seconds === null) return "Chưa đủ số đo để ước tính";
  if (seconds === 0) return "Không chênh lệch thời gian";
  return (seconds < 0 ? "Tốn thêm " : "Tiết kiệm ") +
    Math.abs(seconds).toLocaleString("vi-VN") + " giây";
}
