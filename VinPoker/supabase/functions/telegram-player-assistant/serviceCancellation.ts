import { clubTime, type ServiceZone } from "./clubTime.ts";
import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";
const copy = {
  vi: [
    "Gửi yêu cầu hủy",
    "Chờ CLB duyệt hủy · vẫn giữ chỗ",
    "Đã hủy",
    "CLB từ chối hủy · vẫn giữ chỗ",
    "Không xác minh được. Kiểm tra lại đơn với CLB.",
    "Chỉ yêu cầu hủy đơn dưới đây. Không tự hoàn tiền.",
  ],
  en: [
    "Request cancellation",
    "Cancellation pending · still booked",
    "Cancelled",
    "Cancellation declined · still booked",
    "Unable to verify. Check with the club.",
    "Request cancellation of this item only. No automatic refund.",
  ],
  ja: [
    "キャンセル申請",
    "承認待ち・予約は有効",
    "キャンセル済み",
    "却下・予約は有効",
    "クラブにご確認ください。",
    "この予約のみ申請します。自動返金はありません。",
  ],
  ko: [
    "취소 요청",
    "취소 승인 대기 · 예약 유지",
    "취소 완료",
    "취소 거절 · 예약 유지",
    "클럽에 확인하세요.",
    "이 항목만 취소 요청합니다. 자동 환불되지 않습니다.",
  ],
  th: [
    "ขอยกเลิก",
    "รออนุมัติ · ยังจองอยู่",
    "ยกเลิกแล้ว",
    "ปฏิเสธการยกเลิก · ยังจองอยู่",
    "โปรดตรวจสอบกับคลับ",
    "ขอยกเลิกเฉพาะรายการนี้ ไม่มีการคืนเงินอัตโนมัติ",
  ],
  "zh-CN": [
    "申请取消",
    "等待批准 · 预订仍有效",
    "已取消",
    "取消被拒 · 预订仍有效",
    "请联系俱乐部核实。",
    "仅申请取消此订单，不会自动退款。",
  ],
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function cancellationLabel(state: string, code: string) {
  const index = ["REQUESTED", "CANCELLED", "DECLINED"].indexOf(state);
  return index < 0 ? null : copy[language(code)][index + 1];
}
export function bindServiceCancellation(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
  serviceZone?: ServiceZone,
) {
  async function read(
    chat: number,
    id: string,
    sent: number,
    submit: boolean,
    code: string,
    zone?: string,
  ) {
    if (!enabled() || !uuid.test(id)) return null;
    try {
      const r = await request("/rest/v1/rpc/assistant_service_cancel_request", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: club,
          p_bot: bot.botInfo.id,
          p_chat: chat,
          p_order: id,
          p_sent: sent,
          p_submit: submit,
        }),
      });
      if (!r.ok) return null;
      const v = await r.json();
      if (
        v?.id !== id || !uuid.test(v.journey) ||
        !["room", "ride"].includes(v.kind) || typeof v.label !== "string" ||
        /[\r\n]/.test(v.label) || !Number.isSafeInteger(v.price) ||
        v.price < 0 || !Number.isSafeInteger(v.units) || v.units < 1 ||
        typeof v.start !== "number"
      ) return null;
      const preview = v.state === "PREVIEW",
        title = preview
          ? copy[language(code)][5]
          : cancellationLabel(v.state, code);
      if (!title || submit && preview) return null;
      return {
        preview,
        text: [
          title,
          (v.kind === "room" ? "🏨 " : "🚐 ") + v.label + " × " + v.units,
          clubTime(v.start * 1000, zone, "iso"),
          v.price.toLocaleString("en-US") + " VND",
          id,
          "/journey " + v.journey,
        ].join("\n"),
      };
    } catch {
      return null;
    }
  }
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message, [cmd, id, ...rest] = m.text.trim().split(/\s+/);
    if (cmd.toLowerCase() !== "/cancelservice") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin
    ) return;
    const code = m.from.language_code || "vi", c = copy[language(code)];
    const zone = !rest.length && uuid.test(id) ? await serviceZone?.(m.chat.id) : undefined;
    const offer = rest.length
      ? null
      : await read(m.chat.id, id, m.date, false, code, zone);
    if (!enabled()) return;
    await ctx.reply(offer?.text ?? c[4], {
      protect_content: true,
      reply_markup: offer?.preview
        ? {
          inline_keyboard: [[{
            text: c[0],
            callback_data: "cancel_one:" + id,
          }]],
        }
        : undefined,
    });
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    if (!q.data.startsWith("cancel_one:")) return next();
    const id = q.data.slice(11);
    if (
      !enabled() || !uuid.test(id) || !m || m.forward_origin || m.chat.type !== "private" ||
      m.chat.id !== q.from.id || q.from.is_bot !== false ||
      m.from?.id !== bot.botInfo.id ||
      !m.reply_markup?.inline_keyboard.flat().some((b) =>
        "callback_data" in b && b.callback_data === q.data
      )
    ) return;
    const code = q.from.language_code || "vi";
    const zone = await serviceZone?.(m.chat.id);
    const offer = await read(m.chat.id, id, m.date, false, code, zone);
    if (!enabled()) return;
    const outcome = offer?.preview
      ? (offer.text === m.text
        ? await read(m.chat.id, id, m.date, true, code, zone)
        : null)
      : offer;
    if (!enabled()) return;
    await ctx.answerCallbackQuery(
      outcome ? {} : { text: copy[language(code)][4], show_alert: true },
    ).catch(() => undefined);
    if (outcome && enabled()) {
      await ctx.editMessageText(outcome.text, {
        reply_markup: { inline_keyboard: [] },
      }).catch(() => undefined);
    }
  });
}
