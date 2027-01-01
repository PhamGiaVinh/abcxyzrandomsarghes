import { z } from "zod";
import { usd } from "./OwnerSupportDaySnapshotCosts";

const charge = {
  request: z.string().uuid(),
  day: z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(s =>
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
  ).nullable(),
  state: z.enum(["used", "no_hold", "stopped", "pending"]),
  micros: z.string().regex(/^(0|[1-9]\d{0,15})$/).refine(s => Number.isSafeInteger(Number(s))).nullable(),
};
type Item = z.infer<typeof chargeSchema>;
const chargeSchema = z.object(charge);
const validCharge = (r: Item) =>
  (r.day === null) === (r.state === "no_hold") &&
  (r.micros === null) === (r.state === "pending") &&
  (r.state === "used" || r.state === "pending" || r.micros === "0");
const evidence = z.record(z.string().uuid(), chargeSchema.extend({source:z.string()}).refine(validCharge));
const labels = {
  used: "Đã gọi model", stopped: "Dừng trước khi gọi", no_hold: "Không giữ ngân sách", pending: "Chờ đối soát",
};

function mean(rows: Item[], denominator = rows.length) {
  if (!rows.length) return "Không áp dụng";
  if (rows.some(r => r.micros === null)) return "Chờ đối soát";
  const total = rows.reduce((sum, row) => sum + BigInt(row.micros!), 0n);
  const n = BigInt(denominator);
  return usd((total + n / 2n) / n);
}

const eventKey = z.string().regex(/^[1-9]\d{0,15}:\d{1,16}$/);
const turns = z.record(eventKey, z.object({
  case: z.string().uuid(), parent: eventKey, ...charge,
}).refine(validCharge));

const chatEvidence = z.object({
  turns: z.number().int().nonnegative().safe(),
  roots: z.record(z.string().uuid(), z.string().uuid()),
}).strict();

function ChatCosts({ value, openings, turnsByCase }: {
  value: unknown; openings: z.infer<typeof evidence>; turnsByCase?: z.infer<typeof turns>;
}) {
  const parsed = chatEvidence.safeParse(value);
  if (!parsed.success || parsed.data.turns !== Object.keys(turnsByCase ?? {}).length) return null;
  const { roots } = parsed.data;
  const ids = Object.keys(openings);
  if (!ids.length || Object.keys(roots).length !== ids.length) return null;
  const chats = new Map<string, { cases: string[]; charges: Item[] }>();
  for (const id of ids) {
    const root = roots[id];
    if (!openings[root] || roots[root] !== root || !eventKey.safeParse(openings[id].source).success ||
        openings[id].source.split(":")[0] !== openings[root].source.split(":")[0]) return null;
    const group = chats.get(root) ?? { cases: [], charges: [] };
    group.cases.push(id);
    group.charges.push(openings[id]);
    chats.set(root, group);
  }
  for (const turn of Object.values(turnsByCase ?? {})) chats.get(roots[turn.case])!.charges.push(turn);
  return <section aria-label="Chi phí theo hội thoại Telegram" className="mt-2 space-y-1 border-t border-white/10 pt-3">
    <h4 className="font-semibold">Bình quân trên {chats.size} hội thoại Telegram · {mean([...Object.values(openings), ...Object.values(turnsByCase ?? {})], chats.size)}</h4>
    <p className="text-xs text-white/75">Mỗi cuộc trò chuyện riêng với một bot được tính một lần trong ngày. Chỉ gồm yêu cầu mở trong kỳ và lượt hỏi tiếp đã liên kết trước 06:00.</p>
    <details>
      <summary className="cursor-pointer py-2">Đối chiếu theo hội thoại · {ids.length} yêu cầu</summary>
      <ul className="max-h-72 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
        {Array.from(chats, ([root, group], i) => <li key={root} className="py-2">
          <p>Hội thoại {i+1} · {group.cases.length} yêu cầu · {mean(group.charges, 1)}</p>
          {group.cases.map(id => <p key={id} className="text-xs">Yêu cầu · {id}</p>)}
        </li>)}
      </ul>
    </details>
  </section>;
}

function DirectCosts({ value, openings, verified, chatDay }: {
  chatDay?: unknown;
  value: unknown; openings: z.infer<typeof evidence>; verified: Set<string>;
}) {
  if (value === undefined) return <ChatCosts value={chatDay} openings={openings} />;
  const parsed = turns.safeParse(value);
  const missing = <p>Lượt hỏi tiếp · Cần đối soát</p>;
  if (!parsed.success) return missing;
  const entries = Object.entries(parsed.data);
  if (!entries.length) return missing;
  const rows = Object.values(openings);
  const receipts = new Set(rows.map(row => row.request));
  const roots = new Set(rows.map(row => row.source));
  const children = new Map<string, string[]>();
  for (const [key, turn] of entries) {
    if (!openings[turn.case] || roots.has(key) || receipts.has(turn.request) ||
        key.split(":")[0] !== turn.parent.split(":")[0]) return missing;
    receipts.add(turn.request);
    const list = children.get(turn.parent) ?? [];
    list.push(key);
    children.set(turn.parent, list);
  }
  // Walk out from each opening. Disconnected cycles and orphan subtrees
  // cannot contribute, even if every individual parent ID exists.
  const groups = new Map<string, string[]>();
  let seen = 0;
  for (const [id, opening] of Object.entries(openings)) {
    const queue = [...(children.get(opening.source) ?? [])];
    if (!queue.length) continue;
    for (const key of queue) {
      if (parsed.data[key].case !== id) return missing;
      seen++;
      for (const child of children.get(key) ?? []) queue.push(child);
    }
    groups.set(id, queue);
  }
  if (seen !== entries.length) return missing;
  const combined = [...rows, ...Object.values(parsed.data)];
  const confirmed: Item[] = [];
  let without = 0, unknown = false;
  for (const [id, opening] of Object.entries(openings)) {
    const thread = [opening, ...(groups.get(id) ?? []).map(key => parsed.data[key])];
    if (verified.has(id)) for (const turn of thread) confirmed.push(turn);
    // A used turn establishes usage even if a later charge is still pending.
    if (thread.some(turn => turn.state === "used")) continue;
    if (thread.some(turn => turn.state === "pending")) unknown = true;
    else without++;
  }
  const share = (without / rows.length).toLocaleString("vi-VN", { style: "percent", maximumFractionDigits: 1 });
  return <section aria-label="Chi phí gồm lượt hỏi tiếp" className="mt-2 space-y-1 border-t border-white/10 pt-3">
    <ChatCosts value={chatDay} openings={openings} turnsByCase={parsed.data} />
    <h4 className="font-semibold">Tính cả lượt hỏi tiếp</h4>
    <p>{seen} lượt hỏi tiếp · {groups.size} yêu cầu</p>
    <p>Bình quân trên {rows.length} yêu cầu · {mean(combined, rows.length)}</p>
    <p>Bình quân trên {verified.size} yêu cầu khách xác nhận AI đã giải quyết · {mean(confirmed, verified.size)}</p>
    <p>{unknown ? "Tỷ lệ yêu cầu không gọi model · Chờ đối soát" :
      "Không gọi model trong cả yêu cầu · " + without + "/" + rows.length + " (" + share + ")"}</p>
    <p className="text-xs text-white/75">Chỉ cộng lượt trả lời trực tiếp cùng nguồn đã liên kết trước 06:00. Mỗi yêu cầu được tính một lần.</p>
    <details>
      <summary className="cursor-pointer py-2">Xem các lượt hỏi tiếp</summary>
      <ul className="max-h-80 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
        {Array.from(groups, ([id, keys]) => <li key={id} className="space-y-1 py-2">
          <p className="font-medium">Cả yêu cầu · {mean([openings[id], ...keys.map(k => parsed.data[k])], 1)}</p>
          {verified.has(id) && <p>Khách xác nhận AI đã giải quyết</p>}
          <p className="text-xs">Mã yêu cầu · {id}</p>
          <p>Mở đầu · {openings[id].source}</p>
          {keys.map(key => {
            const item = parsed.data[key];
            return <div key={key} className="space-y-1 border-l-2 border-emerald-300/40 pl-2 text-xs">
              <p>{key} · Trả lời {item.parent}</p>
              <p>{labels[item.state]}{item.micros !== null && " · " + usd(BigInt(item.micros))}</p>
              {item.day && <>
                <p>Ngày giữ ngân sách · {item.day}</p>
                <p>Mã đối soát · {item.request}</p>
              </>}
            </div>;
          })}
        </li>)}
      </ul>
    </details>
  </section>;
}

export default function IntakeCosts({ value, cases, resolved, direct, chatDay }: {
  chatDay?: unknown;
  direct?: unknown;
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
  const verified = new Set(ids.filter(id => cases[id].outcome === "verified"));
  const without = rows.filter(r => r.state === "no_hold" || r.state === "stopped").length;
  const pending = rows.filter(r => r.state === "pending").length;
  const share = (without / rows.length).toLocaleString("vi-VN", { style: "percent", maximumFractionDigits: 1 });
  const confirmed = mean(Array.from(verified, id => byCase[id]));
  return <section data-morning="model-costs" tabIndex={-1} aria-label="Chi phí câu hỏi mở đầu" className="scroll-mt-24 my-3 space-y-1 rounded-lg bg-white/5 p-3 text-sm tabular-nums">
    <h4 className="font-semibold">Chi phí câu hỏi mở đầu</h4>
    <p>Không ghi nhận gọi model · {without}/{rows.length} ({share})</p>
    {pending > 0 && <p>Chưa rõ · {pending}/{rows.length}</p>}
    <p>Mỗi yêu cầu · {mean(rows)}</p>
    <p>Khách xác nhận AI đã giải quyết · {confirmed}{confirmed.endsWith(" USD") ? "/yêu cầu" : ""}</p>
    <details>
      <summary className="cursor-pointer py-2">Đối chiếu {rows.length} yêu cầu · {verified.size} có xác nhận</summary>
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
    <DirectCosts chatDay={chatDay} value={direct} openings={byCase} verified={verified} />
  </section>;
}
