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
    vi: "Đã ghi nhận yêu cầu gặp lễ tân. Phiếu chưa kèm nội dung bạn đã nhắn. Khi nhân viên nhắn cho bạn, hãy mô tả lại yêu cầu trong cuộc trò chuyện này. Đừng gửi mật khẩu hoặc mã OTP.",
    en: "Your request is in the front desk queue. Your earlier messages aren't attached. Once a staff member messages you, please describe your request again in this chat. Never share passwords or one-time codes.",
    "zh-CN": "您的前台服务请求已排队，未附上之前的聊天内容。收到工作人员的消息后，请在这里重新说明您的需求。请勿发送密码或验证码。",
    ko: "프런트 상담 요청이 접수되었습니다. 이전 메시지는 첨부되지 않았습니다. 직원에게 메시지가 오면 이 채팅에서 요청 내용을 다시 알려 주세요. 비밀번호나 인증번호는 보내지 마세요.",
    ja: "フロントへのご相談を受け付けました。以前のメッセージは添付されていません。スタッフからメッセージが届いたら、このチャットで改めてご用件をお伝えください。パスワードや認証コードは送らないでください。",
    th: "รับคำขอติดต่อเจ้าหน้าที่แล้ว โดยไม่ได้แนบข้อความก่อนหน้านี้ เมื่อเจ้าหน้าที่ส่งข้อความมา กรุณาแจ้งเรื่องที่ต้องการอีกครั้งในแชตนี้ อย่าส่งรหัสผ่านหรือรหัส OTP",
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
