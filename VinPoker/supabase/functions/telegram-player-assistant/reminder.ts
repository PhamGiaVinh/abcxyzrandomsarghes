import { clubTime } from "./clubTime.ts";
import type { Bot } from "grammy";
import { inSendWindow } from "./directTurn.ts";
import { language, type Locale } from "./publicKnowledge.ts";

type Requester = (path: string, init: RequestInit) => Promise<Response>;
const phrases: Record<Locale, string[]> = {
  vi: [
    "Nhắc trước giờ giải 30 phút",
    "Đã bật nhắc một lần. Hủy bằng",
    "Đã tắt nhắc lịch.",
    "Chưa xác nhận được yêu cầu. Kiểm tra vé và liên kết.",
    "Giải của bạn sắp bắt đầu. Giờ dự kiến",
  ],
  en: [
    "Remind me 30 minutes before the tournament",
    "One reminder enabled. Cancel with",
    "Reminder off.",
    "Could not confirm. Check your ticket and account link.",
    "Your tournament is coming up. Scheduled start",
  ],
  "zh-CN": [
    "赛前30分钟提醒",
    "已开启一次提醒。取消请发送",
    "已关闭提醒。",
    "无法确认，请检查票号和账户绑定。",
    "您的比赛即将开始。预计开始时间",
  ],
  ja: [
    "大会開始30分前に通知",
    "1回の通知を設定しました。解除するには",
    "通知を解除しました。",
    "確認できません。チケットとアカウント連携をご確認ください。",
    "大会がまもなく始まります。開始予定",
  ],
  ko: [
    "대회 시작 30분 전 알림",
    "알림이 한 번 설정되었습니다. 취소 명령",
    "알림이 해제되었습니다.",
    "확인할 수 없습니다. 티켓과 계정 연결을 확인하세요.",
    "대회가 곧 시작됩니다. 시작 예정 시간",
  ],
  th: [
    "เตือนก่อนเริ่มการแข่งขัน 30 นาที",
    "ตั้งเตือนหนึ่งครั้งแล้ว ยกเลิกด้วย",
    "ปิดการเตือนแล้ว",
    "ยืนยันไม่ได้ โปรดตรวจสอบบัตรและการเชื่อมโยงบัญชี",
    "การแข่งขันของคุณกำลังจะเริ่ม เวลาเริ่มตามกำหนด",
  ],
};
const paused: Record<Locale, string> = {
  vi: "Đăng ký nhắc lịch đang tạm dừng. Vui lòng thử lại sau.",
  en: "New reminders are paused. Please try again later.",
  "zh-CN": "暂时无法设置新提醒，请稍后再试。",
  ja: "新しい通知の設定を一時停止しています。後でもう一度お試しください。",
  ko: "새 알림 설정이 일시 중지되었습니다. 나중에 다시 시도해 주세요.",
  th: "หยุดรับการตั้งเตือนใหม่ชั่วคราว โปรดลองอีกครั้งภายหลัง",
};
export function reminderHint(locale: Locale, reference: string) {
  return phrases[locale][0] + "\n/remind30 " + reference;
}
async function rpc(
  request: Requester,
  op: string,
  body: Record<string, unknown>,
) {
  try {
    const res = await request("/rest/v1/rpc/assistant_reminder_" + op, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return await res.json();
  } catch { /* Discard transport details. */ }
  throw Error("reminder store unavailable");
}
export function bindReminders(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: Requester,
  allowEnrollment = enabled,
) {
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message;
    const command = m.text.trim();
    if (!/^\/(?:remind30|unremind)\b/i.test(command)) return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from?.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      ![m.chat.id, m.message_id, m.date].every((n) =>
        Number.isSafeInteger(n) && n > 0
      )
    ) return;
    const parsed = /^\/(remind30|unremind) +((?:VINREG|REENTRY-)[A-Z0-9]{8})$/i
      .exec(command);
    const locale = language(m.from.language_code || "vi"),
      copy = phrases[locale];
    let text = copy[3];
    if (parsed?.[1].toLowerCase() === "remind30" && !allowEnrollment()) {
      text = paused[locale];
    } else if (parsed) {
      const reference = parsed[2].toUpperCase(),
        on = parsed[1].toLowerCase() === "remind30";
      try {
        const result = await rpc(request, "set", {
          p_club: club,
          p_bot: bot.botInfo.id,
          p_chat: m.chat.id,
          p_message: m.message_id,
          p_sent: m.date,
          p_reference: reference,
          p_locale: locale,
          p_enabled: on,
        });
        if (result === "duplicate") return;
        if (result === "on" && on) text = copy[1] + "\n/unremind " + reference;
        if (result === "off" && !on) text = copy[2];
      } catch { /* No automatic re-submission of a consent decision. */ }
    }
    if (enabled()) {
      await ctx.reply(text, {
        protect_content: true,
        disable_notification: true,
      });
    }
  });
}
function reminderTime(start: unknown, zone: unknown) {
  if (typeof start !== "string" || !/^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/.test(start)) return;
  const ms = Date.parse(start.replace(" ", "T").replace(" UTC", "Z"));
  // Reject normalized dates such as February 30 before projecting club time.
  if (!Number.isFinite(ms) || clubTime(ms, undefined, "minute") !== start) return;
  return clubTime(ms, zone, "minute");
}

export async function sendReminder(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: Requester,
) {
  if (!enabled()) return "disabled";
  const scope = { p_club: club, p_bot: bot.botInfo.id };
  const job = await rpc(request, "claim", scope);
  if (job === null) return "empty";
  if (
    typeof job?.attempt !== "string" ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(job.attempt)
  ) throw Error("invalid reminder claim");
  const args = { ...scope, p_attempt: job.attempt };
  const started = Date.now();
  const target = enabled() ? await rpc(request, "authorize", args) : undefined;
  if (target === null) return "suppressed";
  const display = reminderTime(target?.start, target?.zone);
  let state = "suppressed", message: number | null = null;
  if (
    enabled() && inSendWindow(started) && target && Number.isSafeInteger(target.chat) &&
    target.chat > 0 &&
    typeof target.locale === "string" &&
    Object.hasOwn(phrases, target.locale) &&
    display
  ) {
    state = "unknown";
    try {
      const result = await bot.api.sendMessage(
        target.chat,
        phrases[target.locale as Locale][4] + " · " + display,
        { protect_content: true, link_preview_options: { is_disabled: true } },
      );
      if (
        result.chat.type === "private" && result.chat.id === target.chat &&
        Number.isSafeInteger(result.message_id) && result.message_id > 0
      ) {
        state = "accepted";
        message = result.message_id;
      }
    } catch { /* An ambiguous send must not be retried. */ }
  }
  if (
    await rpc(request, "finish", {
      ...args,
      p_state: state,
      p_message: message,
    }) !== true
  ) throw Error("reminder receipt unavailable");
  return state;
}
