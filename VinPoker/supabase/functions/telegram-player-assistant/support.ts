import type { Locale } from "./publicKnowledge.ts";

// Exact affirmative or negative replies only. The server binds the answer
// exclusively to an unexpired offer to contact the front desk.
const replies: Record<Locale, [string[], string[]]> = {
  vi: [["có", "đồng ý", "vâng"], ["không", "không cần", "không cảm ơn"]],
  en: [["yes", "yes please", "yes, please"], ["no", "no thanks", "no, thanks"]],
  "zh-CN": [["是的", "好的", "需要"], ["不用", "不需要"]],
  ko: [["네", "좋아요"], ["아니요", "괜찮습니다"]],
  ja: [["はい", "お願いします"], ["いいえ", "結構です"]],
  th: [["ใช่", "ตกลง", "ใช่ค่ะ", "ใช่ครับ"], ["ไม่", "ไม่ต้องค่ะ", "ไม่ต้องครับ"]],
};
export function supportChoice(text: string, locale: Locale) {
  const normalized = text.normalize("NFC").trim().toLowerCase().replace(
    /[.!！。]+$/u,
    "",
  ).trim();
  const [yes, no] = replies[locale];
  if (yes.includes(normalized)) return true;
  if (no.includes(normalized)) return false;
  return undefined;
}

const acknowledgements = {
  waiting: {
    vi: "Đã ghi nhận yêu cầu gặp lễ tân. Phiếu đang chờ nhân viên tiếp nhận.",
    en:
      "Your request is in the front desk queue. A staff member has yet to pick it up.",
    "zh-CN": "已记录您的前台服务请求，正在等待工作人员接单。",
    ko: "프런트 상담 요청을 접수했습니다. 직원 배정을 기다리고 있습니다.",
    ja: "フロントへのご相談を受け付けました。担当者の対応をお待ちください。",
    th: "บันทึกคำขอติดต่อเจ้าหน้าที่แล้ว กำลังรอเจ้าหน้าที่รับเรื่องค่ะ",
  },
  declined: {
    vi: "Mình không tạo phiếu gặp lễ tân cho lần này.",
    en: "I haven’t opened a new front desk request.",
    "zh-CN": "本次未新建前台服务请求。",
    ko: "이번에는 새 프런트 상담 요청을 만들지 않았습니다.",
    ja: "今回はフロントへの新しい依頼を作成していません。",
    th: "ครั้งนี้ไม่ได้สร้างคำขอติดต่อเจ้าหน้าที่ใหม่ค่ะ",
  },
  unbound: {
    vi:
      "Mình chưa rõ bạn đang trả lời câu hỏi nào. Bạn muốn được hỗ trợ việc gì?",
    en:
      "Which question are you answering? Please tell me what you need help with.",
    "zh-CN": "您在回复哪个问题？请告诉我您需要什么帮助。",
    ko: "어떤 질문에 대한 답변인가요? 필요한 도움을 알려 주세요.",
    ja: "どの質問へのお返事ですか？ご用件をお聞かせください。",
    th: "คุณกำลังตอบคำถามข้อไหนคะ ต้องการให้ช่วยเรื่องอะไรคะ",
  },
};
export function supportText(outcome: string, locale: Locale) {
  if (
    outcome !== "waiting" && outcome !== "declined" && outcome !== "unbound"
  ) throw Error("invalid support outcome");
  return acknowledgements[outcome][locale];
}
