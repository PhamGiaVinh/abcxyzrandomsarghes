import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";
const copy = {
  vi: [
    "Gửi mã hành trình và các mục cần kiểm tra cho nhân viên CLB? Các đơn đã đặt được giữ nguyên.",
    "Đồng ý gửi",
    "Đã chuyển yêu cầu cho nhân viên.",
    "Chưa xác minh được yêu cầu. Kiểm tra mã hành trình hoặc liên hệ CLB.",
  ],
  en: [
    "Share the journey ID and items for review with club staff? Existing bookings stay in place.",
    "Share with staff",
    "Request sent to staff.",
    "Unable to verify. Check your journey ID or contact the club.",
  ],
  ja: [
    "行程番号と要確認項目をスタッフに共有しますか？予約済みの内容は維持されます。",
    "共有する",
    "スタッフに送信しました。",
    "番号を確認するかクラブにご連絡ください。",
  ],
  ko: [
    "여정 번호와 확인 항목을 직원에게 보낼까요? 기존 예약은 유지됩니다.",
    "동의하고 보내기",
    "직원에게 전달했습니다.",
    "번호를 확인하거나 클럽에 문의하세요.",
  ],
  th: [
    "ส่งรหัสและรายการที่ต้องตรวจสอบให้เจ้าหน้าที่หรือไม่ การจองเดิมยังคงอยู่",
    "ยินยอมส่ง",
    "ส่งคำขอให้เจ้าหน้าที่แล้ว",
    "ตรวจสอบรหัสหรือติดต่อสโมสร",
  ],
  "zh-CN": [
    "将行程号和待核实项目发给俱乐部员工？已预订项目将保留。",
    "同意发送",
    "已转交员工。",
    "请核实行程号或联系俱乐部。",
  ],
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function helpLink(status: unknown, id: string) {
  return status === "PARTIALLY_CONFIRMED" || status === "NEEDS_REVIEW"
    ? "\n/triphelp " + id
    : "";
}
export function bindJourneyHelp(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message, [cmd, id, ...extra] = m.text.trim().split(/\s+/);
    if (cmd.toLowerCase() !== "/triphelp") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const c = copy[language(m.from.language_code || "vi")];
    if (!uuid.test(id) || extra.length) {
      await ctx.reply(c[3], { protect_content: true });
      return;
    }
    await ctx.reply(c[0] + "\n" + id, {
      protect_content: true,
      reply_markup: {
        inline_keyboard: [[{
          text: c[1],
          callback_data: "trip:" + ctx.update.update_id + ":" + id,
        }]],
      },
    });
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    if (!q.data.startsWith("trip:")) return next();
    const [, offer, id, ...extra] = q.data.split(":");
    if (
      !enabled() || !m || m.chat.type !== "private" ||
      m.chat.id !== q.from.id || q.from.is_bot !== false ||
      m.from?.id !== bot.botInfo.id ||
      !uuid.test(id) || extra.length || !/^\d{1,16}$/.test(offer) ||
      !Number.isSafeInteger(Number(offer)) ||
      !m.reply_markup?.inline_keyboard.flat().some((b) =>
        "callback_data" in b && b.callback_data === q.data
      )
    ) return;
    const locale = language(q.from.language_code || "vi"), c = copy[locale];
    if (!Object.values(copy).some((v) => m.text === v[0] + "\n" + id)) return;
    let accepted = false;
    try {
      const r = await request("/rest/v1/rpc/assistant_request_journey_help", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: club,
          p_bot: bot.botInfo.id,
          p_chat: m.chat.id,
          p_journey: id,
          p_offer: Number(offer),
          p_update: ctx.update.update_id,
          p_message: m.message_id,
          p_sent: m.date,
          p_locale: locale,
        }),
      });
      accepted = r.ok && await r.json() === true;
    } catch { /* do not claim success after lost response */ }
    await ctx.answerCallbackQuery({
      text: accepted ? c[2] : c[3],
      show_alert: !accepted,
    }).catch(() => undefined);
    if (accepted) {
      await ctx.editMessageText(c[2] + "\n" + id, {
        reply_markup: { inline_keyboard: [] },
      }).catch(() => undefined);
    }
  });
}
