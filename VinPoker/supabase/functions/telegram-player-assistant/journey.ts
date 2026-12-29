import { cancellationLabel } from "./serviceCancellation.ts";
import { helpLink } from "./journeyHelp.ts";
import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";
const words = {
  vi: [
    "Chưa giữ chỗ",
    "Hết hạn",
    "Đã đặt",
    "Cần nhân viên kiểm tra",
    "Giá trị đặt chỗ, chưa xác minh thanh toán",
    "Kiểm tra liên kết và mã hành trình.",
  ],
  en: [
    "No hold",
    "Expired",
    "Booked",
    "Staff review needed",
    "Booked amount, payment unverified",
    "Check link and journey ID.",
  ],
  ja: [
    "未確保",
    "期限切れ",
    "予約済み",
    "要スタッフ確認",
    "予約額・支払未確認",
    "連携と予約番号を確認してください。",
  ],
  ko: [
    "미확정",
    "만료",
    "예약 완료",
    "직원 확인 필요",
    "예약 금액, 결제 미확인",
    "연결과 예약 번호를 확인하세요.",
  ],
  th: [
    "ไม่ได้กันที่",
    "หมดอายุ",
    "จองแล้ว",
    "ต้องให้พนักงานตรวจสอบ",
    "ยอดจอง ยังไม่ยืนยันการชำระเงิน",
    "ตรวจสอบบัญชีและรหัส",
  ],
  "zh-CN": [
    "未保留名额",
    "已过期",
    "已预订",
    "需员工核实",
    "预订金额，付款未核实",
    "请检查账户关联和行程编号。",
  ],
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export type QuotedOrder = {
  id: string;
  kind: string;
  label: string;
  resource: string;
  price: number;
  slots: { id: string; start: number; price: number }[];
};

export function time(t: number) {
  if (!Number.isFinite(t) || t <= 0 || t > 253402300799) throw Error("date");
  return new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") +
    " UTC";
}

export function validOrderSlots(order: QuotedOrder, seen: Set<string>) {
  if (
    typeof order.resource !== "string" || !uuid.test(order.resource) ||
    !["room", "ride"].includes(order.kind) || !Array.isArray(order.slots) ||
    !order.slots.length || seen.size + order.slots.length > 32 ||
    (order.kind === "ride" && order.slots.length !== 1)
  ) return false;
  let subtotal = 0;
  for (const slot of order.slots) {
    if (
      !slot || typeof slot.id !== "string" || !uuid.test(slot.id) || seen.has(slot.id) ||
      !Number.isFinite(slot.start) || slot.start <= 0 || slot.start > 253402300799 ||
      !Number.isSafeInteger(slot.price) || slot.price < 0 || slot.price > 1e12
    ) return false;
    seen.add(slot.id);
    subtotal += slot.price;
  }
  return subtotal === order.price;
}

// Status, cancellation and keep decisions may change. The quoted order and
// each inventory slot must still identify the very same booking terms.
export function verifyOrderTerms(quoted: QuotedOrder[], actual?: QuotedOrder[]) {
  if (!Array.isArray(actual) || quoted.length !== actual.length || !quoted.length) {
    throw Error("orders");
  }
  for (const [i, order] of actual.entries()) {
    const q = quoted[i];
    if (
      order.id !== q.id || order.kind !== q.kind || order.label !== q.label ||
      order.price !== q.price || order.resource !== q.resource ||
      !Array.isArray(order.slots) || order.slots.length !== q.slots.length ||
      !order.slots.length || order.slots.some((s, j) =>
        s.id !== q.slots[j].id || s.start !== q.slots[j].start ||
        s.price !== q.slots[j].price
      )
    ) throw Error("changed booking");
  }
}

export function receipt(value: unknown, id: string, code: string) {
  const c = words[language(code)], v = value as Record<string, unknown>;
  if (!v || v.id !== id) return [c[5]];
  if ((v.status === "CANCELLED" || v.status === "EXPIRED") &&
    ("orders" in v || "confirmed_total" in v || "active_total" in v)) return [c[5]];
  if (v.status === "CANCELLED") {
    return [
      {
        vi: "Đã hủy báo giá. Chưa đặt chỗ.",
        en: "Quote cancelled. No booking made.",
        ja: "見積もりを取り消しました。予約はありません。",
        ko: "견적이 취소되었습니다. 예약되지 않았습니다.",
        th: "ยกเลิกใบเสนอราคาแล้ว ยังไม่ได้จอง",
        "zh-CN": "报价已取消，未预订。",
      }[language(code)],
    ];
  }
  if (v.status === "EXPIRED") return [c[1]];
  if (v.status === "AWAITING_CONFIRMATION") return [c[0]];
  if (
    v.currency !== "VND" || !Array.isArray(v.orders) || !v.orders.length ||
    v.orders.length > 32
  ) return [c[5]];
  let amount = 0, booked = 0, released = 0;
  const lines: string[] = [], ids = new Set<string>();
  const seen = new Set<string>();
  for (const o of v.orders) {
    if (
      !o || typeof o.id !== "string" || !uuid.test(o.id) || ids.has(o.id) ||
      typeof o.label !== "string" || !o.label.trim() || o.label.length > 120 ||
      /[\r\n]/.test(o.label) || !validOrderSlots(o, seen)
    ) return [c[5]];
    ids.add(o.id);
    if (o.status === "CONFIRMED") {
      amount += o.price;
      booked++;
    } else if (o.status !== "NEEDS_REVIEW") return [c[5]];
    const change = o.cancellation === undefined
      ? null
      : cancellationLabel(o.cancellation, code);
    if (o.cancellation !== undefined && (!change || o.status !== "CONFIRMED")) {
      return [c[5]];
    }
    if (o.cancellation === "CANCELLED") released += o.price;
    lines.push(
      o.label + " · " + (change ?? c[o.status === "CONFIRMED" ? 2 : 3]) + "\n" +
        o.id + "\n" + o.slots.map((s: { start: number }) => time(s.start)).join(" · ") +
        (o.status === "CONFIRMED" && !change
          ? "\n/cancelservice " + o.id
          : "") +
        (o.kind === "ride" && o.status === "CONFIRMED" &&
            o.cancellation !== "CANCELLED"
          ? "\n/arrival " + o.id
          : ""),
    );
  }
  const status = booked === 0
    ? "NEEDS_REVIEW"
    : booked === lines.length
    ? "CONFIRMED"
    : "PARTIALLY_CONFIRMED";
  if (
    v.status !== status || !Number.isSafeInteger(amount) ||
    amount !== v.confirmed_total ||
    ((released > 0 || v.active_total !== undefined) &&
      v.active_total !== amount - released)
  ) return [c[5]];
  return [
    ...lines,
    c[4] + " · " +
    Number(v.active_total ?? v.confirmed_total).toLocaleString("en-US") +
    " VND",
  ];
}

export function bindJourney(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message;
    const [command, id, ...rest] = m.text.trim().split(/\s+/);
    if (command.toLowerCase() !== "/journey") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    let value: unknown;
    if (uuid.test(id) && !rest.length) {
      try {
        const r = await request("/rest/v1/rpc/assistant_journey_status", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            p_club: club,
            p_bot: bot.botInfo.id,
            p_chat: m.chat.id,
            p_journey: id,
          }),
        });
        if (r.ok) value = await r.json();
      } catch {
        value = null;
      }
    }
    const lines = receipt(value, id, m.from.language_code || "vi");
    if (lines.length > 1) {
      lines[lines.length - 1] += helpLink(
        (value as { status: string }).status,
        id,
        (value as { keep_state?: string }).keep_state,
        m.from.language_code,
      );
    }
    while (lines.length && enabled()) {
      await ctx.reply(lines.splice(0, 8).join("\n"), {
        protect_content: true,
      });
    }
  });
}
