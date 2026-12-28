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
export function receipt(value: unknown, id: string, code: string) {
  const c = words[language(code)], v = value as Record<string, unknown>;
  if (!v || v.id !== id) return [c[5]];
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
  for (const o of v.orders) {
    if (
      !o || typeof o.id !== "string" || !uuid.test(o.id) || ids.has(o.id) ||
      typeof o.label !== "string" || !o.label.trim() || o.label.length > 120 ||
      /[\r\n]/.test(o.label) || !Number.isSafeInteger(o.price) || o.price < 0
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
        o.id + (o.status === "CONFIRMED" && !change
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
      await ctx.reply(lines.splice(0, 9).join("\n"), {
        protect_content: true,
      });
    }
  });
}
