import { percentage } from "../../../supabase/functions/telegram-player-assistant/ownerMetrics";
import { useState } from "react";
import { z } from "zod";

const ids = z.array(z.string().uuid());
const stamp = z.string().datetime({ offset: true });
const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
export const feedbackSchema = z.object({
    resolved: events,
    unresolved: events,
    ratings: z.record(events.element, z.number().int().min(1).max(5)),
    csat: z.number().min(1).max(5).nullable(),
  }).refine((f) => {
    const votes = [...f.resolved, ...f.unresolved],
      stars = Object.values(f.ratings);
    if (new Set(votes).size !== votes.length) return false;
    if (!stars.length) return f.csat === null;
    return f.csat !== null &&
      Math.round(100 * stars.reduce((a, b) => a + b, 0) / stars.length) /
            100 === f.csat;
  });

export function CustomerRatings({ feedback }: { feedback?: z.infer<typeof feedbackSchema> }) {
  if (!feedback) return <p>Chưa có dữ liệu phản hồi.</p>;
  if (feedback.csat === null) return <p>Chưa có điểm hài lòng</p>;
  const ratings = Object.entries(feedback.ratings);
  const resolved = new Set(feedback.resolved);
  const unresolved = new Set(feedback.unresolved);
  return <section data-morning="ratings" tabIndex={-1} aria-label="Điểm hài lòng của khách" className="scroll-mt-24 space-y-1">
    <p>CSAT {feedback.csat.toLocaleString("vi-VN")}/5 · {ratings.length} lượt chấm</p>
    <p className="text-sm">Theo ngày khách chấm sao. Trạng thái giải quyết lấy từ phản hồi riêng trong ngày.</p>
    {[1, 2, 3, 4, 5].map(stars => {
      const group = ratings.filter(([, value]) => value === stars);
      if (!group.length) return null;
      return <details key={stars}>
        <summary className="cursor-pointer py-3">{stars} sao · {group.length} lượt</summary>
        <ul className="max-h-44 overflow-auto break-all text-sm">
          {group.map(([id]) => <li key={id}>{id} · {resolved.has(id) ? "Đã giải quyết"
            : unresolved.has(id) ? "Chưa giải quyết" : "Chưa xác nhận"}</li>)}
        </ul>
      </details>;
    })}
  </section>;
}

const flightReviewSchema = z.object({
  asOf: stamp,
  items: z.array(z.object({
    registration: ids.element, tour: ids.element, endedAt: stamp,
    reference: z.string().regex(/^(VINREG|REENTRY-)[A-Z0-9]{8}$/).nullable(), bot: z.boolean(),
  })),
});

export function FlightReview({ value, zone }: { value: unknown; zone: string }) {
  const parsed = flightReviewSchema.safeParse(value);
  const missing = <p>Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu</p>;
  if (!parsed.success) return missing;
  const { asOf, items } = parsed.data;
  if (new Set(items.map(i => i.registration)).size !== items.length ||
    items.some(i => !(Date.parse(i.endedAt) <= Date.parse(asOf)))) return missing;
  let time;
  try {
    time = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: zone });
  } catch { return missing; }
  if (!items.length) return <p>Không còn đăng ký chờ ở các lượt đấu đã kết thúc · {time.format(new Date(asOf))}</p>;
  return <details className="rounded-lg border border-amber-400/40 px-3">
    <summary className="cursor-pointer py-3 font-medium">
      Lượt đấu đã kết thúc · {items.length} đăng ký cần kiểm tra · Bot tạo {items.filter(i => i.bot).length}
    </summary>
    <p className="text-sm">Đơn còn chờ lúc {time.format(new Date(asOf))} ({zone}), kể cả đơn từ ngày trước.
      {" "}Nhờ thu ngân đối chiếu trạng thái hiện tại và chứng từ. Không yêu cầu khách chuyển thêm tiền.</p>
    <ol className="max-h-72 divide-y divide-white/10 overflow-auto text-sm">
      {items.map(item => <li key={item.registration} className="space-y-1 py-3">
        <p>Kết thúc {time.format(new Date(item.endedAt))} · {item.bot ? "Bot tạo" : "Chưa xác minh do bot tạo"}</p>
        {item.reference && <strong className="font-mono">{item.reference}</strong>}
        <dl className="break-all text-xs">
          <dt>Mã đăng ký</dt><dd className="font-mono">{item.registration}</dd>
          <dt>Mã giải</dt><dd className="font-mono">{item.tour}</dd>
        </dl>
      </li>)}
    </ol>
  </details>;
}

const checkinSchema = z.object({
  people: z.number().int().nonnegative(),
  visits: z.number().int().nonnegative(),
  groups: z.array(z.array(z.object({ entry: ids.element, tour: ids.element, at: stamp })).min(1)),
});

export function EntryCheckins({ value, start, end, zone }: {
  value: unknown; start: string; end: string; zone: string;
}) {
  const parsed = checkinSchema.safeParse(value);
  const missing = <p>Check-in giải · Chưa có dữ liệu</p>;
  if (!parsed.success) return missing;
  const { groups, people, visits } = parsed.data;
  const entries = groups.flat();
  const lo = Date.parse(start), hi = Date.parse(end);
  if (groups.length !== people || entries.length !== visits ||
      new Set(entries.map(row => row.entry)).size !== visits ||
      entries.some(({ at }) => !(Date.parse(at) >= lo && Date.parse(at) < hi))) return missing;
  if (!people) return <p>Check-in giải · Chưa ghi nhận lượt hợp lệ</p>;
  let time;
  try {
    time = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: zone });
  } catch { return missing; }
  return <details className="border-t border-white/10">
    <summary className="cursor-pointer py-3">Check-in giải trong ngày · {people} người · {visits} lượt</summary>
    <p className="text-sm">Theo giờ check-in ({zone}), kể cả khi đăng ký ngày khác. Mỗi người tính một lần. Loại lượt đã hủy hoặc có đăng ký không khớp.</p>
    <ol className="max-h-56 overflow-auto break-all text-sm">
      {groups.map((group, index) => <li key={group[0].entry} className="py-2">
        <strong>Người chơi {index + 1} · {group.length} lượt</strong>
        {group.map(row => <details key={row.entry} className="pl-2">
          <summary className="cursor-pointer py-3 tabular-nums">{time.format(new Date(row.at))} · Xem mã</summary>
          <dl className="space-y-1 pb-2 text-xs">
            <dt>Mã giải</dt><dd className="font-mono">{row.tour}</dd>
            <dt>Mã lượt chơi</dt><dd className="font-mono">{row.entry}</dd>
          </dl>
        </details>)}
      </li>)}
    </ol>
  </details>;
}

const regLabels = {
  players: "Người chơi riêng biệt",
  created: "Lượt đăng ký đã tạo",
  bot: "Lượt do bot tạo",
  reentries: "Lượt đăng ký lại",
  paid: "Lượt thu đủ trước hoàn tiền",
  movements: "Chứng từ thu",
};
const regKeys = Object.keys(regLabels) as Array<keyof typeof regLabels>;
export const registrationSchema = z.object({
  players: ids,
  created: ids,
  bot: ids,
  botTours: z.unknown().optional(),
  flightFinals: z.unknown().optional(),
  seatCheck: z.unknown().optional(),
  reentries: ids,
  paid: ids,
  movements: ids,
}).refine((r) => {
  const cohort = new Set(r.created);
  return regKeys.every((k) =>
    new Set(r[k]).size === r[k].length &&
    (k === "movements" || r[k].every((id) => cohort.has(id)))
  );
});
export function dailyTourGroups(bot:string[], sources:unknown) {
  const parsed=z.record(z.string().uuid(),z.string().uuid()).safeParse(sources);
  if (!parsed.success || Object.keys(parsed.data).length!==bot.length || new Set(bot).size!==bot.length) return;
  const groups=new Map<string,string[]>();
  for (const id of bot) {
    const tour=parsed.data[id];
    if (!tour) return;
    if (!groups.has(tour)) groups.set(tour,[]);
    groups.get(tour)!.push(id);
  }
  return groups;
}

export function RegistrationSources({value}:{value:z.infer<typeof registrationSchema>}) {
  const repeat = new Set(value.reentries);
  const paid = new Set(value.paid);
  return <>
    {value.bot.length > 0 && <details data-morning="bot-entries" className="border-t border-white/10">
      <summary className="cursor-pointer py-3">Đăng ký qua bot · {value.bot.length} lượt</summary>
      <p className="text-sm">Theo ngày tạo đăng ký, kể cả lượt đã hủy. Thu đủ trước 06:00, chưa trừ hoàn tiền.</p>
      {[false,true].map(isRepeat=>{
        const rows = value.bot.filter(id=>repeat.has(id)===isRepeat);
        return <div key={String(isRepeat)} className="py-2">
          <h5 className="font-semibold">{isRepeat ? "Re-entry" : "Lần đầu"} · {rows.length} lượt · Thu đủ {rows.filter(id=>paid.has(id)).length}</h5>
          <ul className="max-h-44 overflow-auto text-sm">
            {rows.map(id=><li className="py-1" key={id}>
              {paid.has(id) ? "Thu đủ" : "Chưa ghi nhận thu đủ"} · <code className="break-all text-xs">{id}</code>
            </li>)}
          </ul>
        </div>;
      })}
    </details>}
    {regKeys.map(key => <details key={key} data-morning={key==="paid" ? "seat-paid" : undefined} className="border-t border-white/10">
    <summary className="cursor-pointer py-3">
      <strong className="float-right pl-2 tabular-nums">{value[key].length}</strong>
      <span>{regLabels[key]}</span>
    </summary>
    <ul className="max-h-44 overflow-auto break-all text-xs">
      {value[key].map(ref => <li className="py-1 font-mono" key={ref}>{ref}</li>)}
    </ul>
  </details>)}</>;
}
const seatLabels = {
  waiting: "Đã thu đủ, đang chờ ghế",
  review: "Cần kiểm tra ghế hoặc thanh toán",
  seated: "Có ghế đã xác minh",
  refunded: "Đã hoàn tiền",
  closed: "Lượt chơi đã kết thúc, giải đã đóng hoặc đăng ký đã hủy",
};
const botSeatLabels = {
  waiting: "Chờ ghế", review: "Cần kiểm tra", seated: "Có ghế",
  refunded: "Đã hoàn", closed: "Đã kết thúc hoặc hủy",
} satisfies Record<keyof typeof seatLabels, string>;
const seatKeys = Object.keys(seatLabels) as Array<keyof typeof seatLabels>;
function SeatHistory({ history, paid, asOf }: { history: unknown; paid: string[]; asOf: string }) {
  const parsed = z.record(ids.element, z.object({
    assignment: ids.element, receipt: ids.element, at: stamp,
  })).safeParse(history);
  const unavailable = <p>Chưa có dữ liệu lịch sử xếp ghế.</p>;
  if (!parsed.success) return unavailable;
  const rows = Object.entries(parsed.data);
  const cohort = new Set(paid);
  if (rows.some(([id, proof]) => !cohort.has(id) || Date.parse(proof.at) > Date.parse(asOf)) ||
      new Set(rows.map(([, proof]) => proof.assignment)).size !== rows.length ||
      new Set(rows.map(([, proof]) => proof.receipt)).size !== rows.length) return unavailable;
  return <details data-morning="seat-history" className="border-t border-white/10">
    <summary className="cursor-pointer py-3">Có chứng từ từng xếp ghế · {rows.length}/{paid.length} lượt thu đủ</summary>
    <p className="text-sm">Mỗi lượt chỉ tính một lần, kể cả khi chuyển bàn. Lịch sử có thể trùng với nhóm có ghế hiện tại và không xác nhận khách đã đến chơi.</p>
    {rows.length < paid.length && <p>Còn {paid.length - rows.length} lượt chưa xác minh được lịch sử xếp ghế.</p>}
    <ul className="max-h-44 overflow-auto break-all text-xs">
      {rows.map(([id, proof]) => <li key={id} className="py-2">
        Đăng ký {id} · Lần xếp ghế {proof.assignment} · Biên nhận {proof.receipt}
      </li>)}
    </ul>
  </details>;
}
const seatCheckSchema = z.object({
  asOf: stamp, botPaid: ids, history: z.unknown().optional(),
  states: z.record(ids.element, z.enum(["waiting", "review", "seated", "refunded", "closed"])),
});

type SeatScope = {
  club:string; day:string; revision:number; onDenied:()=>void;
  read:(args:{p_club:string;p_day:string;p_revision:number})=>Promise<{
    data:unknown; status:number; error:{code:string}|null;
  }>;
};
const latestSeats = z.object({
  club:z.string().uuid(), day:z.string().date(), revision:z.number().int().positive(),
  asOf:stamp, states:seatCheckSchema.shape.states,
});
function SeatRefresh({scope,zone,original,bot}:{scope:SeatScope;zone:string;
  original:z.infer<typeof seatCheckSchema>;bot:Set<string>}) {
  const [result,setResult] = useState<z.infer<typeof latestSeats> | "loading" | "failed" | null>(null);
  const {club,day,revision,onDenied} = scope;
  const ids = Object.keys(original.states);
  async function refresh() {
    if (result==="loading") return;
    setResult("loading");
    try {
      const {data,status,error} = await scope.read({p_club:club,p_day:day,p_revision:revision});
      if (status===401 || status===403 || error?.code==="42501") return onDenied();
      if (error) throw error;
      const fresh = latestSeats.parse(data);
      if (fresh.club!==club || fresh.day!==day || fresh.revision!==revision ||
          Date.parse(fresh.asOf)<Date.parse(original.asOf) ||
          Object.keys(fresh.states).length!==ids.length || ids.some(id=>!fresh.states[id])) throw Error();
      setResult(fresh);
    } catch { setResult("failed"); }
  }
  const fresh = typeof result==="object" ? result : null;
  const changed = fresh ? ids.filter(id=>fresh.states[id]!==original.states[id]) : [];
  return <section aria-label="Kiểm tra lại ghế" className="my-3 rounded-xl border border-white/15 p-3">
    <button type="button" className="min-h-11 rounded-xl border border-emerald-300/40 px-3 disabled:opacity-50"
      onClick={refresh} disabled={result==="loading"}>{result==="loading"?"Đang kiểm tra…":"Kiểm tra lại ghế"}</button>
    <p className="mt-1 text-sm">Tra lại các lượt thu đủ trong bản {revision}. Số liệu bản gốc được giữ nguyên.</p>
    {result==="failed" && <p role="alert">Chưa xác minh được tình trạng ghế mới. Bản gốc vẫn giữ nguyên.</p>}
    {fresh && <>
      <p className="mt-2 text-sm">Kết quả lúc {new Date(fresh.asOf).toLocaleString("vi-VN",{timeZone:zone})} ({zone})</p>
      <div role="status" className="my-2 grid grid-cols-3 gap-1 text-center text-sm text-emerald-200">
        {[
          ["Chờ ghế",ids.filter(id=>fresh.states[id]==="waiting").length],
          ["Cần kiểm tra",ids.filter(id=>fresh.states[id]==="review").length],
          ["Thay đổi",changed.length],
        ].map(([label,count])=><div key={label} className="flex flex-col justify-between rounded-lg bg-emerald-300/5 py-2">
          <span>{label}</span> <strong className="text-lg tabular-nums">{count}</strong>
        </div>)}
      </div>
      <p className="text-sm">Danh sách thay đổi có thể trùng với nhóm chờ ghế hoặc cần kiểm tra.</p>
      {(["waiting","review","changed","all"] as const).map(key=>{
        const group = key==="all" ? ids : key==="changed" ? changed : ids.filter(id=>fresh.states[id]===key);
        const label = key==="all" ? "Tất cả lượt" : key==="changed" ? "Đã thay đổi" : botSeatLabels[key];
        return group.length>0 && <details key={key}>
          <summary className="cursor-pointer py-3">{label} · {group.length} lượt</summary>
          <ul className="max-h-64 overflow-auto text-sm">{group.map(id=><li key={id} className="border-t border-white/10 py-2">
            <p className="font-medium">{original.states[id]!==fresh.states[id] && botSeatLabels[original.states[id]]+" → "}{botSeatLabels[fresh.states[id]]}</p>
            <p className="text-xs text-emerald-100/80">Mã đăng ký{bot.has(id) && " · Qua bot"}</p>
            <code className="block select-all break-all text-xs">{id}</code>
          </li>)}</ul>
        </details>;
      })}
    </>}
  </section>;
}

export function verifiedSeats(registrations: z.infer<typeof registrationSchema>) {
  const parsed = seatCheckSchema.safeParse(registrations.seatCheck);
  if (!parsed.success) return;
  const { states, botPaid } = parsed.data;
  const bot = new Set(registrations.bot);
  const expected = new Set(registrations.paid.filter(id => bot.has(id)));
  if (Object.keys(states).length !== registrations.paid.length ||
      registrations.paid.some(id => !states[id]) ||
      botPaid.some(id => !expected.delete(id)) || expected.size) return;
  return {data:parsed.data,bot};
}

export function PaidSeats({ registrations, zone, scope }: { scope: SeatScope; registrations: z.infer<typeof registrationSchema>; zone: string }) {
  const parsed=verifiedSeats(registrations);
  const unavailable = <p>Chưa có dữ liệu đối chiếu ghế cho nhóm thu đủ.</p>;
  if (!parsed) return unavailable;
  const {states,botPaid,asOf}=parsed.data;
  const {bot}=parsed;
  let checked;
  try {
    checked = new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short", timeStyle: "short", timeZone: zone,
    }).format(new Date(asOf));
  } catch { return unavailable; }
  return <section className="space-y-1">
    <h4 className="font-semibold">Đối chiếu ghế của các lượt thu đủ trước 06:00</h4>
    <p>Kiểm tra lúc {checked} ({zone}). Số qua bot đã nằm trong tổng số lượt thu đủ.</p>
    {registrations.paid.length>0 && <SeatRefresh key={[scope.club,scope.day,scope.revision].join(":")} scope={scope} original={parsed.data} bot={bot} zone={zone} />}
    <section aria-label="Đăng ký do bot tạo" className="my-3 space-y-1 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-3">
      <h5 className="font-semibold text-emerald-200">Đăng ký do bot tạo</h5>
      {bot.size === 0 ? <p>Không có lượt đăng ký do bot tạo.</p> : <>
        <p className="tabular-nums">Thu đủ trước 06:00 · {botPaid.length}/{bot.size} lượt ({percentage(botPaid.length, bot.size)})</p>
        <p className="text-sm">Tính cả lượt đã hủy, chưa trừ hoàn tiền.</p>
        {botPaid.length > 0 && <details data-morning="seat-bot">
          <summary className="cursor-pointer py-3">
            <span>Thu đủ qua bot · {botPaid.length}</span>
            <span className="block text-sm text-amber-200">
              Chờ ghế {botPaid.filter(id => states[id] === "waiting").length} · Cần kiểm tra {botPaid.filter(id => states[id] === "review").length}
            </span>
          </summary>
          {seatKeys.map(key => {
            const rows = botPaid.filter(id => states[id] === key);
            return <div key={key} className="border-t border-white/10 py-2">
              <p className="font-medium">{botSeatLabels[key]} · {rows.length}</p>
              {rows.length > 0 && <ul className="max-h-44 overflow-auto break-all font-mono text-xs">
                {rows.map(id => <li key={id} className="py-1">{id}</li>)}
              </ul>}
            </div>;
          })}
        </details>}
      </>}
    </section>
    <h5 className="pt-2 font-semibold">Toàn CLB · {registrations.paid.length} lượt thu đủ</h5>
    {registrations.paid.length > 0 && <SeatHistory history={parsed.data.history} paid={registrations.paid} asOf={asOf} />}
    {seatKeys.map(key => {
      const rows = registrations.paid.filter(id => states[id] === key);
      const title = seatLabels[key];
      return <details key={key} data-morning={"seat-"+key} className="border-t border-white/10">
        <summary className="cursor-pointer py-2">{title} · {rows.length}</summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {rows.map(id => <li key={id} className="py-1">{id}{bot.has(id) && " · Qua bot"}</li>)}
        </ul>
      </details>;
    })}
  </section>;
}
export const bookings = z.object({
  rooms: z.record(ids.element, z.number().int().min(1).max(32)),
  rides: ids,
  review: ids,
  journeys: z.record(ids.element, ids.element),
  reviewEvidence: z.record(ids.element,z.object({
    kind: z.enum(["room","ride"]), tickets: z.record(ids.element,z.enum(["open","closed"])),
  })).optional(),
}).refine((b) => {
  const orders = [...Object.keys(b.rooms), ...b.rides, ...b.review];
  return orders.length === new Set(orders).size &&
    orders.length === Object.keys(b.journeys).length &&
    orders.every((id) => Boolean(b.journeys[id]));
});

function BookingReviewEvidence({ evidence }: { evidence: z.infer<typeof bookings>["reviewEvidence"][string] }) {
  const tickets = Object.entries(evidence.tickets);
  return <div className="mt-1 break-words">
    <p>{evidence.kind === "ride" ? "Xe" : "Phòng"} chưa được xác nhận khi đặt.</p>
    {tickets.length === 0 && <p>Chưa ghi nhận phiếu hỗ trợ hành trình khi chốt ngày.</p>}
    {tickets.map(([ticket,state]) => <p className="break-all" key={ticket}>
      Phiếu hỗ trợ hành trình · {state === "closed" ? "Đã đóng" : "Đang mở"} · {ticket}
    </p>)}
  </div>;
}
function JourneySupportSummary({ value }: { value: z.infer<typeof bookings> }) {
  if (!value.reviewEvidence || !value.review.length) return null;
  const groups = new Map<string, string>();
  for (const order of value.review) {
    const journey = value.journeys[order];
    const evidence = value.reviewEvidence[order];
    const states = evidence && Object.values(evidence.tickets);
    const label = !states ? "Thiếu dữ liệu" : states.includes("open") ? "Còn phiếu mở"
      : states.length ? "Đã đóng hết phiếu" : "Chưa có phiếu";
    groups.set(journey, groups.has(journey) && groups.get(journey) !== label ? "Thiếu dữ liệu" : label);
  }
  const labels = [...groups.values()];
  return <div className="my-3 rounded-lg border border-white/10 p-3 text-sm">
    <p className="font-semibold">{groups.size} hành trình có đơn cần kiểm tra</p>
    <div className="my-2 grid gap-1 sm:grid-cols-2">
      {["Còn phiếu mở", "Chưa có phiếu", "Đã đóng hết phiếu", "Thiếu dữ liệu"].map(label =>
        <p key={label}>{label} · {labels.filter(item => item === label).length}</p>)}
    </div>
    <p className="text-xs">Tính đến cuối ngày vận hành. Đóng phiếu hỗ trợ không xác nhận đặt phòng hoặc xe.</p>
  </div>;
}
export function BookingSummary({ value }: { value: z.infer<typeof bookings> }) {
  const rooms = Object.keys(value.rooms);
  const nights = Object.values(value.rooms).reduce((sum, n) => sum + n, 0);
  return <>
    <p className="text-sm text-emerald-100/80">
      {nights} đêm phòng đã đặt. Tính theo ngày bot xử lý xác nhận, chưa đối soát thanh toán.
    </p>
    <JourneySupportSummary value={value} />
    {([["Đơn phòng đã đặt", rooms], ["Đơn xe đã đặt", value.rides],
      ["Đơn cần kiểm tra khi xác nhận", value.review]] as const).map(([label, orders]) => (
      <details key={label} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{orders.length}</strong>
          {label}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {orders.map((id) => <li key={id} className="py-1">
            Đơn {id} {value.rooms[id] && ("· " + value.rooms[id] + " đêm")}
            <br />Hành trình {value.journeys[id]}
            {value.review.includes(id) && value.reviewEvidence?.[id] &&
              <BookingReviewEvidence evidence={value.reviewEvidence[id]} />}
          </li>)}
        </ul>
      </details>
    ))}
  </>;
}
const foodLabels = {
  created: "Đơn F&B do bot tạo",
  paid: "Đã thu tiền",
  shipped: "Đã giao món",
  cancelled: "Đã hủy đơn",
};
const foodKeys = Object.keys(foodLabels) as Array<keyof typeof foodLabels>;
export const foodSchema = z.object({
  created: ids, paid: ids, shipped: ids, cancelled: ids,
}).refine((food) => {
  const cohort = new Set(food.created);
  return foodKeys.every((key) => new Set(food[key]).size === food[key].length &&
    food[key].every((id) => cohort.has(id)));
});
export function FoodSummary({ food }: { food: z.infer<typeof foodSchema> }) {
  const finished = new Set([...food.shipped, ...food.cancelled]);
  const paid = new Set(food.paid);
  const open = food.created.filter(id => !finished.has(id));
  const rows = [
    { label: "Chưa giao và chưa hủy lúc 06:00", orders: open },
    { label: "Trong đó đã thu tiền", orders: open.filter(id => paid.has(id)) },
    ...foodKeys.map(key => ({ label: foodLabels[key], orders: food[key] })),
  ];
  return <>
    <p className="text-sm text-emerald-100/80">
      Chỉ tính đơn bot tạo trong ngày và các mốc trước 06:00 hôm sau.
      Một đơn có thể đã thu tiền rồi hủy. Không cộng các mốc.
    </p>
    {rows.map(({ label, orders }) => (
      <details key={label} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{orders.length}</strong>
          {label}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {orders.map((id) => <li key={id} className="py-1 font-mono">{id}</li>)}
        </ul>
      </details>
    ))}
  </>;
}
