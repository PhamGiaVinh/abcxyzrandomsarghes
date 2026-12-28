import type { Locale } from "./publicKnowledge.ts";
const labels = {
  vi: [
    "Đã giải quyết",
    "Chưa giải quyết",
    "Đã ghi nhận",
    "Đã gửi hoặc hết hạn",
  ],
  en: ["Resolved", "Unresolved", "Recorded", "Already sent or expired"],
  "zh-CN": ["已解决", "未解决", "已记录", "已提交或过期"],
  ko: ["해결됨", "미해결", "저장했습니다", "이미 제출했거나 만료되었습니다"],
  ja: ["解決した", "未解決", "記録しました", "送信済みまたは期限切れです"],
  th: ["แก้ไขแล้ว", "ยังไม่แก้ไข", "บันทึกแล้ว", "ส่งแล้วหรือหมดอายุ"],
};
export const feedbackAck = (locale: Locale, saved: boolean) =>
  labels[locale][saved ? 2 : 3];
export function feedbackButtons(locale: Locale) {
  const [yes, no] = labels[locale];
  const button = (text: string, value: string) => ({
    text,
    callback_data: "vp_feedback:" + value,
  });
  return {
    inline_keyboard: [
      [button(yes, "yes"), button(no, "no")],
      [1, 2, 3, 4, 5].map((n) => button(n + " ★", String(n))),
    ],
  };
}
