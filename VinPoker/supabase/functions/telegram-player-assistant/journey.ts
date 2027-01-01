import { clubTime } from "./clubTime.ts";
import { cancellationLabel } from "./serviceCancellation.ts";
import { language } from "./publicKnowledge.ts";
const words = {
  vi: [
    "Chưa giữ chỗ",
    "Báo giá đã hết hạn. Dùng /book để chọn lại và xem giá mới.",
    "Đã đặt",
    "Cần nhân viên kiểm tra",
    "Giá trị đặt chỗ, chưa xác minh thanh toán",
    "Kiểm tra liên kết và mã hành trình.",
  ],
  en: [
    "No hold",
    "Quote expired. Use /book to select again and get a new quote.",
    "Booked",
    "Staff review needed",
    "Booked amount, payment unverified",
    "Check link and journey ID.",
  ],
  ja: [
    "未確保",
    "見積もりの期限が切れました。/book で選び直し、新しい料金をご確認ください。",
    "予約済み",
    "要スタッフ確認",
    "予約額・支払未確認",
    "連携と予約番号を確認してください。",
  ],
  ko: [
    "미확정",
    "견적이 만료되었습니다. /book 으로 다시 선택하고 새 요금을 확인하세요.",
    "예약 완료",
    "직원 확인 필요",
    "예약 금액, 결제 미확인",
    "연결과 예약 번호를 확인하세요.",
  ],
  th: [
    "ไม่ได้กันที่",
    "ใบเสนอราคาหมดอายุแล้ว ใช้ /book เพื่อเลือกใหม่และดูราคาล่าสุด",
    "จองแล้ว",
    "ต้องให้พนักงานตรวจสอบ",
    "ยอดจอง ยังไม่ยืนยันการชำระเงิน",
    "ตรวจสอบบัญชีและรหัส",
  ],
  "zh-CN": [
    "未保留名额",
    "报价已过期。请使用 /book 重新选择并查看最新价格。",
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

export function time(t: number, zone?: string) {
  if (!Number.isFinite(t) || t <= 0 || t > 253402300799) throw Error("date");
  return clubTime(t * 1000, zone, "minute");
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

const soldOut = {
  vi: "Hết chỗ. Dùng /book để chọn lại riêng dịch vụ này.",
  en: "Sold out. Use /book to replace only this service.",
  ja: "満席・満室です。/book でこのサービスだけ選び直してください。",
  ko: "예약이 마감되었습니다. /book 에서 이 서비스만 다시 선택하세요.",
  th: "เต็มแล้ว ใช้ /book เพื่อเลือกใหม่เฉพาะบริการนี้",
  "zh-CN": "已满。请用 /book 仅重新选择此项服务。",
};

export function receipt(value: unknown, id: string, code: string, zone?: string, format: "full" | "compact" = "full") {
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
  let amount = 0, booked = 0, released = 0, unavailable = 0;
  const lines: string[] = [], ids = new Set<string>();
  const groups = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const o of v.orders) {
    if (
      !o || typeof o.id !== "string" || !uuid.test(o.id) || ids.has(o.id) ||
      typeof o.label !== "string" || !o.label.trim() || o.label.length > 120 ||
      /[\r\n]/.test(o.label) || !validOrderSlots(o, seen)
    ) return [c[5]];
    ids.add(o.id);
    if ("reason" in o) {
      if (o.reason !== "SOLD_OUT" || o.status !== "NEEDS_REVIEW") return [c[5]];
      unavailable++;
    }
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
    const label = o.reason === "SOLD_OUT" ? soldOut[language(code)] : change ?? c[o.status === "CONFIRMED" ? 2 : 3];
    const kind = o.kind === "room" ? "🏨 " : "🚐 ";
    const price = o.status === "CONFIRMED" && o.cancellation !== "CANCELLED"
      ? o.price.toLocaleString("en-US") + " VND" : "";
    if (format === "compact") {
      // A single edited Telegram message must retain every order ID and its current state.
      const items = groups.get(label) ?? [];
      items.push(kind + o.id + (price ? " · " + price : ""));
      groups.set(label, items);
      continue;
    }
    lines.push(
      o.label + " · " + label + "\n" +
        o.id + "\n" + o.slots.map((s: { start: number }) => time(s.start, zone)).join(" · ") +
        (price ? "\n" + kind + price : "") +
        (o.status === "CONFIRMED" && !change
          ? "\n/cancelservice " + o.id
          : "") +
        (o.kind === "ride" && o.status === "CONFIRMED" &&
            o.cancellation !== "CANCELLED"
          ? "\n/arrival " + o.id
          : ""),
    );
  }
  const status = unavailable === ids.size ? "DRAFT" : booked === 0
    ? "NEEDS_REVIEW"
    : booked === ids.size
    ? "CONFIRMED"
    : "PARTIALLY_CONFIRMED";
  if (
    v.status !== status || !Number.isSafeInteger(amount) ||
    amount !== v.confirmed_total ||
    ((released > 0 || v.active_total !== undefined) &&
      v.active_total !== amount - released)
  ) return [c[5]];
  for (const [label, items] of groups) lines.push(label, ...items);
  return [
    ...lines,
    c[4] + " · " +
    Number(v.active_total ?? v.confirmed_total).toLocaleString("en-US") +
    " VND",
  ];
}
