import Bundles from "./OwnerSupportDayBundles";
import OwnerSupportDayPeriod from "./OwnerSupportDayPeriod";
import BotTours from "./OwnerSupportDayTours";
import FoodSales from "./OwnerSupportDayFoodSales";
import Queue from "./OwnerSupportDayQueue";
import {Timing,timingSchema} from "./OwnerSupportDayTiming";
import Work from "./OwnerSupportDayWork";
import Costs, { SnapshotCosts } from "./OwnerSupportDayCosts";
import AnswerReview from "./OwnerSupportDayReview";
import Inventory from "./OwnerSupportDayInventory";
import { useState } from "react";
import { z } from "zod";

const labels = {
  waiting: "Chờ nhân viên nhận",
  assigned: "Đang xử lý",
  opened: "Mở trong ngày",
  closed: "Đóng trong ngày",
  uncertainStaff: "Tin nhân viên chưa rõ kết quả gửi",
};
const keys = Object.keys(labels) as Array<keyof typeof labels>;
const count = z.number().int().nonnegative();
const ids = z.array(z.string().uuid());
const stamp = z.string().datetime({ offset: true });
const shiftActivity = z.array(z.object({
  proposal: z.string().uuid(),
  workDate: z.string().date(),
  revision: z.number().int().positive(),
  action: z.enum(["approved", "rejected", "published"]),
  actor: z.string().uuid(),
  at: stamp,
  run: z.string().uuid().nullable(),
}).refine(row => (row.action === "published") === (row.run !== null)));

function ShiftHistory({ rows, zone }: { rows?: z.infer<typeof shiftActivity>; zone: string }) {
  if (!rows) return <p>Chưa có dữ liệu duyệt lịch cho bản này.</p>;
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("vi-VN", {
      timeZone: zone, dateStyle: "short", timeStyle: "medium",
    });
  } catch {
    return <p>Chưa xác minh được múi giờ duyệt lịch.</p>;
  }
  const actions = {approved:"Đã duyệt", rejected:"Từ chối", published:"Đã công bố"};
  return <details className="rounded-xl bg-white/5 p-3">
    <summary className="cursor-pointer">Lịch làm việc · {rows.filter(r => r.action === "approved").length} duyệt · {rows.filter(r => r.action === "rejected").length} từ chối · {rows.filter(r => r.action === "published").length} công bố</summary>
    <ol className="max-h-72 overflow-auto text-sm">
      {rows.map(row => <li key={row.proposal + row.action} className="border-t border-white/10 py-2">
        <strong>{actions[row.action]} · {clock.format(new Date(row.at))}</strong>
        <p>Ngày làm việc · {row.workDate.split("-").reverse().join("/")} · Bản {row.revision}</p>
        <p className="break-all">Đề xuất · {row.proposal}</p>
        {row.run && <p className="break-all">Lịch đã công bố · {row.run}</p>}
        <p className="break-all">Người thao tác · {row.actor}</p>
      </li>)}
    </ol>
  </details>;
}

const assignmentSchema = z.array(z.object({
  id: z.string().regex(/^[1-9]\d*$/),
  ticket: z.string().uuid(),
  actor: z.string().uuid(),
  action: z.enum(["take", "return", "close"]),
  at: stamp,
  carried: z.boolean(),
}));

function AssignmentHistory({ rows, zone }: {
  rows?: z.infer<typeof assignmentSchema>;
  zone: string;
}) {
  if (!rows) return <p>Chưa có lịch sử giao việc cho bản này.</p>;
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("vi-VN", {
      timeZone: zone, dateStyle: "short", timeStyle: "medium",
    });
  } catch {
    return <p>Chưa xác minh được múi giờ giao việc.</p>;
  }
  const actions = {take: "Nhận phiếu", return: "Trả phiếu", close: "Đóng phiếu"};
  return <details className="rounded-xl bg-white/5 p-3">
    <summary className="cursor-pointer">Lịch sử giao việc · {rows.filter(row => !row.carried).length} thao tác trong kỳ</summary>
    <ol className="max-h-72 overflow-auto text-sm">
      {rows.map(row => <li key={row.id} className="border-t border-white/10 py-2">
        <strong>{row.carried ? "Đã nhận từ kỳ trước" : actions[row.action]}</strong>
        <p>{clock.format(new Date(row.at))} · Sự kiện {row.id}</p>
        <p className="break-all">Phiếu · {row.ticket}</p>
        <p className="break-all">Người thao tác · {row.actor}</p>
      </li>)}
    </ol>
  </details>;
}
const activityLabels = {
  contacts: "Tài khoản Telegram tương tác với bot",
  answers: "Tin trả lời từ kho tri thức",
  offers: "Tin đề nghị gặp nhân viên",
  clarifications: "Tin hỏi thêm thông tin",
  decisions: "Tin phản hồi lựa chọn hỗ trợ",
  unconfirmed: "Tin chưa xác nhận gửi thành công",
};
const activityKeys = Object.keys(activityLabels) as Array<
  keyof typeof activityLabels
>;
const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
const activity = z.object({
  contacts: events,
  answers: events,
  offers: events,
  clarifications: events,
  decisions: events,
  unconfirmed: events,
}).refine((a) => {
  const messages = activityKeys.filter((k) => k !== "contacts").flatMap((k) =>
    a[k]
  );
  const unique = new Set(messages);
  return unique.size === messages.length &&
    new Set(a.contacts).size === a.contacts.length && a.contacts.every((id) =>
      unique.has(id)
    ) && (!messages.length || a.contacts.length > 0);
});
const regLabels = {
  players: "Người chơi riêng biệt",
  created: "Lượt đăng ký đã tạo",
  bot: "Lượt do bot tạo",
  reentries: "Lượt đăng ký lại",
  paid: "Lượt thu đủ trước hoàn tiền",
  movements: "Chứng từ thu",
};
const regKeys = Object.keys(regLabels) as Array<keyof typeof regLabels>;
const registrationSchema = z.object({
  players: ids,
  created: ids,
  bot: ids,
  botTours: z.unknown().optional(),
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
const seatLabels = {
  waiting: "Đã thu đủ, đang chờ ghế",
  review: "Cần kiểm tra ghế hoặc thanh toán",
  seated: "Có ghế đã xác minh",
  refunded: "Đã hoàn tiền",
  closed: "Lượt chơi đã kết thúc, giải đã đóng hoặc đăng ký đã hủy",
};
const seatCheckSchema = z.object({
  asOf: stamp, botPaid: ids,
  states: z.record(ids.element, z.enum(["waiting", "review", "seated", "refunded", "closed"])),
});

function PaidSeats({ registrations, zone }: { registrations: z.infer<typeof registrationSchema>; zone: string }) {
  const parsed = seatCheckSchema.safeParse(registrations.seatCheck);
  const unavailable = <p>Chưa có dữ liệu đối chiếu ghế cho nhóm thu đủ.</p>;
  if (!parsed.success) return unavailable;
  const { states, botPaid, asOf } = parsed.data;
  const bot = new Set(registrations.bot);
  const expected = new Set(registrations.paid.filter(id => bot.has(id)));
  if (Object.keys(states).length !== registrations.paid.length ||
      registrations.paid.some(id => !states[id]) ||
      botPaid.some(id => !expected.delete(id)) || expected.size) return unavailable;
  let checked;
  try {
    checked = new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short", timeStyle: "short", timeZone: zone,
    }).format(new Date(asOf));
  } catch { return unavailable; }
  return <section className="space-y-1">
    <h4 className="font-semibold">Đối chiếu ghế của các lượt thu đủ trước 06:00</h4>
    <p>Kiểm tra lúc {checked} ({zone}). Số qua bot đã nằm trong tổng số lượt thu đủ.</p>
    {(["botPaid", ...Object.keys(seatLabels)] as Array<"botPaid" | keyof typeof seatLabels>).map(key => {
      const rows = key === "botPaid" ? botPaid : registrations.paid.filter(id => states[id] === key);
      const title = key === "botPaid" ? "Thu đủ qua bot" : seatLabels[key];
      return <details key={key} className="border-t border-white/10">
        <summary className="cursor-pointer py-2">{title} · {rows.length}</summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {rows.map(id => <li key={id} className="py-1">{id}{bot.has(id) && " · Qua bot"}</li>)}
        </ul>
      </details>;
    })}
  </section>;
}
const bookings = z.object({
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

const usageSchema = z.object({
  rooms: count, rides: count, accounts: count,
  orders: z.array(z.object({
    id: z.string().uuid(), journey: z.string().uuid(), used: stamp,
    kind: z.enum(["room", "ride"]), first: z.boolean(),
  })),
});

function DailyUsage({ value, start, end }: { value: unknown; start: string; end: string }) {
  const result = usageSchema.safeParse(value);
  const missing = <p>Chưa có dữ liệu sử dụng phòng và xe</p>;
  if (!result.success) return missing;
  const { orders, accounts, rooms, rides } = result.data;
  if (orders.length !== rooms + rides ||
      new Set(orders.map(o => o.id)).size !== orders.length ||
      orders.filter(o => o.kind === "room").length !== rooms ||
      orders.filter(o => o.first).length !== accounts ||
      (orders.length > 0 && !orders[0].first) ||
      orders.some(o => !(Date.parse(start) <= Date.parse(o.used) && Date.parse(o.used) < Date.parse(end)))) {
    return missing;
  }
  return <>
    <p>{accounts} tài khoản · {rooms} đơn nhận phòng · {rides} đơn lên xe</p>
    {orders.length > 0 && <details className="break-words">
      <summary>Đơn đã sử dụng · {orders.length}</summary>
      {orders.map(o => <p key={o.id} className="break-all">
        {o.kind === "room" ? "Nhận phòng" : "Lên xe"} · {o.used} · {o.first ? "Lần đầu trong ngày" : "Đã tính khách"} · Đơn {o.id} · Hành trình {o.journey}
      </p>)}
    </details>}
  </>;
}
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
function BookingSummary({ value }: { value: z.infer<typeof bookings> }) {
  const rooms = Object.keys(value.rooms);
  const nights = Object.values(value.rooms).reduce((sum, n) => sum + n, 0);
  return <>
    <p className="text-sm text-emerald-100/80">
      {nights} đêm phòng đã đặt. Tính theo ngày bot xử lý xác nhận, chưa đối soát thanh toán.
    </p>
    <JourneySupportSummary value={value} />
    {([["Đơn phòng đã đặt", rooms], ["Chuyến xe đã đặt", value.rides],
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
const foodSchema = z.object({
  created: ids, paid: ids, shipped: ids, cancelled: ids,
}).refine((food) => {
  const cohort = new Set(food.created);
  return foodKeys.every((key) => new Set(food[key]).size === food[key].length &&
    food[key].every((id) => cohort.has(id)));
});
function FoodSummary({ food }: { food: z.infer<typeof foodSchema> }) {
  return <>
    <p className="text-sm text-emerald-100/80">
      Chỉ tính đơn bot tạo trong ngày và các mốc trước 06:00 hôm sau.
      Một đơn có thể đã thu tiền rồi hủy. Không cộng các mốc.
    </p>
    {foodKeys.map((key) => (
      <details key={key} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{food[key].length}</strong>
          {foodLabels[key]}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {food[key].map((id) => <li key={id} className="py-1 font-mono">{id}</li>)}
        </ul>
      </details>
    ))}
  </>;
}
const cancellationLabels = {
  opening: "Chờ từ ngày trước",
  received: "Yêu cầu hủy mới",
  approved: "Đã duyệt hủy",
  declined: "Đã từ chối hủy",
  pending: "Còn chờ lúc 06:00",
  nights: "Đêm phòng trả vào tồn",
  rides: "Chỗ xe trả vào tồn",
};
type Metric = keyof typeof cancellationLabels;
const cancellationKeys = Object.keys(cancellationLabels) as Metric[];
const itemSchema = z.object({
  journey: ids.element,
  carried: z.boolean(),
  outcome: z.enum(["REQUESTED","CANCELLED","DECLINED"]),
  kind: z.enum(["room","ride"]),
  units: z.number().int().min(1).max(32),
}).refine((o) => o.kind === "room" || o.units === 1);
function contribution(key: Metric, o: z.infer<typeof itemSchema>): number {
  switch (key) {
    case "opening": return Number(o.carried);
    case "received": return Number(!o.carried);
    case "approved": return Number(o.outcome === "CANCELLED");
    case "declined": return Number(o.outcome === "DECLINED");
    case "pending": return Number(o.outcome === "REQUESTED");
    case "nights": return o.outcome === "CANCELLED" && o.kind === "room" ? o.units : 0;
    case "rides": return Number(o.outcome === "CANCELLED" && o.kind === "ride");
  }
}
const cancellationSchema = z.object({
  counts: z.object({
    opening: count, received: count, approved: count, declined: count,
    pending: count, nights: count, rides: count,
  }),
  orders: z.record(ids.element, itemSchema),
}).refine((v) => cancellationKeys.every((k) =>
  Object.values(v.orders).reduce((sum,o) => sum + contribution(k,o),0) === v.counts[k]
));
function CancellationSummary({ value }: { value: z.infer<typeof cancellationSchema> }) {
  return <>
    <p className="text-sm text-emerald-100/80">
      Chờ từ ngày trước + yêu cầu mới − đã duyệt − đã từ chối = còn chờ.
      Một đơn có thể gồm nhiều đêm phòng. Duyệt hủy không xác nhận hoàn tiền.
    </p>
    {cancellationKeys.map(k => (
      <details key={k} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{value.counts[k]}</strong>
          {cancellationLabels[k]}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {Object.entries(value.orders).filter(([,o]) => contribution(k,o)>0).map(([id,o]) =>
            <li key={id} className="py-1">
              Đơn {id} · {o.units} {o.kind === "room" ? "đêm phòng" : "chỗ xe"}
              <br />Hành trình {o.journey}
            </li>
          )}
        </ul>
      </details>
    ))}
  </>;
}
const visitRef = z.string().regex(/^(entry|food|room|ride):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const cohort = z.array(z.object({ first: visitRef, repeat: visitRef.nullable() }));
const horizons = ["7", "30", "90"] as const;
const returnsSchema = z.object({ "7": cohort, "30": cohort, "90": cohort }).refine((groups) => {
  const refs = horizons.flatMap((key) => groups[key].flatMap(({ first, repeat }) =>
    repeat ? [first, repeat] : [first]));
  return new Set(refs).size === refs.length;
});

function ReturnSummary({ groups, services }: { groups: z.infer<typeof returnsSchema>; services: boolean }) {
  return <>
    <p className="text-sm">Tính check-in giải và đơn bot đã thanh toán, giao món.{services && " Gồm cả nhận phòng và lên xe có chứng từ do chủ CLB xác nhận."} Mỗi nhóm có lần đầu cách ngày báo cáo đúng số ngày ghi dưới đây. Lượt cùng ngày vận hành không tính là quay lại.</p>
    {horizons.map((key) => {
      const rows = groups[key];
      const count = rows.filter((row) => row.repeat).length;
      const pct = rows.length ? (100 * count / rows.length).toLocaleString("vi-VN", { maximumFractionDigits: 1 }) : null;
      return <details key={key} className="py-1">
        <summary>{key} ngày · {pct === null ? "Chưa có khách đủ kỳ" : count + "/" + rows.length + " khách · " + pct + "%"}</summary>
        <ul className="break-all text-xs">
          {rows.map((row) => <li key={row.first} className="py-1">{row.first} → {row.repeat ?? "Chưa quay lại"}</li>)}
        </ul>
      </details>;
    })}
  </>;
}

const schema = z.object({
  returns: returnsSchema.optional(),
  returnScope: z.literal("services").optional(),
  cancellations: cancellationSchema.optional(),
  food: foodSchema.optional(),
  foodSales: z.unknown().optional(),
  serviceUsage: z.unknown().optional(),
  bundles: z.unknown().optional(),
  bookings: bookings.optional(),
  registrations: registrationSchema.optional(),
  invitations: z.object({sent:events,unknown:events,confirmed:events,unresolved:events,rated:events}).refine(i=>{
    const sent=new Set(i.sent);
    const decisions=[...i.confirmed,...i.unresolved];
    return sent.size===i.sent.length && new Set(i.unknown).size===i.unknown.length &&
      i.unknown.every(id=>!sent.has(id)) && new Set(decisions).size===decisions.length &&
      new Set(i.rated).size===i.rated.length && [...decisions,...i.rated].every(id=>sent.has(id));
  }).optional(),
  faqReview: z.array(z.object({
    article_id: z.string().min(1),
    revision: z.number().int().positive(),
    locale: z.enum(["vi","en","zh-CN","ja","ko","th"]),
    topic: z.enum(["schedule","policy","menu","transport","room"]),
    events: events.min(1).refine(list => new Set(list).size === list.length),
  })).optional(),
  feedback: z.object({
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
  }).optional(),
  quality: z.record(z.enum(["vi","en","zh-CN","ja","ko","th"]), z.object({
    answers: count, offers: count, clarifications: count, resolved: count, unresolved: count,
    medianMs: count.nullable(), timed: count, events,
  }).refine(q => q.resolved + q.unresolved <= q.answers &&
    q.answers + q.offers + q.clarifications === q.events.length &&
    q.timed <= q.events.length && (q.timed === 0) === (q.medianMs === null))).optional(),
  followups: z.record(ids.element,ids.element).optional(),
  shiftActivity: shiftActivity.optional(),
  assignments: assignmentSchema.optional(),
  modelCosts: z.unknown().optional(),
  privateCampaigns: z.object({accepted:ids,accounts:ids,responded:ids}).refine(c=>{
    const sent=new Set(c.accepted);
    return sent.size===c.accepted.length && c.responded.length<=c.accounts.length &&
      Boolean(c.accounts.length)===Boolean(sent.size) &&
      [c.accounts,c.responded].every(list=>new Set(list).size===list.length && list.every(id=>sent.has(id)));
  }).optional(),
  telegramReach: z.object({
    privatePeers: events,
    privateReplies: events,
    channelPosts: ids,
  }).refine(r => {
    const sent = new Set(r.privateReplies);
    return sent.size === r.privateReplies.length &&
      new Set(r.channelPosts).size === r.channelPosts.length &&
      new Set(r.privatePeers).size === r.privatePeers.length &&
      Boolean(sent.size) === Boolean(r.privatePeers.length) &&
      r.privatePeers.every(id => sent.has(id));
  }).optional(),
  activity: activity.optional(),
  revision: z.number().int().positive(),
  correctionReason: z.enum(["late_event","reconciliation","source_fix"]).optional(),
  day: z.string(),
  timezone: z.string().min(1),
  start: stamp,
  endExclusive: stamp,
  generatedAt: stamp,
  waiting: count,
  assigned: count,
  opened: count,
  closed: count,
  timing: timingSchema.optional(), closedForRelink: ids.optional(), verifiedCases: z.record(ids.element,events.element).optional(),
  uncertainStaff: count,
  backlog: count,
  oldestWaitingSeconds: count.nullable(),
  sources: z.object({
    waiting: ids,
    assigned: ids,
    opened: ids,
    closed: ids,
    uncertainStaff: ids,
  }),
}).refine((r) =>
  (!r.shiftActivity || (() => {
    const decisions = new Map<string, string>();
    const published = new Set<string>();
    const runs = new Set<string>();
    const versions = new Map<string, string>();
    return r.shiftActivity.every(row => {
      const version = row.workDate + "/" + row.revision;
      if (versions.has(row.proposal) && versions.get(row.proposal) !== version) return false;
      versions.set(row.proposal, version);
      const at = Date.parse(row.at);
      if (!(at >= Date.parse(r.start) && at < Date.parse(r.endExclusive))) return false;
      if (row.run) {
        if (runs.has(row.run) || published.has(row.proposal) || decisions.get(row.proposal) === "rejected") return false;
        runs.add(row.run);
        published.add(row.proposal);
      } else {
        if (decisions.has(row.proposal) || published.has(row.proposal)) return false;
        decisions.set(row.proposal, row.action);
      }
      return true;
    });
  })()) &&
  (!r.assignments || (() => {
    const tickets = new Set([...r.sources.closed, ...r.sources.waiting, ...r.sources.assigned]);
    const lo = Date.parse(r.start), hi = Date.parse(r.endExclusive);
    return new Set(r.assignments.map(row => row.id)).size === r.assignments.length &&
      r.assignments.every(row => tickets.has(row.ticket) && Date.parse(row.at) < hi &&
        (row.carried ? row.action === "take" && Date.parse(row.at) < lo : Date.parse(row.at) >= lo));
  })()) &&
  (!r.timing || (() => {
    const removed = new Set(r.closedForRelink ?? []);
    const opened = new Set(r.sources.opened.filter(id=>!removed.has(id)));
    const closed = new Set(r.sources.closed.filter(id=>!removed.has(id)));
    return r.timing.cases.length===new Set([...opened,...closed]).size &&
      r.timing.cases.every(c=>opened.has(c.id)===c.opened && closed.has(c.id)===c.closed);
  })()) &&
  (!r.verifiedCases || (r.feedback && (() => {
    const confirmed = new Set(r.feedback!.resolved);
    const values = Object.values(r.verifiedCases);
    return values.every(id => confirmed.has(id)) && new Set(values).size === values.length &&
      Object.keys(r.verifiedCases).every(id => !r.sources.closed.includes(id));
  })())) &&
  (!r.faqReview || (r.feedback && (() => {
    const unresolved = new Set(r.feedback!.unresolved);
    return r.faqReview.every(row => row.events.every(id => unresolved.has(id)));
  })())) &&
  (!r.quality || (r.activity && (() => {
    const rows = Object.values(r.quality);
    const all = rows.flatMap(q => q.events);
    return new Set(all).size === all.length &&
      (["answers","offers","clarifications"] as const).every(key => {
        const source = new Set(r.activity![key]);
        return rows.every(q => q.events.filter(id => source.has(id)).length === q[key]) &&
          rows.reduce((sum,q) => sum + q[key],0) === source.size;
      });
  })())) &&
  (!r.closedForRelink || (
    new Set(r.closedForRelink).size === r.closedForRelink.length &&
    r.closedForRelink.every((id) => r.sources.closed.includes(id))
  )) &&
  r.backlog === r.waiting + r.assigned &&
  (r.waiting === 0) === (r.oldestWaitingSeconds === null) &&
  keys.every((k) =>
    r.sources[k].length === r[k] && new Set(r.sources[k]).size === r[k]
  ) &&
  new Set([...r.sources.waiting, ...r.sources.assigned]).size === r.backlog
);
function duration(seconds: number) {
  if (seconds < 60) return seconds + " giây";
  const hours = Math.floor(seconds / 3600);
  return (hours ? hours + " giờ " : "") + Math.floor(seconds % 3600 / 60) +
    " phút";
}
type Props = { club: string; day: string | null };
export default function OwnerSupportDay({ club, day }: Props) {
  return (
    <section className="my-4 space-y-3 rounded-2xl border border-emerald-300/20 bg-[#07100c] p-4 text-white">
      <h2 className="text-lg font-semibold">Chăm sóc khách hàng</h2>
      {day
        ? <Snapshot key={club + ":" + day} club={club} day={day} />
        : <p>Chọn ngày báo cáo để xem phiếu hỗ trợ.</p>}
      {day && <OwnerSupportDayPeriod key={"period:"+club+":"+day} club={club} day={day} />}
      {day && <Queue key={"queue:"+club} club={club} />}
      {day && <Costs key={"costs:"+club+":"+day} club={club} day={day} />}
      {import.meta.env.VITE_ASSISTANT_INVENTORY === "true" && <Inventory club={club} />}
      {import.meta.env.VITE_ASSISTANT_DAILY === "true" && (
        <DailySchedule key={club} club={club} />
      )}
    </section>
  );
}
function Snapshot({ club, day }: { club: string; day: string }) {
  const [report, setReport] = useState<z.infer<typeof schema>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [historical, setHistorical] = useState(false);
  const [reason, setReason] = useState("");
  async function load(version?: number, correction?: string) {
    setBusy(true);
    setReport(undefined);
    setError("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const scope = { p_club: club, p_day: day };
      const expected = report?.revision;
      const response = correction
        ? await supabase.rpc("assistant_correct_support_day" as never, {
          ...scope, p_expected: expected, p_request: crypto.randomUUID(), p_reason: correction,
        } as never)
        : version
        ? await supabase.rpc("assistant_support_version" as never, { ...scope, p_revision: version } as never)
        : await supabase.rpc("assistant_owner_support" as never, scope as never);
      if (response.error?.code === "40001") {
        setError("Báo cáo đã thay đổi. Hãy mở lại bản mới nhất trước khi điều chỉnh.");
        return;
      }
      if (response.error) {
        if (response.error.code === "22023") {
          setError(
            "Kiểm tra múi giờ CLB và thời điểm tạo báo cáo từ 07:00 hôm sau.",
          );
          return;
        }
        if (response.error.code === "42501") {
          setError("Chỉ chủ CLB có quyền xem báo cáo này.");
          return;
        }
        throw Error();
      }
      const value = schema.parse(response.data);
      if (value.day !== day || (version && value.revision !== version) ||
        (correction && (!expected || value.revision !== expected + 1 || value.correctionReason !== correction))) throw Error();
      setHistorical(Boolean(version));
      setReason("");
      setReport(value);
    } catch {
      setError("Chưa xác minh được số liệu. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="text-sm text-emerald-100/80">
        {day}{" "}
        · 06:00 đến 06:00 hôm sau theo giờ CLB. Báo cáo có thể tạo từ 07:00 hôm
        sau.
      </p>
      {!report && (
        <button
          type="button"
          disabled={busy}
          onClick={() => load()}
          className="min-h-11 rounded-xl bg-emerald-300 px-4 font-semibold text-emerald-950"
        >
          {busy ? "Đang tải…" : "Xem báo cáo CSKH"}
        </button>
      )}
      {error && <p role="alert" className="text-amber-200">{error}</p>}
      {report && (
        <>
          <p className="text-sm">{report.timezone} · Bản {report.revision}{historical && " · Lịch sử"}</p>
          <SnapshotCosts key={"costs-" + report.revision} value={report.modelCosts}
            closed={report.sources.closed.filter(id => !report.closedForRelink?.includes(id))}
            verified={report.verifiedCases} />
          {report.correctionReason && <p>Lý do điều chỉnh · {({
            late_event: "Dữ liệu đến muộn", reconciliation: "Đối soát", source_fix: "Sửa dữ liệu nguồn",
          })[report.correctionReason]}</p>}
          <div className="flex flex-wrap gap-3">
            {report.revision > 1 && <button type="button" className="min-h-11 underline"
              onClick={() => load(report.revision - 1)}>Xem bản trước</button>}
            {historical && <button type="button" className="min-h-11 underline"
              onClick={() => load()}>Về bản mới nhất</button>}
          </div>
          {!historical && <details>
            <summary className="cursor-pointer">Điều chỉnh báo cáo CSKH</summary>
            <p className="my-2 text-sm">Tính lại từ dữ liệu nguồn trong cùng ngày vận hành. Bản cũ được giữ nguyên.</p>
            <select aria-label="Lý do điều chỉnh" className="min-h-11 rounded bg-background px-2"
              value={reason} onChange={e => setReason(e.target.value)}>
              <option value="">Chọn lý do</option>
              <option value="late_event">Dữ liệu đến muộn</option>
              <option value="reconciliation">Đối soát</option>
              <option value="source_fix">Sửa dữ liệu nguồn</option>
            </select>
            <button type="button" disabled={!reason || busy} className="min-h-11 px-3 underline disabled:opacity-50"
              onClick={() => load(undefined, reason)}>Xác nhận tạo bản {report.revision + 1}</button>
          </details>}
          <div className="rounded-xl bg-emerald-300/10 p-4">
            <strong className="text-xl">
              {report.backlog} phiếu còn tồn lúc 06:00
            </strong>
            {report.followups ? <details>
              <summary className="cursor-pointer py-2">Khách xác nhận tiếp nối phiếu cũ trong ngày · {Object.keys(report.followups).length} phiếu</summary>
              <ul className="max-h-40 overflow-auto break-all text-xs">
                {Object.entries(report.followups).map(([ticket,previous])=>
                  <li key={ticket}>Phiếu mới {ticket} · Phiếu cũ {previous}</li>)}
              </ul>
            </details> : <p>Chưa có dữ liệu phiếu tiếp nối.</p>}
            <p>
              {report.oldestWaitingSeconds === null ? "Không có phiếu chờ" : (
                <>
                  Chờ lâu nhất ·{" "}
                  <strong>{duration(report.oldestWaitingSeconds)}</strong>
                </>
              )}
            </p>
          </div>
          <p className="text-sm text-emerald-100/80">
            Mở từng mục để xem mã phiếu hoặc mã yêu cầu gửi tin.
          </p>
          <ShiftHistory key={"shifts-" + report.revision} rows={report.shiftActivity} zone={report.timezone} />
          <AssignmentHistory key={"assignments-" + report.revision} rows={report.assignments} zone={report.timezone} />
          {keys.map((k) => (
            <details key={k} className="border-t border-white/10">
              <summary className="cursor-pointer py-3">
                <strong className="float-right tabular-nums">
                  {report[k]}
                </strong>
                {labels[k]}
              </summary>
              <ul className="max-h-44 overflow-auto break-all text-xs">
                {report.sources[k].map((id) => (
                  <li key={id} className="py-1 font-mono">{id}</li>
                ))}
              </ul>
            </details>
          ))}
          {report.closedForRelink ? (
            <details className="border-t border-white/10">
              <summary className="cursor-pointer py-3">
                <strong className="float-right tabular-nums">
                  {report.closedForRelink.length}
                </strong>
                Trong đó, đóng do đổi liên kết
              </summary>
              <ul className="max-h-44 overflow-auto break-all text-xs">
                {report.closedForRelink.map((id) => (
                  <li key={id} className="py-1 font-mono">{id}</li>
                ))}
              </ul>
            </details>
          ) : <p>Chưa có dữ liệu đóng do đổi liên kết</p>}
          <p className="text-xs">Số phiếu đóng không thể hiện số yêu cầu khách xác nhận đã giải quyết.</p>
          <Bundles value={report.bundles} start={report.start} end={report.endExclusive} zone={report.timezone} />
          <h3 className="pt-3 font-semibold">Đặt dịch vụ qua bot</h3>
          {report.bookings
            ? <BookingSummary value={report.bookings} />
            : <p>Chưa có dữ liệu đặt dịch vụ</p>}
          <h3 className="pt-3 font-semibold">Đã sử dụng trong ngày</h3>
          <DailyUsage value={report.serviceUsage} start={report.start} end={report.endExclusive} />
          <h3 className="pt-3 font-semibold">Yêu cầu hủy phòng và xe</h3>
          {report.cancellations
            ? <CancellationSummary value={report.cancellations} />
            : <p>Chưa có dữ liệu hủy phòng và xe</p>}
          <h3 className="pt-3 font-semibold">Khách quay lại</h3>
          {report.returns ? <ReturnSummary groups={report.returns} services={report.returnScope === "services"} /> : <p>Chưa có dữ liệu quay lại</p>}
          <h3 className="pt-3 font-semibold">Gọi món qua bot</h3>
          {report.food
            ? <FoodSummary food={report.food} />
            : <p>Chưa có dữ liệu gọi món</p>}
          <FoodSales value={report.foodSales} />
          <h3 className="pt-3 font-semibold">Đăng ký giải</h3>
          {report.registrations
            ? (
              <>
                <p className="text-sm text-emerald-100/80">
                  Tính các lượt tạo trong ngày, kể cả lượt đã hủy. Mỗi người
                  chơi có một mã đăng ký đại diện. Khoản thu tính đến 06:00,
                  chưa trừ hoàn tiền.
                </p>
                <PaidSeats registrations={report.registrations} zone={report.timezone} />
                <BotTours key={report.revision} club={club} day={day} revision={report.revision}
                  bot={report.registrations.bot} sources={report.registrations.botTours}
                  onDenied={() => {
                    setReport(undefined);
                    setError("Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.");
                  }}
                />
                {regKeys.map((k) => (
                  <details key={k} className="border-t border-white/10">
                    <summary className="cursor-pointer py-3">
                      <strong className="float-right pl-2 tabular-nums">
                        {report.registrations[k].length}
                      </strong>
                      {regLabels[k]}
                    </summary>
                    <ul className="max-h-44 overflow-auto break-all text-xs">
                      {report.registrations[k].map((id) => (
                        <li key={id} className="py-1 font-mono">{id}</li>
                      ))}
                    </ul>
                  </details>
                ))}
              </>
            )
            : <p>Bản báo cáo này chưa có dữ liệu đăng ký.</p>}
          {report.faqReview && report.feedback && report.feedback.unresolved.length > 0 && (
            <section className="space-y-2 border-t border-white/10 pt-3">
              <h3 className="font-semibold">Tài liệu cần rà soát</h3>
              <p className="text-sm text-emerald-100/80">
                Khách báo chưa giải quyết trong ngày, kể cả với câu trả lời trước đó.
                Một câu trả lời có thể dùng nhiều bài. Cần kiểm tra nội dung trước khi kết luận có lỗi.
              </p>
              {report.faqReview.map(row => (
                <details key={JSON.stringify([row.locale,row.article_id,row.revision])}>
                  <summary className="cursor-pointer break-words py-2">
                    {row.article_id} · Bản {row.revision} · {row.locale} · {row.events.length} phản hồi
                  </summary>
                  <p>Đề nghị kiểm tra {({
                    schedule:"lịch giải", policy:"nội quy", menu:"thực đơn",
                    transport:"lịch xe", room:"thông tin phòng",
                  })[row.topic]} trong phiên bản đã gửi.</p>
                  <ul className="max-h-44 overflow-auto text-xs">{row.events.map(id => <li key={id}>{id}</li>)}</ul>
                </details>
              ))}
              <p>Phản hồi chưa truy được bài · {report.feedback.unresolved.length -
                new Set(report.faqReview.flatMap(row => row.events)).size}</p>
            </section>
          )}
          {report.timing && <Timing value={report.timing} />}
          {report.verifiedCases && <details>
            <summary className="cursor-pointer py-2">Phiếu AI được khách xác nhận đủ điều kiện đo · {Object.keys(report.verifiedCases).length}</summary>
            <p>Chỉ tính câu trả lời có một nguồn, được xác nhận trong ngày. Loại các xác nhận chồng thời gian và trường hợp chuyển nhân viên trước giờ chốt.</p>
            <ul className="break-all text-xs">{Object.entries(report.verifiedCases).map(([id,event])=>
              <li key={id}>{id} · Tin {event}</li>)}</ul>
          </details>}
          <Work key={"work:"+report.revision} club={club} day={day} revision={report.revision}
            verified={report.verifiedCases} ids={[...report.sources.closed.filter(id=>!report.closedForRelink?.includes(id)),
              ...Object.keys(report.verifiedCases ?? {})]} />
          <AnswerReview key={report.revision} club={club} ids={[...new Set([
            ...(report.feedback?.unresolved ?? []), ...(report.activity?.answers ?? []),
          ])]} />
          {report.quality && <section className="space-y-2 border-t border-white/10 pt-3">
            <h3 className="font-semibold">Chất lượng theo ngôn ngữ</h3>
            <p className="text-sm text-emerald-100/80">
              Chỉ tính tin Telegram đã nhận gửi trước 06:00. Kết quả do khách xác nhận
              cho câu trả lời trong ngày, tính đến lúc chốt.
            </p>
            {!Object.keys(report.quality).length && <p>Chưa có tin đủ điều kiện.</p>}
            {Object.entries(report.quality).map(([locale,q]) => (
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
          </section>}
          {report.invitations && <Invitations sent={report.invitations.sent} confirmed={report.invitations.confirmed} rated={report.invitations.rated} unresolved={report.invitations.unresolved} unknown={report.invitations.unknown}/>}
          {report.feedback && (
            <section className="space-y-2 rounded-xl border border-white/10 p-3">
              <h3 className="font-semibold">Phản hồi về câu trả lời của bot</h3>
              <p className="text-sm">
                Theo ngày khách phản hồi. Mỗi câu trả lời được đánh giá một lần
                cho từng mục.
              </p>
              <p>
                {report.feedback.csat === null
                  ? "Chưa có điểm hài lòng"
                  : "CSAT " + report.feedback.csat.toLocaleString("vi-VN") +
                    "/5 · " + Object.keys(report.feedback.ratings).length +
                    " lượt chấm"}
              </p>
              <details>
                <summary className="cursor-pointer py-2">
                  Đã giải quyết · {report.feedback.resolved.length}{" "}
                  / Chưa giải quyết · {report.feedback.unresolved.length}
                </summary>
                <ul className="max-h-44 overflow-auto break-all text-xs">
                  {[
                    ...new Set([
                      ...report.feedback.resolved,
                      ...report.feedback.unresolved,
                      ...Object.keys(report.feedback.ratings),
                    ]),
                  ].map((id) => (
                    <li key={id}>
                      {id} · {report.feedback.resolved.includes(id)
                        ? "Đã giải quyết"
                        : report.feedback.unresolved.includes(id)
                        ? "Chưa giải quyết"
                        : "Chưa xác nhận"} {report.feedback.ratings[id] &&
                        "· " + report.feedback.ratings[id] + "/5"}
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          )}
          <h3 className="pt-3 font-semibold">Hoạt động của bot Telegram</h3>
          <section className="space-y-2 border-t border-white/10 pt-3">
            <h3 className="font-semibold">Telegram · Tin riêng và bài đăng</h3>
            {report.privateCampaigns ? <div className="space-y-2 rounded-xl border border-white/10 p-3">
              <h4 className="font-semibold">Chiến dịch gửi riêng</h4>
              <p>{report.privateCampaigns.accepted.length} tin được Telegram xác nhận gửi · {report.privateCampaigns.accounts.length} tài khoản VinPoker</p>
              <p>Phản hồi trực tiếp · {report.privateCampaigns.responded.length} tài khoản · {report.privateCampaigns.accounts.length
                ? (report.privateCampaigns.responded.length/report.privateCampaigns.accounts.length).toLocaleString("vi-VN",{style:"percent",maximumFractionDigits:1})
                : "Chưa tính được tỷ lệ"}</p>
              <p className="text-sm">Mỗi tài khoản tính một lần cho các chiến dịch gửi trong ngày. Chỉ tính phản hồi văn bản trực tiếp ghi nhận trước 06:00 hôm sau.</p>
              {(["accepted","accounts","responded"] as const).map(key=>report.privateCampaigns![key].length>0 &&
                <details key={key}>
                  <summary className="cursor-pointer py-2">{({accepted:"Mã lượt gửi",accounts:"Lượt gửi đầu tiên mỗi tài khoản",responded:"Lượt gửi có phản hồi đầu tiên"})[key]}</summary>
                  <ul className="max-h-40 overflow-auto break-all text-xs">
                    {report.privateCampaigns![key].map(id=><li key={id}>{id}</li>)}
                  </ul>
                </details>)}
            </div> : <p>Bản này chưa có số liệu chiến dịch gửi riêng.</p>}
            {report.telegramReach ? <>
              <p className="text-sm text-emerald-100/80">
                Tính theo thời điểm Telegram xác nhận gửi. Một tài khoản chỉ tính một lần trong ngày.
                Chưa có dữ liệu đọc tin hoặc số người xem bài đăng.
              </p>
              {([
                ["Tài khoản được bot trả lời riêng", report.telegramReach.privatePeers],
                ["Tin trả lời riêng đã gửi", report.telegramReach.privateReplies],
                ["Bài tiếp thị đã đăng lên nhóm hoặc kênh", report.telegramReach.channelPosts],
              ] as const).map(([label, refs]) => (
                <details key={label}>
                  <summary className="cursor-pointer py-2">{label} · {refs.length}</summary>
                  <ul className="max-h-44 overflow-auto break-all text-xs">
                    {refs.map(ref => <li key={ref}>{ref}</li>)}
                  </ul>
                </details>
              ))}
            </> : <p>Bản này chưa có thống kê gửi tin Telegram.</p>}
          </section>
          {report.activity
            ? (
              <>
                <p className="text-sm text-emerald-100/80">
                  Tính theo thời điểm xếp hàng gửi. Mỗi tài khoản có một mã sự
                  kiện đại diện. Telegram nhận tin chưa chứng minh khách đã đọc
                  hoặc vấn đề đã được giải quyết.
                </p>
                {activityKeys.map((k) => (
                  <details key={k} className="border-t border-white/10">
                    <summary className="cursor-pointer py-3">
                      <strong className="float-right pl-2 tabular-nums">
                        {report.activity[k].length}
                      </strong>
                      {activityLabels[k]}
                    </summary>
                    <ul className="max-h-44 overflow-auto break-all text-xs">
                      {report.activity[k].map((id) => (
                        <li key={id} className="py-1 font-mono">{id}</li>
                      ))}
                    </ul>
                  </details>
                ))}
              </>
            )
            : <p>Bản báo cáo này chưa có dữ liệu bot.</p>}
        </>
      )}
    </>
  );
}
function DailySchedule({ club }: { club: string }) {
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function update() {
    setBusy(true);
    setFailed(false);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.rpc(
        "assistant_daily_schedule" as never,
        {
          p_club: club,
          p_enabled: enabled === undefined ? null : !enabled,
        } as never,
      );
      if (error || typeof data !== "boolean") throw Error();
      setEnabled(data);
    } catch {
      setEnabled(undefined);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div aria-live="polite" className="space-y-2 border-t border-white/10 pt-3">
      <p className="text-sm text-emerald-100/80">
        Tạo báo cáo ngày hôm trước từ 07:00 theo giờ CLB. Lịch này chỉ lưu báo
        cáo trên web, chưa gửi Telegram.
      </p>
      {failed && (
        <p role="alert">
          Chưa xác minh được lịch. Kiểm tra quyền chủ CLB và múi giờ, rồi thử
          lại.
        </p>
      )}
      <button
        type="button"
        onClick={update}
        disabled={busy}
        className="min-h-11 rounded-xl border border-emerald-300/40 px-3 text-sm font-semibold text-emerald-200"
      >
        {busy
          ? "Đang kiểm tra…"
          : enabled === undefined
          ? "Quản lý lịch tự động"
          : enabled
          ? "Tắt tạo báo cáo hằng ngày"
          : "Bật tạo báo cáo hằng ngày"}
      </button>
    </div>
  );
}

function Invitations(i:{sent:string[];unknown:string[];confirmed:string[];unresolved:string[];rated:string[]}){
  const n=i.sent.length;
  const rate=(v:number)=> v+"/"+n+" · "+(v/n).toLocaleString("vi-VN",{style:"percent",maximumFractionDigits:1});
  return <section className="space-y-2 border-t border-white/10 pt-3">
    <h3 className="font-semibold">Phản hồi theo lời mời đánh giá</h3>
    <p className="text-sm">Tính theo tin có nút đánh giá gửi thành công trong ngày và phản hồi trước 06:00 hôm sau. Một khách có thể nhận nhiều lời mời.</p>
    {n ? <>
      <p>Trả lời câu hỏi giải quyết · {rate(i.confirmed.length+i.unresolved.length)}</p>
      <p>Xác nhận đã giải quyết · {rate(i.confirmed.length)}</p>
      <p>Đã chấm sao · {rate(i.rated.length)}</p>
    </> : <p>Chưa có lời mời đủ bằng chứng để tính tỷ lệ.</p>}
    <details><summary className="cursor-pointer">Đối chiếu {n} lời mời · {i.unknown.length} tin thiếu bằng chứng</summary>
      <ul className="max-h-44 overflow-auto text-xs">
        {i.sent.map(id=><li key={id}>{id} · {i.confirmed.includes(id)?"Đã giải quyết":i.unresolved.includes(id)?"Chưa giải quyết":"Chưa trả lời"}{i.rated.includes(id)?" · Đã chấm sao":""}</li>)}
        {i.unknown.map(id=><li key={id}>{id} · Chưa xác minh lời mời</li>)}
      </ul>
    </details>
  </section>;
}
