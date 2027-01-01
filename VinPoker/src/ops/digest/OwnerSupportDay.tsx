import { percentage } from "../../../supabase/functions/telegram-player-assistant/ownerMetrics";
import { validClubDay } from "./ownerDigestV2";
import { verifiedSeats } from "./OwnerSupportDayOrders";
import OwnerDigestSources, { matchesCrmSource } from "./OwnerDigestSources";
import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";
import { LanguageQuality, qualityMatchesSources, qualitySchema } from "./OwnerSupportDayQuality";
import { Invitations, invitationSchema } from "./OwnerSupportDayInvitations";
import ReplyDelivery from "./OwnerSupportDayReplyDelivery";
import Reminders from "./OwnerSupportDayReminders";
import SlaAtClose, { readSlaAtClose } from "./OwnerSupportDaySla";
import OwnerReach, { reachFields, validFollowup } from "./OwnerSupportDayReach";
import { FlightReview, EntryCheckins, CustomerRatings, feedbackSchema, RegistrationSources, registrationSchema, bookings, foodSchema, PaidSeats, BookingSummary, FoodSummary } from "./OwnerSupportDayOrders";
import Bundles from "./OwnerSupportDayBundles";
import OwnerSupportDayPeriod, { type PeerRef } from "./OwnerSupportDayPeriod";
import BotTours, { DealerBasePay } from "./OwnerSupportDayTours";
import FoodSales,{MorningFood} from "./OwnerSupportDayFoodSales";
import Queue, { Policy } from "./OwnerSupportDayQueue";
import { Timing, timingSchema, timingMatchesSources } from "./OwnerSupportDayTiming";
import Work, { FrozenWork } from "./OwnerSupportDayWork";
import { effortLabel, shift, verifyWork } from "./ownerWorkEvidence";
import IntakeCosts from "./OwnerSupportDayIntakeCosts";
import Costs, { SnapshotCosts } from "./OwnerSupportDayCosts";
import AnswerReview from "./OwnerSupportDayReview";
import Inventory from "./OwnerSupportDayInventory";
import { useEffect, useMemo, useRef, useState } from "react";
import { digestScrollBlock, type SupportGroup } from "@/lib/digestNavigation";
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
const reopenSchema = z.object({
  eligible: ids,
  reopened: z.record(ids.element,ids.element),
  unobserved: ids,
}).refine(({eligible,reopened,unobserved}) => {
  const measured = new Set(eligible);
  const all = [...eligible, ...unobserved, ...Object.values(reopened)];
  return new Set(all).size === all.length && Object.keys(reopened).every(id => measured.has(id));
});

function StaffReopenWindow({value}:{value:unknown}) {
  const parsed = reopenSchema.safeParse(value);
  if (!parsed.success) return <p>Mở lại trong 7 ngày · Chưa xác minh được dữ liệu</p>;
  const {eligible,reopened,unobserved} = parsed.data;
  const total = eligible.length;
  const n = Object.keys(reopened).length;
  const summary = total
    ? n + "/" + total + " yêu cầu do nhân viên xử lý · " +
      percentage(n, total)
    : "Chưa có yêu cầu do nhân viên xử lý đủ thời gian theo dõi";
  return <details data-morning="reopen-7">
    <summary className="cursor-pointer py-2">Mở lại trong 7 ngày · {summary}</summary>
    <p className="text-sm">Chỉ tính yêu cầu đủ 168 giờ trong ngày báo cáo kể từ lần đóng đầu tiên. Khách phải xác nhận tiếp nối trước khi hết hạn. Không tính phiếu đóng do đổi liên kết.</p>
    <p className="my-1 text-sm">Loại khỏi mẫu vì thiếu bằng chứng theo dõi liên tục · {unobserved.length}</p>
    <ul className="max-h-40 overflow-auto break-all text-xs">
      {eligible.map(id => <li key={id}>Phiếu gốc {id} · {reopened[id] ? "Tiếp nối "+reopened[id] : "Không ghi nhận mở lại"}</li>)}
      {unobserved.map(id => <li key={id}>Thiếu bằng chứng theo dõi · {id}</li>)}
    </ul>
  </details>;
}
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
const lookupLabels = {
  accounts: "Tài khoản VinPoker đã liên kết",
  ticket: "Vé và ghế thi đấu",
  food: "Đơn món",
  journey: "Hành trình phòng và xe",
};
const lookupSchema = z.object({ accounts: ids.min(1), ticket: ids, food: ids, journey: ids })
  .refine(({ accounts, ticket, food, journey }) => {
    const all = new Set([...ticket, ...food, ...journey]);
    return all.size === ticket.length + food.length + journey.length &&
      new Set(accounts).size === accounts.length && accounts.every(id => all.has(id));
  });

function PrivateLookups({ value }: { value: unknown }) {
  if (value === undefined) return null;
  const parsed = lookupSchema.safeParse(value);
  if (!parsed.success) return <p>Tra cứu riêng · Cần đối soát mã sự kiện.</p>;
  const data = parsed.data;
  return <section data-morning="lookups" tabIndex={-1} aria-label="Tra cứu riêng" className="scroll-mt-24 space-y-2 rounded-lg border border-white/10 p-3">
    <h4 className="font-semibold">Tra cứu riêng đã ghi nhận</h4>
    <p className="text-sm text-emerald-100/80">
      Mỗi tài khoản có một mã đại diện. Các lượt bên dưới đã được Telegram nhận.
      Khách có thể đã hỏi đáp ở mục khác. Không cộng các lượt này vào số yêu cầu đã giải quyết.
    </p>
    {(Object.keys(lookupLabels) as (keyof typeof lookupLabels)[]).map(key =>
      <details key={key} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{data[key].length}</strong>
          {lookupLabels[key]}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {data[key].map(id => <li key={id} className="py-1 font-mono">{id}</li>)}
        </ul>
      </details>)}
  </section>;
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
const outcomeLabels = {
  verified: "AI giải quyết có xác nhận",
  staff: "Đã chuyển nhân viên",
  open: "Còn mở phía AI",
  unknown: "Chưa phân loại",
};
const intakeSchema = z.record(ids.element, z.object({
  source: events.element,
  outcome: z.enum(["verified", "staff", "open", "unknown"]),
}));
function handoffStatus(report: z.infer<typeof schema>) {
  const { intakeHandoffs: links, standaloneCases: cases, staffRequestRoots: roots, sources } = report;
  if (!links || !cases || !roots) return;
  const staff = Object.keys(cases).filter(id => cases[id].outcome === "staff");
  if (Object.keys(links).length !== staff.length || new Set(Object.values(links)).size !== staff.length ||
    !staff.every(id => links[id] && roots[links[id]] === links[id])) return;
  const states = new Map<string, string>();
  for (const [items, label] of [[sources.waiting, "Chờ nhận"], [sources.assigned, "Đang xử lý"],
    [sources.closed, "Đã đóng"]] as const) {
    for (const ticket of items) {
      if (states.has(ticket)) return;
      states.set(ticket, label);
    }
  }
  const groups = new Map<string, string[]>();
  for (const [ticket, root] of Object.entries(roots)) {
    if (!states.has(ticket)) return;
    if (!groups.has(root)) groups.set(root, []);
    if (ticket === root) groups.get(root)!.unshift(ticket);
    else groups.get(root)!.push(ticket);
  }
  const active = new Map<string, string[]>();
  for (const id of staff) {
    const tickets = groups.get(links[id])!.filter(ticket => states.get(ticket) !== "Đã đóng");
    if (tickets.length) active.set(id, tickets);
  }
  return { active, closed: staff.length - active.size, links, groups, states };
}
function noNewCases(report:z.infer<typeof schema>) {
  const { activity, staffRequestRoots, verifiedCases } = report;
  return activity && activityKeys.every(key => activity[key].length === 0) &&
    verifiedCases && Object.keys(verifiedCases).length === 0 && staffRequestRoots && hasTicketCoverage(report);
}
function StandaloneCases({ report }: { report: z.infer<typeof schema> }) {
  if (!report.standaloneCases) {
    const quiet = noNewCases(report);
    return <div className="my-3 rounded-xl border border-white/10 p-3">
      {quiet ? <>
        <strong>0 yêu cầu độc lập qua Telegram</strong>
        <p className="text-sm">Không có yêu cầu mới để tính tỷ lệ xử lý. Phiếu từ ngày trước vẫn được tính vào số tồn nếu còn mở lúc 06:00.</p>
      </> : <p>Yêu cầu độc lập qua Telegram · Chưa đủ dữ liệu</p>}
    </div>;
  }
  const entries = Object.entries(report.standaloneCases);
  const status = handoffStatus(report);
  const pending = entries.filter(([id, row]) => row.outcome === "open" || status?.active.has(id));
  return <section data-morning="cases" tabIndex={-1} className="my-3 rounded-xl border border-white/10 p-3">
    <strong>{entries.length} yêu cầu độc lập qua Telegram</strong>
    <p className="text-sm">Tính theo mã yêu cầu bắt đầu trong ngày, chốt lúc 06:00. Không gồm tin trả lời theo luồng, lượt làm rõ hay phiếu tiếp nối đã xác nhận.</p>
    {status ? <div className="my-2 rounded-lg bg-white/5 p-2 text-sm">
      {pending.length ? <details>
        <summary className="cursor-pointer py-2 font-semibold">Yêu cầu mới còn mở đã xác định · {pending.length}</summary>
        <ul className="max-h-64 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
          {pending.map(([id, row]) => <li key={id} className="py-2">
            <strong>{row.outcome === "open" ? "Phía AI" : "Nhân viên"} · Nguồn {row.source}</strong>
            <p className="text-xs text-white/80">Yêu cầu {id}</p>
            {status.active.get(id)?.map(ticket => <p key={ticket} className="mt-1 text-xs">
              {status.states.get(ticket)} · {ticket}
            </p>)}
          </li>)}
        </ul>
      </details> : <strong>Yêu cầu mới còn mở đã xác định · 0</strong>}
      <p>Phía AI còn {pending.length - status.active.size} · Nhân viên còn {status.active.size}</p>
      <p>Trong nhóm đã chuyển, {status.closed} yêu cầu đã đóng hết phiếu.</p>
    </div> : entries.some(([, row]) => row.outcome === "staff") &&
      <p>Trạng thái sau chuyển · Chưa đủ dữ liệu</p>}
    <IntakeCosts chatDay={report.chatDay} direct={report.directTurns} value={report.intakeUsage} cases={report.standaloneCases} resolved={report.feedback?.resolved} />
    {Object.entries(outcomeLabels).map(([key, label]) => {
      const rows = entries.filter(([, row]) => row.outcome === key);
      const summary = label + " · " + rows.length + " (" + percentage(rows.length, entries.length) + ")";
      return rows.length ? <details key={key} data-morning={"case-"+key}>
        <summary className="cursor-pointer py-2">{summary}</summary>
        <ul className="max-h-56 space-y-2 overflow-auto text-xs [overflow-wrap:anywhere]">
          {rows.map(([id, row]) => <li key={id}>Yêu cầu {id} · <span className="whitespace-nowrap">Nguồn {row.source}</span>
            {status && row.outcome === "staff" && status.groups.get(status.links[id])?.map(ticket =>
              <p key={ticket} className="mt-1">{ticket === status.links[id] ? "Phiếu gốc" : "Phiếu tiếp nối"} · {status.states.get(ticket)}
                <span className="block text-white/75">{ticket}</span></p>)}
          </li>)}
        </ul>
      </details> : <p key={key} className="py-2">{summary}</p>;
    })}
  </section>;
}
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
const servedSchema = z.object({
  supportOnly: events,
  lookupOnly: ids,
  both: z.array(z.object({ support: events.element, lookup: ids.element })),
});

function dailyOrders(report: z.infer<typeof schema>) {
  const { registrations, bookings: travel, food } = report;
  const groups = [
    { label: "Đăng ký", ids: registrations?.bot },
    { label: "Phòng", ids: travel && Object.keys(travel.rooms) },
    { label: "Xe", ids: travel?.rides },
    { label: "F&B", ids: food?.created },
  ];
  const missing = groups.filter(group => !group.ids);
  const total = missing.length ? null : groups.reduce((sum, group) => sum + (group.ids?.length ?? 0), 0);
  return {groups,missing,total};
}

function DailyBotOrders({ report }: { report: z.infer<typeof schema> }) {
  const [showSources, setShowSources] = useState(false);
  const {groups,missing,total}=dailyOrders(report);
  return <section aria-label="Đơn bot tạo trong ngày" className="space-y-3 rounded-xl border border-white/10 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Đơn bot tạo trong ngày</h3>
      <strong className="text-lg tabular-nums">{total === null ? "Chưa đủ dữ liệu" : total + " đơn"}</strong>
    </div>
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {groups.map(({ label, ids }) => <div key={label} className="rounded-lg bg-emerald-300/10 px-3 py-2">
        <dt className="text-sm">{label}</dt>
        <dd className="text-xl font-semibold tabular-nums">{ids?.length ?? "—"}</dd>
      </div>)}
    </dl>
    {missing.length > 0 && <p className="text-sm text-amber-200">Thiếu dữ liệu {missing.map(g => g.label).join(", ")}.</p>}
    <p className="text-sm text-emerald-100/80">
      Mỗi mã đơn tính một lần, kể cả đơn đã hủy. Phòng và xe chỉ tính khi đã xác nhận đặt.
      Một hành trình có thể gồm nhiều đơn.
    </p>
    {groups.some(g => g.ids?.length) && <details data-morning="orders" onToggle={e => setShowSources(e.currentTarget.open)}>
      <summary className="cursor-pointer py-3">Xem mã đơn theo dịch vụ</summary>
      {showSources && groups.map(({ label, ids }) => ids?.length ? <div key={label} className="border-t border-white/10 py-2">
        <h4 className="text-sm font-semibold">{label} · {ids.length}</h4>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {ids.map(id => <li key={id} className="py-1 font-mono">{id}</li>)}
        </ul>
      </div> : null)}
    </details>}
  </section>;
}

function acceptedPeers(report:z.infer<typeof schema>) {
    const peers = events.safeParse(report.supportAccepted);
    const a = report.activity;
    const accepted = a && new Set([...a.answers, ...a.offers, ...a.decisions, ...a.clarifications]);
    if (!peers.success || !a || !accepted || peers.data.length > a.contacts.length ||
      Boolean(peers.data.length) !== Boolean(accepted.size) ||
      new Set(peers.data).size !== peers.data.length || peers.data.some(id => !accepted.has(id))) {
      return;
    }
    return peers;
}
const guestSchema=z.object({
  linked:z.array(z.array(z.union([events.element,ids.element])).min(1)),
  unlinked:z.array(events.min(1)),
});
function readGuestReach(report:z.infer<typeof schema>) {
  const a=report.activity;
  if (!a || !report.guestReach) return;
  const parsed=guestSchema.safeParse(report.guestReach);
  if (!parsed.success) return;
  const {linked,unlinked}=parsed.data;
  const expected=new Set([...a.answers,...a.offers,...a.decisions,...a.clarifications]);
  if (report.privateLookups!==undefined) {
    const served=servedGroups(report);
    if (!served || unlinked.length>served[0][1].length+served[2][1].length) return;
    const p=lookupSchema.parse(report.privateLookups);
    const receipts=new Set([...p.ticket,...p.food,...p.journey]);
    const representatives=new Set(p.accounts);
    if (linked.some(group=>group.filter(id=>representatives.has(id)).length!==Number(group.some(id=>receipts.has(id))))) return;
    for (const id of receipts) expected.add(id);
  } else {
    const peers=acceptedPeers(report);
    if (report.telegramServed!==undefined || !peers || unlinked.length>peers.data.length ||
      (!linked.length && unlinked.length!==peers.data.length)) return;
  }
  for (const group of [...linked,...unlinked]) {
    for (const id of group) if (!expected.delete(id)) return;
  }
  if (expected.size) return;
  return parsed.data;
}
function GuestReach({guests,combined}:{guests:z.infer<typeof guestSchema>;combined:boolean}) {
  const rows=(groups:string[][])=><ol className="max-h-52 list-inside list-decimal divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
    {groups.map(group=><li className="py-2 text-xs" key={group[0]}>{group.join(" · ")}</li>)}
  </ol>;
  return <details data-morning="guests" className="space-y-2 rounded-lg border border-white/10 p-3 text-sm">
    <summary className="scroll-mt-24 cursor-pointer py-2 font-semibold">Tài khoản VinPoker đã phục vụ · {guests.linked.length}</summary>
    <p>{combined?"CSKH và tra cứu riêng":"Chỉ CSKH, chưa gộp tra cứu riêng"}. Mỗi dòng gom các mã phản hồi của một tài khoản VinPoker, kể cả khi đổi Telegram.</p>
    {rows(guests.linked)}
    <h4 className="font-semibold">Telegram có lượt chưa ghép · {guests.unlinked.length}</h4>
    <p>Không cộng hai nhóm. Một tài khoản Telegram có thể nhận phản hồi cả trước và sau khi liên kết.</p>
    {rows(guests.unlinked)}
  </details>;
}

function ServedAccounts({ report }: { report: z.infer<typeof schema> }) {
  if (report.telegramServed === undefined) {
    if (report.supportAccepted === undefined) return null;
    const peers=acceptedPeers(report);
    if (!peers) return <p>Tài khoản CSKH · Cần đối soát mã sự kiện.</p>;
    return <section aria-label="Phản hồi CSKH qua Telegram" className="space-y-2 rounded-lg border border-white/10 p-3">
      <h4 className="font-semibold">Telegram đã nhận phản hồi CSKH cho {peers.data.length} tài khoản</h4>
      <p className="text-sm text-emerald-100/80">
        Mỗi tài khoản chỉ tính một lần trước giờ chốt. Chưa đủ dữ liệu để gộp các lượt tra cứu riêng.
        Telegram nhận tin chưa có nghĩa khách đã đọc.
      </p>
      <details data-morning="support">
        <summary className="cursor-pointer py-2">Mã phản hồi đại diện</summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {peers.data.map(id => <li key={id} className="py-1 font-mono">{id}</li>)}
        </ul>
      </details>
    </section>;
  }
  const groups=servedGroups(report);
  if (!groups) return <p>Tài khoản Telegram · Cần đối soát mã sự kiện.</p>;
  return <section data-morning="served" tabIndex={-1} aria-label="Tài khoản Telegram đã có phản hồi" className="space-y-2 rounded-lg border border-white/10 p-3">
    <h4 className="font-semibold">Telegram đã nhận phản hồi cho {groups.reduce((n,[,rows])=>n+rows.length,0)} tài khoản</h4>
    <p className="text-sm text-emerald-100/80">
      Mỗi tài khoản Telegram chỉ tính một lần. Gồm tin CSKH xếp hàng trong ngày và được nhận trước giờ chốt,
      cùng các lượt tra cứu riêng đã ghi nhận. Số này không cho biết khách đã đọc tin hay chưa.
    </p>
    {groups.map(([label, rows]) => <details key={label} className="border-t border-white/10">
      <summary className="cursor-pointer py-3">
        <strong className="float-right pl-2 tabular-nums">{rows.length}</strong>{label}
      </summary>
      <ul className="max-h-44 overflow-auto break-all text-xs">
        {rows.map(id => <li key={id} className="py-1 font-mono">{id}</li>)}
      </ul>
    </details>)}
  </section>;
}
function servedGroups(report:z.infer<typeof schema>) {
  const parsed = servedSchema.safeParse(report.telegramServed);
  const lookups = lookupSchema.safeParse(report.privateLookups);
  const a = report.activity;
  if (!parsed.success || !lookups.success || !a) return;
  const { supportOnly, lookupOnly, both } = parsed.data;
  const p = lookups.data;
  const support = [...supportOnly, ...both.map(row => row.support)];
  const lookup = [...lookupOnly, ...both.map(row => row.lookup)];
  const accepted = new Set([...a.answers, ...a.offers, ...a.decisions, ...a.clarifications]);
  const receipts = new Set([...p.ticket, ...p.food, ...p.journey]);
  if (support.length > a.contacts.length || Boolean(support.length) !== Boolean(accepted.size) ||
    !lookup.length || new Set(support).size !== support.length || new Set(lookup).size !== lookup.length ||
    support.some(key => !accepted.has(key)) || lookup.some(key => !receipts.has(key))) return;
  return [
    ["Chỉ CSKH", supportOnly],
    ["Chỉ tra cứu riêng", lookupOnly],
    ["Cả hai", both.map(row => row.support + " · " + row.lookup)],
  ] as const;
}

const nightEvidence = z.array(z.object({
  proof: ids.element, order: ids.element, slot: ids.element, start: stamp,
}));
const allotmentSchema = z.object({
  capacity: count, reserved: count, matched: z.boolean(), percent: z.number().nullable(),
  slots: z.array(z.object({ id: ids.element, start: stamp, capacity: count, reserved: count, orders: ids })),
});

function RoomAllotment({ value, start, end }: { value: unknown; start: string; end: string }) {
  const parsed = allotmentSchema.safeParse(value);
  if (!parsed.success) return <p>Quỹ phòng · Chưa có dữ liệu đối chiếu</p>;
  const { slots, capacity, reserved, matched, percent } = parsed.data;
  if (new Set(slots.map(s => s.id)).size !== slots.length ||
      slots.some(s => !(Date.parse(start) <= Date.parse(s.start) && Date.parse(s.start) < Date.parse(end)) ||
        s.reserved > s.capacity || new Set(s.orders).size !== s.orders.length) ||
      slots.reduce((sum, s) => sum + s.capacity, 0) !== capacity ||
      slots.reduce((sum, s) => sum + s.reserved, 0) !== reserved) return <p>Quỹ phòng · Cần đối chiếu</p>;
  const valid = matched && slots.every(s => s.orders.length === s.reserved) &&
    percent === (capacity ? Math.round(1000 * reserved / capacity) / 10 : null);
  const label = !valid ? "Cần đối chiếu" : percent === null ? "Không có quỹ" :
    reserved + "/" + capacity + " đêm (" + percentage(reserved, capacity) + ")";
  return <details>
    <summary className="cursor-pointer py-3">Quỹ phòng đã đặt · {label}</summary>
    <p className="text-sm">Tính theo ngày bắt đầu từng đêm trong quỹ của trợ lý. Chỉ tính đơn xác nhận sau khi trừ hủy đã duyệt. Chưa phản ánh thanh toán hay lưu trú thực tế.</p>
    <ul className="max-h-60 overflow-auto text-xs">
      {slots.map(s => <li key={s.id} className="border-t border-white/10 py-2">
        <p>{new Date(s.start).toISOString().slice(0,16).replace("T", " ")} UTC · Đã đặt {s.reserved}/{s.capacity} · {s.orders.length} đơn</p>
        <p className="break-all">Mã đêm phòng · {s.id}</p>
        {s.orders.map(order => <p className="break-all" key={order}>Mã đơn · {order}</p>)}
      </li>)}
    </ul>
  </details>;
}

function RoomNights({ value, start, end }: { value: unknown; start: string; end: string }) {
  const parsed = nightEvidence.safeParse(value);
  const missing = <p>Đêm lưu trú · Chưa có dữ liệu đối chiếu</p>;
  if (!parsed.success) return missing;
  const nights = parsed.data;
  if (new Set(nights.map(n => n.proof)).size !== nights.length ||
      new Set(nights.map(n => n.order + "/" + n.slot)).size !== nights.length ||
      nights.some(n => !(Date.parse(start) <= Date.parse(n.start) && Date.parse(n.start) < Date.parse(end)))) return missing;
  if (!nights.length) return <p>Chưa có đêm lưu trú được xác minh.</p>;
  return <details>
    <summary className="cursor-pointer py-3">Đêm lưu trú đã xác minh · {nights.length}</summary>
    <p className="text-sm">Tính theo ngày vận hành của đêm đã đặt. Chủ CLB xác nhận từng đêm sau khi khách nhận phòng.</p>
    <ul className="max-h-60 overflow-auto text-xs">
      {nights.map(n => <li key={n.proof} className="border-t border-white/10 py-2">
        <p>Bắt đầu {new Date(n.start).toISOString().slice(0,16).replace("T", " ")} UTC</p>
        <dl className="space-y-1">
          <dt>Mã đơn</dt><dd className="break-all font-mono">{n.order}</dd>
          <dt>Mã đêm phòng</dt><dd className="break-all font-mono">{n.slot}</dd>
          <dt>Mã xác nhận</dt><dd className="break-all font-mono">{n.proof}</dd>
        </dl>
      </li>)}
    </ul>
  </details>;
}

const usageSchema = z.object({
  rooms: count, rides: count, accounts: count, rideSlots: z.unknown().optional(),
  roomAccounts: z.unknown().optional(), rideAccounts: z.unknown().optional(), bothServices: z.unknown().optional(),
  orders: z.array(z.object({
    id: z.string().uuid(), journey: z.string().uuid(), used: stamp,
    kind: z.enum(["room", "ride"]), first: z.boolean(), firstOfKind: z.unknown().optional(), pickup:z.unknown().optional(),
  })),
});

function RidePickups({ usage }: { usage: z.infer<typeof usageSchema> }) {
  if (!usage.rides) return null;
  const missing=<p>Chưa đủ dữ liệu tách lịch đón.</p>;
  const groups=new Map<string,string[]>();
  for(const order of usage.orders) {
    if(order.kind!=="ride") continue;
    const slot=z.string().uuid().safeParse(order.pickup);
    if(!slot.success) return missing;
    const ids=groups.get(slot.data) ?? [];
    ids.push(order.id);
    groups.set(slot.data,ids);
  }
  if(groups.size!==usage.rideSlots) return missing;
  return <details>
    <summary className="cursor-pointer py-3">Lịch đón có xác nhận lên xe · {groups.size}</summary>
    <p className="text-sm">Mỗi mã lịch đón tính một lần trong ngày, kể cả khi nhiều đơn cùng lịch. Số này không cho biết số xe đã chạy.</p>
    <ul className="max-h-64 divide-y divide-white/10 overflow-auto text-xs [overflow-wrap:anywhere]">
      {[...groups].map(([slot,ids])=><li key={slot} className="space-y-1 py-2">
        <p className="font-semibold">Lịch {slot} · {ids.length} đơn</p>
        {ids.map(id=><p key={id}>Đơn {id}</p>)}
      </li>)}
    </ul>
  </details>;
}

function ServiceAccounts({ usage }: { usage: z.infer<typeof usageSchema> }) {
  const { orders, accounts, rooms, rides, roomAccounts, rideAccounts, bothServices } = usage;
  const room = orders.filter(o => o.kind === "room" && o.firstOfKind === true);
  const ride = orders.filter(o => o.kind === "ride" && o.firstOfKind === true);
  const both = orders.filter(o => !o.first && o.firstOfKind === true);
  if (orders.some(o => typeof o.firstOfKind !== "boolean" || (o.first && !o.firstOfKind)) ||
      roomAccounts !== room.length || rideAccounts !== ride.length || bothServices !== both.length ||
      room.length > accounts || ride.length > accounts ||
      Boolean(rooms) !== Boolean(room.length) || Boolean(rides) !== Boolean(ride.length) ||
      room.length + ride.length !== accounts + both.length ||
      (rooms && !orders.find(o => o.kind === "room")?.firstOfKind) ||
      (rides && !orders.find(o => o.kind === "ride")?.firstOfKind)) {
    return <p>Chưa đủ dữ liệu tách tài khoản theo dịch vụ.</p>;
  }
  const groups = [
    { label: "Tài khoản nhận phòng", rows: room },
    { label: "Tài khoản lên xe", rows: ride },
    { label: "Dùng cả hai dịch vụ", rows: both },
  ];
  return <section aria-label="Tài khoản theo dịch vụ">
    <p className="text-sm">Mỗi tài khoản tính một lần cho từng dịch vụ. Nhóm dùng cả hai lấy đơn đầu tiên của dịch vụ thứ hai làm bằng chứng.</p>
    {groups.map(({ label, rows }) => rows.length ? <details key={label}>
      <summary className="cursor-pointer py-3">{label} · {rows.length}</summary>
      <ul className="max-h-48 overflow-auto text-xs">
        {rows.map(o => <li key={o.id} className="py-2">
          <dl className="space-y-1">
            <dt>{o.kind === "room" ? "Đơn nhận phòng" : "Đơn lên xe"}</dt>
            <dd className="break-all font-mono">{o.id}</dd>
            <dt>Mã hành trình</dt>
            <dd className="break-all font-mono">{o.journey}</dd>
          </dl>
        </li>)}
      </ul>
    </details> : <p key={label}>{label} · 0</p>)}
  </section>;
}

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
    <ServiceAccounts usage={result.data} />
    <RidePickups usage={result.data} />
    {orders.length > 0 && <details className="break-words">
      <summary>Đơn đã sử dụng · {orders.length}</summary>
      {orders.map(o => <p key={o.id} className="break-all">
        {o.kind === "room" ? "Nhận phòng" : "Lên xe"} · {o.used} · {o.first ? "Lần đầu trong ngày" : "Đã tính khách"} · Đơn {o.id} · Hành trình {o.journey}
      </p>)}
    </details>}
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
      const pct = rows.length ? percentage(count, rows.length) : null;
      return <details key={key} className="py-1">
        <summary>{key} ngày · {pct === null ? "Chưa có khách đủ kỳ" : count + "/" + rows.length + " khách · " + pct}</summary>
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
  foodMargins: z.unknown().optional(),
  foodCosts: z.unknown().optional(),
  foodSupport: z.unknown().optional(),
  foodSales: z.unknown().optional(),
  assistedFoodSales: z.unknown().optional(),
  roomAllotment: z.unknown().optional(),
  roomNightsUsed: z.unknown().optional(),
  serviceUsage: z.unknown().optional(),
  bundles: z.unknown().optional(),
  bookings: bookings.optional(),
  flightReview: z.unknown().optional(),
  entryCheckins: z.unknown().optional(),
  registrations: registrationSchema.optional(),
  invitations: invitationSchema.optional(),
  faqReview: z.array(z.object({
    article_id: z.string().min(1),
    revision: z.number().int().positive(),
    locale: z.enum(["vi","en","zh-CN","ja","ko","th"]),
    topic: z.enum(["schedule","policy","menu","transport","room"]),
    events: events.min(1).refine(list => new Set(list).size === list.length),
  })).optional(),
  feedback: feedbackSchema.optional(),
  quality: qualitySchema.optional(),
  aiBacklog: z.record(ids.element,z.object({
    source:events.element,status:z.enum(["open","review"]),carried:z.boolean(),
  })).refine(rows=>new Set(Object.values(rows).map(r=>r.source)).size===Object.keys(rows).length)
    .optional().catch(undefined),
  standaloneCases: intakeSchema.optional(),
  intakeUsage: z.unknown().optional(),
  guestReach: z.unknown().optional(),
  telegramServed: z.unknown().optional(),
  supportAccepted: z.unknown().optional(),
  reminderDelivery: z.unknown().optional(),
  slaAtClose: z.unknown().optional(),
  privateLookups: z.unknown().optional(),
  chatDay: z.unknown().optional(),
  directTurns: z.unknown().optional(),
  intakeHandoffs: z.record(ids.element, ids.element).optional(),
  staffRequestRoots: z.record(ids.element, ids.element).optional(),
  openCategories: z.unknown().optional(),
  staffReopen7: z.unknown().optional(),
  followups: z.record(ids.element,ids.element).optional(),
  shiftActivity: shiftActivity.optional(),
  assignments: assignmentSchema.optional(),
  modelCosts: z.unknown().optional(),
  ...reachFields,
  replyDelivery: z.unknown().optional(),
  activity: activity.optional(),
  revision: z.number().int().positive(),
  correctionReason: z.enum(["late_event","reconciliation","source_fix"]).optional(),
  crmSource: z.object({club:z.string().uuid(), day:z.string().date(), revision:z.number().int().positive(), readAt:stamp}).optional(),
  day: z.string(),
  timezone: z.string().min(1),
  start: stamp,
  endExclusive: stamp,
  generatedAt: stamp,
  waiting: count,
  assigned: count,
  opened: count,
  closed: count,
  verifiedSources: z.record(events.element,z.array(z.object({
    id:z.string().trim().min(1).max(128),version:z.number().int().positive()
  })).min(2).max(5).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length)).optional(),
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
  (!r.standaloneCases || (() => {
    if (!r.activity) return false;
    const rows = Object.values(r.standaloneCases);
    const eligible = new Set([...r.activity.answers, ...r.activity.offers, ...r.activity.unconfirmed]);
    const verified = new Set(Object.values(r.verifiedCases ?? {}));
    const offers = new Set(r.activity.offers);
    return rows.length > 0 && new Set(rows.map(row => row.source)).size === rows.length &&
      rows.every(row => eligible.has(row.source) &&
        (row.outcome === "verified") === verified.has(row.source) &&
        (row.outcome !== "staff" || offers.has(row.source)));
  })()) &&
  (!r.staffRequestRoots || (() => {
    const roots = r.staffRequestRoots;
    const opened = new Set(r.sources.opened);
    return opened.size === r.opened && Object.keys(roots).length === opened.size &&
      Object.entries(roots).every(([ticket, root]) =>
        opened.has(ticket) && (!opened.has(root) || roots[root] === root));
  })()) &&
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
  timingMatchesSources(r) &&
  (!r.verifiedSources || (r.verifiedCases && (() => {
    const confirmed = new Set(Object.values(r.verifiedCases));
    return Object.keys(r.verifiedSources).every(event=>confirmed.has(event));
  })())) &&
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
  qualityMatchesSources(r.quality, r.activity) &&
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
export type SupportDaySource = Pick<z.infer<typeof schema>, "day" | "timezone" | "start" | "endExclusive" | "revision" | "generatedAt" | "crmSource" | "registrations" | "foodMargins" | "foodSupport" | "foodCosts" | "foodSales" | "assistedFoodSales">;
function duration(seconds: number) {
  if (seconds < 60) return seconds + " giây";
  const hours = Math.floor(seconds / 3600);
  return (hours ? hours + " giờ " : "") + Math.floor(seconds % 3600 / 60) +
    " phút";
}
type Props = { club: string; day: string | null; digest?: OwnerDailyDigestReport; sourceRevision?: number; sourceGroup?: SupportGroup; onAccessDenied?: () => void };
export default function OwnerSupportDay(props: Props) {
  return <OwnerPanel key={props.club} {...props} />;
}

function OwnerPanel({ club, day, digest, sourceRevision, sourceGroup, onAccessDenied }: Props) {
  const [denied, setDenied] = useState(false);
  const onDenied = onAccessDenied ?? (() => setDenied(true));
  if (denied) return <section className="my-4 p-4">
    <p role="alert">Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.</p>
    <button type="button" className="min-h-11 underline" onClick={() => setDenied(false)}>Thử lại</button>
  </section>;
  return (
    <section data-support-panel className="my-4 space-y-3 rounded-2xl border border-emerald-300/20 bg-[#07100c] p-4 text-white">
      <h2 id="support-day" className="text-lg font-semibold">Chăm sóc khách hàng</h2>
      {day
        ? <Snapshot digest={digest} onDenied={onDenied} sourceRevision={sourceRevision} sourceGroup={sourceGroup} key={[club,day,sourceRevision,sourceGroup].join(":")} club={club} day={day} />
        : <p>Chọn ngày báo cáo để xem phiếu hỗ trợ.</p>}
      {day && <Policy key={"policy:"+club} club={club} />}
      {day && <Costs onDenied={onDenied} key={"costs:"+club+":"+day} club={club} day={day} />}
      {import.meta.env.VITE_ASSISTANT_INVENTORY === "true" && <Inventory club={club} />}
      {import.meta.env.VITE_ASSISTANT_DAILY === "true" && (
        <DailySchedule key={club} club={club} />
      )}
    </section>
  );
}
function hasTicketCoverage({ sources, backlog, closed }: z.infer<typeof schema>) {
  const tickets = new Set([...sources.waiting, ...sources.assigned, ...sources.closed]);
  return tickets.size === backlog + closed && sources.opened.every(id => tickets.has(id));
}
function clubBacklog(report:z.infer<typeof schema>) {
  if (!report.aiBacklog || !hasTicketCoverage(report)) return null;
  // Every new AI request still open at cutoff must have the same ID and
  // event in both snapshots. Carried work cannot stand in for a new case.
  if (report.standaloneCases) {
    for (const [id,row] of Object.entries(report.standaloneCases)) {
      const item=report.aiBacklog[id];
      if (item && (item.carried || item.source!==row.source)) return null;
      if ((row.outcome==="open") !== (item?.status==="open")) return null;
      if (item?.status==="review" && row.outcome!=="unknown") return null;
    }
  }
  const opened=new Set(report.sources.opened);
  const tickets=(ids:string[],label:string)=>ids.map(id=>({id,label,source:"",carried:!opened.has(id)}));
  const staff=[...tickets(report.sources.waiting,"Chờ nhận"),...tickets(report.sources.assigned,"Đang xử lý")];
  const ai:typeof staff=[], review:typeof staff=[];
  for (const [id,item] of Object.entries(report.aiBacklog)) {
    const open=item.status==="open";
    if (open && !item.carried && report.standaloneCases && !report.standaloneCases[id]) return null;
    (open?ai:review).push({id,source:item.source,carried:item.carried,label:open?"AI còn mở":"Cần kiểm tra"});
  }
  const all=[...staff,...ai];
  return {all,ai,staff,review,carried:all.filter(row=>row.carried)};
}

type ClubWork=NonNullable<ReturnType<typeof clubBacklog>>;
type ClubJump = {filter:"review"|"all"};
function ClubBacklog({work,jump}:{work:ClubWork;jump?:ClubJump}) {
  const summary=useRef<HTMLElement>(null);
  const [filter,setFilter]=useState<keyof ClubWork>(work.all.length?"all":"review");
  const [page,setPage]=useState(0);
  const [query,setQuery]=useState("");
  useEffect(()=>{
    if (!jump) return;
    setFilter(jump.filter);
    setQuery("");
    setPage(0);
  },[jump]);
  // A shorter tab can leave its only row below the viewport after pagination.
  useEffect(()=>{
    const el=summary.current;
    if (!el?.closest("details[open]")) return;
    const frame=requestAnimationFrame(()=>el.scrollIntoView?.({block:"start",behavior:"instant"}));
    return ()=>cancelAnimationFrame(frame);
  },[filter,jump]);
  const needle=query.trim().toLowerCase();
  const rows=needle?work[filter].filter(row=>row.id.includes(needle)||row.source.includes(needle)):work[filter];
  const size=20;
  const tabs=[["all","Tất cả tồn"],["ai","Phía AI"],["staff","Nhân viên"],
    ["carried","Từ ngày trước"],["review","Cần kiểm tra riêng"]] as const;
  const button="min-h-11 rounded-lg border border-white/20 px-3 disabled:opacity-50 aria-pressed:border-emerald-300 aria-pressed:bg-emerald-300/15";
  return <details data-morning="club-open" className="space-y-2 text-sm">
    <summary ref={summary} className="scroll-mt-24 cursor-pointer py-2 text-xl font-semibold">Tồn toàn CLB lúc 06:00 · {work.all.length}</summary>
    <p>AI còn mở · {work.ai.length} · Nhân viên · {work.staff.length}</p>
    <div role="group" aria-label="Lọc tồn toàn CLB" className="flex flex-wrap gap-2">
      {tabs.map(([key,label])=><button key={key} type="button" className={button}
        aria-pressed={key===filter} onClick={()=>{setFilter(key);setPage(0);}}>
        {label} · {work[key].length}
      </button>)}
    </div>
    {filter==="review" && <p className="text-amber-200">Các yêu cầu này chưa tính vào tổng tồn.</p>}
    <input type="search" className="min-h-11 w-full rounded-lg border border-white/20 bg-transparent px-3 text-base"
      aria-label="Tìm mã trong nhóm" placeholder="Mã yêu cầu, phiếu hoặc sự kiện" value={query}
      onChange={e=>{setQuery(e.target.value);setPage(0);}} />
    <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-2">
      {rows.length>size && <button type="button" className={button} disabled={!page} onClick={()=>setPage(page-1)}>Trang trước</button>}
      {rows.length ? <span>{page*size+1}–{Math.min((page+1)*size,rows.length)} / {rows.length}</span> :
        <span>{needle?"Không tìm thấy mã trong nhóm này.":"Không có việc trong nhóm này."}</span>}
      {rows.length>size && <button type="button" className={button} disabled={(page+1)*size>=rows.length} onClick={()=>setPage(page+1)}>Trang sau</button>}
    </div>
    <ul key={filter+page+query} className="max-h-64 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
      {rows.slice(page*size,(page+1)*size).map(row=><li key={row.label+row.id} className="py-2">
        <p>{row.label} · {row.carried?"Từ ngày trước":"Mở trong ngày"}</p>
        <span className="block text-xs text-white/80">{row.id}{row.source && " · "+row.source}</span>
      </li>)}
    </ul>
  </details>;
}

function Backlog({ report, deadlines, categories }: {
  report: z.infer<typeof schema>;
  deadlines: ReturnType<typeof readSlaAtClose>;
  categories: ReturnType<typeof readCategories>;
}) {
  const [filter,setFilter]=useState("Tất cả");
  const { sources, backlog } = report;
  if (!hasTicketCoverage(report)) return <p>Phiếu tồn lúc 06:00 · Cần đối chiếu trạng thái phiếu</p>;
  const opened = new Set(sources.opened);
  const tickets = [...sources.waiting, ...sources.assigned];
  const carried = tickets.filter(id => !opened.has(id)).length;
  if (!backlog) return <strong className="text-xl">0 phiếu còn tồn lúc 06:00</strong>;
  const waiting = new Set(sources.waiting);
  const tabs = new Map([["Tất cả",tickets],["Chờ nhận",sources.waiting]]);
  if (deadlines) tabs.set("Quá hạn",tickets.filter(id=>deadlines.byTicket.get(id)?.late));
  if (categories) tabs.set("Khiếu nại",tickets.filter(id=>categories[id]?.kind==="complaint"));
  const visible = tabs.get(filter) ?? tickets;
  return <details data-morning="backlog">
    <summary className="cursor-pointer py-2 text-xl font-semibold">{backlog} phiếu còn tồn lúc 06:00</summary>
    <p className="text-sm">Từ ngày trước · {carried} · Mở trong ngày · {backlog - carried}</p>
    <p className="my-2 text-sm">Các nhóm có thể trùng phiếu. Kiểm tra danh sách hiện tại trước khi phân công.</p>
    <div role="group" aria-label="Lọc phiếu lúc 06:00" className="flex flex-wrap gap-2">
      {[...tabs].map(([name,rows])=><button key={name} type="button" aria-pressed={filter===name}
        className="min-h-11 rounded-lg border border-white/20 px-3 text-sm aria-pressed:border-emerald-300 aria-pressed:bg-emerald-300/15"
        onClick={()=>setFilter(name)}>{name} · {rows.length}</button>)}
    </div>
    {!deadlines && <p className="mt-1 text-sm">Chưa đủ dữ liệu hạn phản hồi.</p>}
    {!categories && <p className="mt-1 text-sm">Chưa đủ dữ liệu phân loại.</p>}
    {visible.length ? <ul key={filter} className="max-h-64 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
      {visible.map(ticket => {
        const sla=deadlines?.byTicket.get(ticket);
        const category=categories?.[ticket];
        return <li key={ticket} className="space-y-1 py-2 text-sm">
          <p>{waiting.has(ticket) ? "Chờ nhận" : "Đang xử lý"} · {opened.has(ticket) ? "Mở trong ngày" : "Từ ngày trước"}</p>
          {sla && <p className={sla.late?"font-semibold text-amber-200":undefined}>{sla.label}
            {sla.deadline && " · Hạn "+sla.deadline}</p>}
          {categories && <p>{category ? (category.kind==="complaint"?"Khiếu nại":"Hỗ trợ")+" · Sự kiện "+category.event : "Chưa phân loại"}</p>}
          <span className="block text-xs text-white/80">{ticket}</span>
        </li>;
      })}
    </ul> : <p className="py-2 text-sm">Không có phiếu trong nhóm này.</p>}
  </details>;
}

function workIds(report:z.infer<typeof schema>) {
  return [...report.sources.closed.filter(id=>!report.closedForRelink?.includes(id)),
    ...Object.keys(report.verifiedCases ?? {})];
}

function periodPeerSource(data:unknown,club:string,r:PeerRef) {
  const value=schema.parse(data);
  if(value.day!==r.day || value.revision!==r.revision || !matchesCrmSource(club,value) ||
     !validClubDay(r.day,value.timezone,value.start,value.endExclusive,value.generatedAt)) return;
  if(r.kind==="ticket" || r.kind==="food" || r.kind==="journey")
    return lookupSchema.parse(value.privateLookups)[r.kind][r.position-1];
  return value.activity?.[r.kind][r.position-1];
}

function periodWorkSource(data:unknown, club:string, day:string, revision:number) {
  const value = schema.parse(data);
  if (value.day !== day || value.revision !== revision || !value.verifiedCases ||
    !validFollowup(value) || !matchesCrmSource(club,value) ||
    !validClubDay(day,value.timezone,value.start,value.endExclusive,value.generatedAt)) throw Error();
  return { ids:workIds(value), verified:value.verifiedCases };
}

function Morning({club,report,onDenied,sourceGroup,work,guests,onClubJump}:{onClubJump:(jump:ClubJump)=>void;guests:ReturnType<typeof readGuestReach>;work:ClubWork|null;sourceGroup?:SupportGroup;club:string;report:z.infer<typeof schema>;onDenied:()=>void}) {
  const [effort,setEffort]=useState<ReturnType<typeof verifyWork>|"loading"|"missing"|"failed"|null>(null);
  const ids=workIds(report);
  async function readEffort() {
    setEffort("loading");
    const {day,revision}=report;
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const r=await supabase.rpc("assistant_effort_receipt" as never,{
        p_club:club,p_day:day,p_revision:revision,
      } as never);
      if(r.status===401 || r.status===403 || r.error?.code==="42501") return onDenied();
      if(r.error) throw r.error;
      setEffort(r.data===null?"missing":verifyWork(r.data,{club,day,revision,ids,verified:report.verifiedCases},shift(day,-30),shift(day,-1)));
    } catch {setEffort("failed");}
  }
  const supportOnly=report.telegramServed===undefined;
  const served=supportOnly ? acceptedPeers(report)?.data.length :
    servedGroups(report)?.reduce((n,[,rows])=>n+rows.length,0);
  const cases=report.standaloneCases ? Object.values(report.standaloneCases) : noNewCases(report)?[]:undefined;
  const count=(key:string)=>cases?.filter(row=>row.outcome===key).length;
  const seats=report.registrations && verifiedSeats(report.registrations);
  const waiting=seats && Object.values(seats.data.states).filter(s=>s==="waiting").length;
  const review=seats && Object.values(seats.data.states).filter(s=>s==="review").length;
  const lookup = lookupSchema.safeParse(report.privateLookups);
  const lookupCount = lookup.success ? lookup.data.ticket.length + lookup.data.food.length + lookup.data.journey.length : 0;
  const nav = useRef<HTMLElement>(null);
  useEffect(()=>{
    if (nav.current && sourceGroup) jump(nav.current,sourceGroup);
  },[sourceGroup]);
  function jump(button:HTMLElement,key:string) {
    if (work && (key==="club-open" || key==="club-review")) {
      onClubJump({filter:key==="club-review" || !work.all.length ? "review" : "all"});
      key="club-open";
    }
    const target=button.closest("[data-support-panel]")?.querySelector<HTMLElement>(`[data-morning="${key}"]`);
    if (!target) return;
    if (((key==="served" || key==="model-costs" || key==="ratings" || key==="invitations" || key==="campaign") && button===nav.current) || key==="lookups" || key==="food-bot" || key==="food-staff") target.querySelectorAll("details").forEach(d=>{d.open=true;});
    if (key==="cases") target.querySelectorAll<HTMLDetailsElement>("details[data-morning^='case-']").forEach(d=>{d.open=true;});
    if (target instanceof HTMLDetailsElement) target.open=true;
    const focus=target instanceof HTMLDetailsElement ? target.querySelector("summary") : target;
    focus?.focus({preventScroll:true});
    const anchor = key==="food-bot" || key==="food-staff" ? target.querySelector("h4") : focus;
    (anchor ?? target).scrollIntoView?.({block:digestScrollBlock(key),behavior:"instant"});
  }
  function metric(label:string,value:number|null|undefined,key:string,attention=false) {
    const number=value==null?"—":key==="case-verified" ? (cases?.length ? value+"/"+cases.length : "Không có yêu cầu") : value;
    const showAll=key==="case-verified" && value===0 && !!cases?.length;
    return <button type="button" disabled={!value && !showAll && !(key==="club-open" && work?.review.length)} onClick={e=>jump(e.currentTarget,showAll?"cases":key)}
      className="flex min-h-16 flex-col justify-between rounded-lg bg-white/5 px-3 py-2 text-left enabled:hover:bg-white/10">
      <span className="text-sm text-white/85">{label}</span>
      <strong className={"text-xl tabular-nums "+(value && attention?"text-amber-200":"text-emerald-200")}>{number}</strong>
    </button>;
  }
  return <nav ref={nav} aria-label="Tóm tắt đầu ngày" className="space-y-2 rounded-xl border border-emerald-300/20 p-3">
    <h3 className="font-semibold">Tóm tắt đầu ngày</h3>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
      {guests && <button type="button" onClick={e=>jump(e.currentTarget,"guests")}
        className="col-span-2 min-h-16 rounded-lg bg-white/5 px-3 py-2 text-left hover:bg-white/10 md:col-span-3">
        <span className="block text-sm">{supportOnly?"CSKH":"CSKH và tra cứu riêng"}</span>
        <strong className="text-emerald-200">{guests.linked.length} tài khoản VinPoker</strong>
        <span className="block text-sm">Telegram có lượt chưa ghép · {guests.unlinked.length}</span>
      </button>}
      {metric(supportOnly?"Tài khoản nhận CSKH":"Tài khoản nhận phản hồi",served,supportOnly?"support":"served")}
      {metric("Đơn bot tạo",dailyOrders(report).total,"orders")}
      {metric("AI giải quyết",count("verified"),"case-verified")}
      {metric("Phía AI còn mở",count("open"),"case-open",true)}
      {report.aiBacklog && metric("Tồn toàn CLB",work?.all.length,"club-open",true)}
      {metric("Phiếu nhân viên còn mở",hasTicketCoverage(report)?report.backlog:null,"backlog",true)}
      {metric("Thu đủ, chờ ghế",waiting,"seat-waiting",true)}
    </div>
    <div className="flex flex-wrap gap-x-4 text-sm">
      {!!work?.review.length && <button type="button" className="min-h-11 text-amber-200 underline" onClick={e=>jump(e.currentTarget,"club-review")}>Ngoài tổng tồn · {work.review.length} yêu cầu cần kiểm tra</button>}
      {!!lookupCount && <button className="min-h-11 underline" type="button" onClick={e=>jump(e.currentTarget,"lookups")}>Tra cứu riêng · {lookupCount} lượt</button>}
      {!!count("staff") && <button className="min-h-11 underline" type="button" onClick={e=>jump(e.currentTarget,"case-staff")}>Chuyển người · {count("staff")}</button>}
      {!!count("unknown") && <button className="min-h-11 text-amber-200 underline" type="button" onClick={e=>jump(e.currentTarget,"case-unknown")}>Chưa phân loại · {count("unknown")}</button>}
      {!!review && <button className="min-h-11 text-amber-200 underline" type="button" onClick={e=>jump(e.currentTarget,"seat-review")}>Cần kiểm tra ghế · {review}</button>}
    </div>
    <MorningFood value={report.foodSales} assisted={report.assistedFoodSales} jump={jump} />
    <p className="text-xs leading-5 text-white/75">Telegram đã tiếp nhận tin, chưa biết khách đã đọc. Tỷ lệ AI tính trên yêu cầu mới trong ngày. Phiếu gồm cả tồn cũ. Ghế tính toàn CLB tại lúc đối chiếu. Dấu — là thiếu dữ liệu.</p>
    <div className="flex flex-wrap gap-x-4 text-sm text-emerald-200">
      {ids.length ? <button type="button" disabled={effort==="loading"} className="min-h-11 underline" onClick={readEffort}>
        {effort==="loading"?"Đang đọc số đo…":"Xem thời gian tiết kiệm"}</button> :
        <span className="py-3">Chưa có phiếu để đo thời gian</span>}
      <button type="button" className="min-h-11 underline" onClick={e=>jump(e.currentTarget,"finance")}>Đối chiếu tài chính</button>
    </div>
    {effort && effort!=="loading" && <div className="text-sm">
      <div role="status">
      {typeof effort==="string" ? <p>{effort==="missing"?"Chưa có số đo của bản tin này.":"Chưa xác minh được số đo."}</p> : <>
        <strong>{effortLabel(effort.savedSeconds)}</strong>
        <p>Ước tính lúc lập bản tin · Đủ số đo {effort.cases.filter(c=>c.saved!==null).length}/{ids.length} phiếu</p>
        {effort.cases.some(c=>c.previous) && <p>{effort.cases.filter(c=>c.previous).length} phiếu tiếp nối chỉ trừ thời gian xử lý và sửa lại.</p>}
        <p>{effort.from} – {effort.until} · {new Set(effort.cases.flatMap(c=>c.samples??[])).size} mẫu riêng biệt</p>
      </>}
      </div>
      {typeof effort!=="string" && <FrozenWork report={effort} verified={report.verifiedCases}/>}

    </div>}
  </nav>;
}

function Snapshot({ club, day, digest, onDenied, sourceRevision, sourceGroup }: { sourceGroup?: SupportGroup; club: string; day: string; digest?: OwnerDailyDigestReport; onDenied: () => void; sourceRevision?: number }) {
  const [report, setReport] = useState<z.infer<typeof schema>>();
  const guests=useMemo(()=>report?readGuestReach(report):undefined,[report]);
  const work=useMemo(()=>report?clubBacklog(report):null,[report]);
  const [clubJump,setClubJump]=useState<ClubJump>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [historical, setHistorical] = useState(false);
  const [reason, setReason] = useState("");
  type Correction = {p_expected:number; p_request:string; p_reason:string};
  const [pending,setPending]=useState<Correction>();
  const inFlight=useRef(false);
  // The snapshot remounts when any part of the requested scope changes.
  const opened = useRef(false);
  useEffect(()=>{
    if (!sourceGroup || !sourceRevision || opened.current) return;
    opened.current=true;
    void load(sourceRevision);
  },[sourceGroup,sourceRevision]);
  async function load(version?: number, correction?: string, receipt?: Correction) {
    if (inFlight.current) return;
    inFlight.current=true;
    setBusy(true);
    setReport(undefined);
    setError("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const scope = { p_club: club, p_day: day };
      const intent=receipt ?? (correction && report ? {
        p_expected:report.revision,p_request:crypto.randomUUID(),p_reason:correction,
      } : undefined);
      if (correction && !intent) throw Error();
      if (intent) setPending(intent);
      const response = intent
        ? await supabase.rpc((receipt ? "assistant_correction_receipt" : "assistant_correct_support_day") as never,
          {...scope,...intent} as never)
        : version
        ? await supabase.rpc("assistant_support_version" as never, { ...scope, p_revision: version } as never)
        : await supabase.rpc("assistant_owner_support" as never, scope as never);
      if (response.status === 401 || response.status === 403 || response.error?.code === "42501") return onDenied();
      if (response.error?.code === "40001" || response.error?.code === "PT409") {
        setPending(undefined);
        setError("Báo cáo đã thay đổi. Hãy mở lại bản mới nhất trước khi điều chỉnh.");
        return;
      }
      if (response.error) {
        if (response.error.code === "22023") {
          if (intent) {
            setPending(undefined);
            setError("Yêu cầu điều chỉnh không hợp lệ. Hãy đọc lại báo cáo.");
            return;
          }
          setError(
            "Kiểm tra múi giờ CLB và thời điểm tạo báo cáo từ 07:00 hôm sau.",
          );
          return;
        }

        throw Error();
      }
      const value = schema.parse(response.data);
      if (value.day !== day || !validFollowup(value) || (version && value.revision !== version) ||
        !matchesCrmSource(club,value) ||
        !validClubDay(day, value.timezone, value.start, value.endExclusive, value.generatedAt) ||
        (intent && (value.revision !== intent.p_expected + 1 || value.correctionReason !== intent.p_reason))) throw Error();
      setPending(undefined);
      setHistorical(Boolean(version || receipt));
      setReason("");
      setReport(value);
    } catch {
      setError(correction || receipt
        ? "Chưa xác minh được bản điều chỉnh. Kiểm tra kết quả trước khi tạo yêu cầu mới."
        : "Chưa xác minh được số liệu. Vui lòng thử lại.");
    } finally {
      inFlight.current=false;
      setBusy(false);
    }
  }
  const deadlines=report && readSlaAtClose({value:report.slaAtClose,end:report.endExclusive,
    zone:report.timezone,tickets:[...report.sources.waiting,...report.sources.assigned]});
  const categories=report && readCategories(report.openCategories,report.sources.waiting,report.sources.assigned);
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
          onClick={() => load(pending ? undefined : sourceRevision)}
          className="min-h-11 rounded-xl bg-emerald-300 px-4 font-semibold text-emerald-950"
        >
          {busy ? "Đang tải…" : pending ? "Về bản mới nhất" : sourceRevision ? "Xem báo cáo CSKH · Bản "+sourceRevision : "Xem báo cáo CSKH"}
        </button>
      )}
      {error && <p role="alert" className="text-amber-200">{error}</p>}
      {pending && !busy && <button type="button" className="min-h-11 underline"
        onClick={()=>load(undefined,undefined,pending)}>Kiểm tra kết quả điều chỉnh</button>}
      {report && (
        <>
          <p className="text-sm">{report.timezone} · Bản {report.revision}{historical && " · Lịch sử"}</p>
          <Morning onClubJump={setClubJump} guests={guests} work={work} sourceGroup={sourceRevision===report.revision ? sourceGroup : undefined} key={"morning:"+report.revision} club={club} report={report} onDenied={onDenied} />
          <OwnerDigestSources onDenied={onDenied} club={club} report={report} digest={digest} />
          <DealerBasePay key={["pay",club,day,report.revision].join("/")} club={club} day={day}
            revision={report.revision} zone={report.timezone} endExclusive={report.endExclusive} onDenied={onDenied} />
          <DailyBotOrders key={"orders:"+report.revision} report={report} />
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
            {report.aiBacklog && !work && <p>Tồn toàn CLB lúc 06:00 · Cần đối soát mã yêu cầu</p>}
            {work && <ClubBacklog jump={clubJump} key={"club-open:"+report.revision} work={work} />}
            <Backlog key={report.revision} report={report} deadlines={deadlines ?? null} categories={categories ?? null} />
            <StandaloneCases report={report} />
            <SlaAtClose snapshot={deadlines ?? null} />
          </div>
        </>
      )}
      <Queue key={report?.revision ?? "unloaded"} onDenied={onDenied} club={club} showPolicy={false}
        cutoff={report && hasTicketCoverage(report) ? { revision: report.revision, end: report.endExclusive,
          waiting: report.sources.waiting, assigned: report.sources.assigned } : undefined} />
      {report && (
        <>
          <div className="rounded-xl bg-emerald-300/10 p-4">
            {report.staffRequestRoots ? <details>
              <summary className="cursor-pointer py-2">
                {report.opened} phiếu mở trong ngày · {new Set(Object.values(report.staffRequestRoots)).size} yêu cầu riêng biệt
              </summary>
              <p className="text-sm">Chỉ tính phiếu chuyển nhân viên. Các phiếu khách xác nhận tiếp nối trước giờ chốt được tính theo cùng một yêu cầu gốc.</p>
              <ul className="max-h-40 overflow-auto break-all text-xs">
                {Object.entries(report.staffRequestRoots).map(([ticket, root]) =>
                  <li key={ticket}>Phiếu {ticket} · Gốc {root}</li>)}
              </ul>
            </details> : <p>Chưa có dữ liệu yêu cầu gốc của phiếu nhân viên.</p>}
            <OpenCategories categories={categories ?? null} waiting={report.sources.waiting} />
            {report.staffReopen7 === undefined
              ? <p>Mở lại trong 7 ngày · Bản báo cáo này chưa có dữ liệu</p>
              : <StaffReopenWindow value={report.staffReopen7} />}
            {report.followups ? <details>
              <summary className="cursor-pointer py-2">Khách xác nhận tiếp nối phiếu cũ trong ngày · {Object.keys(report.followups).length} phiếu</summary>
              <ul className="max-h-40 overflow-auto break-all text-xs">
                {Object.entries(report.followups).map(([ticket,previous])=>
                  <li key={ticket}>Phiếu mới {ticket} · Phiếu cũ {previous}</li>)}
              </ul>
            </details> : <p>Chưa có dữ liệu phiếu tiếp nối.</p>}
            <p>
              {report.oldestWaitingSeconds === null ? "Không có phiếu chờ nhận lúc 06:00" : (
                <>
                  Chờ nhận phiếu lâu nhất lúc 06:00 ·{" "}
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
          <RoomAllotment value={report.roomAllotment} start={report.start} end={report.endExclusive} />
          <RoomNights value={report.roomNightsUsed} start={report.start} end={report.endExclusive} />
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
          <FoodSales value={report.foodSales} assisted={report.assistedFoodSales} />
          <EntryCheckins value={report.entryCheckins} start={report.start} end={report.endExclusive} zone={report.timezone} />
          <h3 className="pt-3 font-semibold">Đăng ký giải</h3>
          <FlightReview value={report.flightReview} zone={report.timezone} />
          {report.registrations
            ? (
              <>
                <p className="text-sm text-emerald-100/80">
                  Tính các lượt tạo trong ngày, kể cả lượt đã hủy. Mỗi người
                  chơi có một mã đăng ký đại diện. Khoản thu tính đến 06:00,
                  chưa trừ hoàn tiền.
                </p>
                <PaidSeats scope={{club,day,revision:report.revision,onDenied,read:async args=>{
                  const {supabase}=await import("@/integrations/supabase/client");
                  return supabase.rpc("assistant_owner_paid_seats" as never,args as never);
                }}} registrations={report.registrations} zone={report.timezone} />
                <BotTours key={report.revision} club={club} day={day} revision={report.revision}
                  bot={report.registrations.bot} sources={report.registrations.botTours}
                  reentries={report.registrations.reentries} start={report.start} endExclusive={report.endExclusive} zone={report.timezone}
                  onDenied={onDenied}
                />
                <RegistrationSources value={report.registrations} />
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
            <p>{report.verifiedSources
              ? "Mỗi yêu cầu độc lập được khách xác nhận trong ngày chỉ tính một lần, kể cả khi có nhiều nguồn."
              : "Chỉ tính câu trả lời có một nguồn, được xác nhận trong ngày."} Loại các xác nhận chồng thời gian và trường hợp chuyển nhân viên trước giờ chốt.</p>
            <ul className="break-all text-xs">{Object.entries(report.verifiedCases).map(([id,event])=>
              <li key={id}>{id} · Tin {event}
                {report.verifiedSources?.[event] && <div>{report.verifiedSources[event].map(ref=>ref.id+" v"+ref.version).join(" · ")}</div>}
              </li>)}</ul>
          </details>}
          <Work key={"work:"+report.revision} club={club} day={day} revision={report.revision}
              pinned={sourceGroup==="work" && sourceRevision===report.revision} onDenied={onDenied}
            verified={report.verifiedCases} ids={workIds(report)} />
          <AnswerReview key={"answers:"+report.revision} club={club} ids={[...new Set([
            ...(report.feedback?.unresolved ?? []), ...(report.activity?.answers ?? []),
          ])]} />
          {report.quality && <LanguageQuality quality={report.quality} />}
          <Invitations value={report.invitations} />
          {report.feedback && (
            <section className="space-y-2 rounded-xl border border-white/10 p-3">
              <h3 className="font-semibold">Phản hồi về câu trả lời của bot</h3>
              <p className="text-sm">
                Theo ngày khách phản hồi. Mỗi câu trả lời được đánh giá một lần
                cho từng mục.
              </p>
              <CustomerRatings feedback={report.feedback} />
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
          {guests ? <GuestReach guests={guests} combined={report.privateLookups!==undefined}/> :
            report.guestReach!==undefined && <p>Tài khoản VinPoker đã phục vụ · Cần đối chiếu nguồn</p>}
          <ServedAccounts report={report} />
          <PrivateLookups value={report.privateLookups} />
          <ReplyDelivery value={report.replyDelivery} unconfirmed={report.activity?.unconfirmed} />
          <Reminders value={report.reminderDelivery} start={report.start} end={report.endExclusive} zone={report.timezone} />
          <OwnerReach campaignRegistrations={report.campaignRegistrations} registrations={report.registrations}
            privateFollowup={report.privateFollowup} privateCampaigns={report.privateCampaigns} telegramReach={report.telegramReach} />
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
      {!busy && <OwnerSupportDayPeriod peerSource={periodPeerSource} workSource={periodWorkSource} onDenied={onDenied} club={club} day={day} />}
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

const classification = z.record(ids.element, z.object({
  kind: z.enum(["support", "complaint"]),
  event: z.string().regex(/^[1-9]\d*$/),
}).nullable());

function readCategories(value: unknown, waiting: string[], assigned: string[]): z.infer<typeof classification> | null {
  const parsed = classification.safeParse(value);
  const missing = null;
  if (!parsed.success) return missing;
  const entries = Object.entries(parsed.data);
  const open = new Set([...waiting, ...assigned]);
  const events = entries.flatMap(([, item]) => item ? [item.event] : []);
  if (entries.length !== open.size || entries.some(([id]) => !open.has(id)) ||
      events.length !== new Set(events).size) return missing;
  return parsed.data;
}

function OpenCategories({ categories, waiting }: { categories: ReturnType<typeof readCategories>; waiting: string[] }) {
  if (!categories) return <p>Chưa đủ dữ liệu phân loại phiếu còn mở</p>;
  const entries=Object.entries(categories);
  const pending = new Set(waiting);
  const complaints = entries.filter(([, item]) => item?.kind === "complaint");
  return <details>
    <summary className="cursor-pointer py-2">
      Khiếu nại còn mở lúc 06:00 · {complaints.length} · Chờ nhận {complaints.filter(([id]) => pending.has(id)).length} · Chưa phân loại {entries.filter(([,item])=>!item).length}
    </summary>
    <p className="text-sm">Chỉ đếm khiếu nại đã xác định. Số chưa phân loại tính trên tất cả phiếu còn mở.</p>
    <ul className="max-h-40 overflow-auto break-all text-xs">
      {entries.map(([id, item]) => <li key={id}>Phiếu {id} · {item
        ? (item.kind === "complaint" ? "Khiếu nại" : "Hỗ trợ") + " · Sự kiện " + item.event
        : "Chưa phân loại"}</li>)}
    </ul>
  </details>;
}
