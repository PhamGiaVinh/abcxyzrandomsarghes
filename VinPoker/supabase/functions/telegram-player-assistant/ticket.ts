import type { Context } from "grammy";
import type { Locale } from "./publicKnowledge.ts";
export const ticketUnavailable: Record<Locale, string> = {
  vi: "Tạm thời chưa tra cứu được vé. Vui lòng thử lại sau hoặc hỏi thu ngân.",
  en: "Ticket lookup is temporarily unavailable. Please try again later or ask the cashier.",
  "zh-CN": "暂时无法查询票务信息。请稍后重试或咨询收银员。",
  ja: "現在チケットを確認できません。しばらくしてから再度お試しいただくか、会計スタッフにお尋ねください。",
  ko: "현재 티켓을 조회할 수 없습니다. 잠시 후 다시 시도하거나 계산대 직원에게 문의해 주세요.",
  th: "ขณะนี้ยังตรวจสอบตั๋วไม่ได้ โปรดลองอีกครั้งภายหลังหรือสอบถามแคชเชียร์",
};

export const cashierLookup: Record<Locale, string> = {
  vi: "Đưa mã này cho thu ngân để kiểm tra thanh toán và ghế.",
  en: "Show this code to the cashier to check payment and seating.",
  "zh-CN": "请向收银员出示此编号，核实付款和座位。",
  ja: "会計スタッフにこのコードを提示し、支払い状況と座席をご確認ください。",
  ko: "결제 상태와 좌석을 확인하려면 계산대 직원에게 이 코드를 보여 주세요.",
  th: "แสดงรหัสนี้กับแคชเชียร์เพื่อตรวจสอบการชำระเงินและที่นั่ง",
};

// Only explicit status questions may turn a reference in prose into a lookup.
// Other messages containing a reference stay out of the public FAQ pipeline.
const statusQuestions = [
  /^(?:(?:cho (?:toi|minh|anh|em) hoi|vui long) )?(?:(?:toi|minh|anh|em) )?(?:ngoi ban (?:nao|may)(?: ghe (?:nao|may))?|ngoi ghe (?:nao|(?:so )?may)|ghe (?:cua (?:toi|minh) )?(?:o dau|so may)|(?:da )?(?:co ghe|thanh toan|dang ky(?: thanh cong)?) chua|(?:kiem tra|tra cuu) (?:ve|thanh toan|dang ky|cho ngoi|ghe))(?: giup (?:toi|minh|anh|em))?(?: a)?$/u,
  /^(?:where is my seat|what is my (?:seat|table)(?: number)?|which table am i at|which seat am i in|have i paid|is my (?:registration|payment) confirmed|(?:please )?check (?:my )?(?:ticket|payment|registration|seat)(?: status)?)(?: for)?$/u,
  /^(?:(?:请问)?我坐哪一桌|我的座位在哪(?:里)?|我在哪一桌|我坐几号桌|我付款了吗|查询座位|查询报名状态|查询付款状态)$/u,
  /^(?:(?:私)?の)?(?:(?:テーブル|席|座席)は何番ですか|座席はどこですか|席はどこですか|支払いは完了していますか|登録状況を確認してください)$/u,
  /^(?:제 (?:테이블은|좌석 번호는) 몇 번인가요|제 좌석은 어디인가요|제 자리는 어디인가요|결제가 완료됐나요|등록 확인 부탁드립니다)$/u,
  /^(?:ที่นั่งของฉันอยู่(?:ที่)?ไหน|(?:ฉัน|ผม)นั่งโต๊ะไหน(?:ครับ|คะ)?|ชำระเงินแล้วหรือยัง|ตรวจสอบการลงทะเบียน)$/u,
];

// Broader than lookup on purpose. Never repair or guess a private reference.
export function containsTicketMaterial(text: string) {
  const visible = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  return /VIN\s*REG|REENTRY\s*[-‐‑‒–—−]|REENTRY\s+(?=[A-Z0-9]{6})(?=[A-Z0-9]*\d)[A-Z0-9]+/i.test(visible);
}

export function ticketReference(command: string) {
  const direct = /^(?:\/ticket\s+)?((?:VINREG|REENTRY-)[A-Z0-9]{8})$/i.exec(command);
  if (direct) return direct[1].toUpperCase();
  const codes = command.match(/(?<![A-Z0-9_])(?:VINREG|REENTRY-)[A-Z0-9]{8}(?![A-Z0-9_])/gi);
  if (codes?.length !== 1 || command.length > 180) return;
  if (isTicketQuestion(command.replace(codes[0], " "))) return codes[0].toUpperCase();
}

const refundQuestions = [
  /^(?:(?:cho (?:toi|minh|anh|em) hoi|vui long) )?(?:(?:toi|minh|anh|em) )?(?:(?:(?:da )?(?:duoc )?hoan tien|da nhan duoc tien hoan) chua|(?:kiem tra|tra cuu) (?:trang thai )?hoan tien)(?: a)?$/u,
  /^(?:where is my refund|has my refund been (?:processed|issued)|have i been refunded|(?:please )?check my refund status)(?: for)?$/u,
  /^(?:请问)?(?:我退款了吗|退款到账了吗|退款了吗|查询退款进度)$/u,
  /^(?:返金は完了していますか|返金されましたか|返金状況を確認してください)$/u,
  /^(?:환불이 완료됐나요|환불됐나요|환불 상태를 확인해 주세요)$/u,
  /^คืนเงิน(?:แล้ว)?หรือยัง(?:ครับ|คะ)?$/u,
];

function matchesQuestion(command: string, patterns: RegExp[]) {
  if (command.length > 180) return false;
  const question = command.normalize("NFC")
    .toLowerCase().replace(/[?？,，:：.!。\s]+/gu, " ").trim();
  const vi = question.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
  return patterns.some((pattern, i) => pattern.test(i === 0 ? vi : question));
}

export function isRefundQuestion(command: string) {
  return matchesQuestion(command, refundQuestions);
}

export function isTicketQuestion(command: string) {
  return matchesQuestion(command, statusQuestions) || isRefundQuestion(command);
}

// Only inherit references from a protected message sent by this bot in this private chat.
export function protectedReceipt(ctx: Context) {
  const m = ctx.message, parent = m?.reply_to_message;
  if (!m || m.chat.type !== "private" || m.from?.id !== m.chat.id || m.from.is_bot !== false ||
    m.forward_origin || !parent || parent.from?.id !== ctx.me.id || !parent.from.is_bot ||
    parent.chat?.type !== "private" || parent.chat.id !== m.chat.id ||
    parent.has_protected_content !== true || parent.forward_origin ||
    !Number.isSafeInteger(parent.message_id) || parent.message_id <= 0 ||
    !Number.isSafeInteger(m.message_id) || m.message_id <= parent.message_id) return;
  return parent.text;
}

const serviceQuestions = {
  food: [
    /^(?:mon (?:cua (?:toi|minh) )?(?:da )?giao chua|do an (?:cua (?:toi|minh) )?(?:den chua|o dau)|kiem tra don mon|mon giao den (?:ban|ghe) nao)$/u,
    /^(?:where is my food|has my food been delivered|check my food order|where is my food being delivered)$/u,
    /^(?:我的餐送到了吗|我的餐在哪里)$/u,
    /^(?:料理は届きましたか|料理はどこですか)$/u,
    /^(?:음식이 도착했나요|음식은 어디에 있나요)$/u,
    /^(?:อาหารมาถึงหรือยัง|อาหารอยู่ไหน)$/u,
  ],
  journey: [
    /^(?:xe (?:don|den) (?:luc )?may gio|(?:da )?dat (?:phong|xe) chua|kiem tra (?:dat phong|lich xe|hanh trinh))$/u,
    /^(?:when is my pickup|what time is my pickup|is my (?:room|ride) booked|check my booking)$/u,
    /^(?:几点接我|房间订好了吗)$/u,
    /^(?:迎えは何時ですか|部屋は予約できましたか)$/u,
    /^(?:픽업은 몇 시인가요|객실 예약됐나요)$/u,
    /^(?:รถมารับกี่โมง|จองห้องแล้วหรือยัง)$/u,
  ],
};

export function serviceReply(ctx: Context, kind: keyof typeof serviceQuestions) {
  if (!matchesQuestion(ctx.message?.text ?? "", serviceQuestions[kind])) return;
  const receipt = protectedReceipt(ctx);
  if (!receipt) return;
  const lines = receipt.split("\n").filter(line => line.startsWith("/" + kind + " "));
  if (lines.length === 1) return lines[0];
}

export function isPaymentQuestion(question: string) {
  // Only the existing read-only questions may request collection details.
  return matchesQuestion(question, statusQuestions) &&
    matchesQuestion(question, [/\bthanh toan\b/u, /\b(?:paid|payment)\b|付款|支払い|결제|ชำระเงิน/u]);
}

export function ambiguousPayment(text: string, question: string) {
  return /^(?:\/(?:food|journey|bundle|arrival|cancelservice) |F&B · |🏆 )/m.test(text) &&
    (isRefundQuestion(question) || isPaymentQuestion(question));
}

export const paymentScope: Record<Locale, string> = {
  vi: "Bạn muốn kiểm tra khoản nào? Chọn nút nếu có hoặc gửi lệnh kèm mã trong biên nhận. /ticket cho vé, /food cho món, /journey cho phòng hoặc xe. Hỏi nhân viên để xác minh tiền phòng và xe.",
  en: "Which payment? Choose an available button or send the command with its receipt code. /ticket for entry, /food for food, /journey for bookings. Ask staff to verify room and ride payments.",
  "zh-CN": "要查哪笔付款？可点击下方按钮或发送收据上的命令和编号。报名用 /ticket，餐饮用 /food，预订用 /journey。房费和车费请向工作人员核实。",
  ja: "どのお支払いですか？ボタンがあれば選択するか、控えの番号と一緒に、参加費は /ticket、飲食は /food、予約は /journey を送信してください。宿泊費と送迎費はスタッフにご確認ください。",
  ko: "어떤 결제인가요? 버튼이 있으면 선택하거나 영수증 번호와 함께 참가비는 /ticket, 음식은 /food, 예약은 /journey 를 보내세요. 객실과 차량 결제는 직원에게 확인해 주세요.",
  th: "ต้องการตรวจสอบยอดใด เลือกปุ่มที่มีหรือส่งคำสั่งพร้อมรหัสในใบรับรายการ ใช้ /ticket สำหรับค่าสมัคร /food สำหรับอาหาร /journey สำหรับการจอง โปรดสอบถามพนักงานเรื่องการชำระค่าห้องและรถ",
};

const paymentLabels: Record<Locale, [string, string]> = {
  vi: ["Tiền vé", "Tiền món"], en: ["Entry fee", "Food"],
  "zh-CN": ["报名费", "餐费"], ja: ["参加費", "飲食代"],
  ko: ["참가비", "음식값"], th: ["ค่าสมัคร", "ค่าอาหาร"],
};

const refreshLabels: Record<Locale, [string, string, string]> = {
  vi: ["Vé và ghế", "Kiểm tra thanh toán", "Nút đã hết hạn. Hãy trả lời tin có nút bằng câu hỏi về ghế hoặc thanh toán."],
  en: ["Ticket and seat", "Check payment", "Button expired. Reply to the message with the buttons to ask about your seat or payment."],
  "zh-CN": ["票务和座位", "查询付款", "按钮已过期。请回复带按钮的消息，询问座位或付款情况。"],
  ja: ["チケットと座席", "支払いを確認", "ボタンの期限が切れました。ボタン付きのメッセージに返信して座席や支払いについて質問してください。"],
  ko: ["티켓과 좌석", "결제 확인", "버튼이 만료되었습니다. 버튼이 있는 메시지에 답장하여 좌석이나 결제에 대해 문의하세요."],
  th: ["บัตรและที่นั่ง", "ตรวจสอบการชำระเงิน", "ปุ่มหมดอายุแล้ว กรุณาตอบกลับข้อความที่มีปุ่มเพื่อสอบถามที่นั่งหรือการชำระเงิน"],
};

export function ticketButtons(locale: Locale, ref: string) {
  return ticketStatusButtons(locale, "vp_ticket:seat:" + ref, "vp_ticket:payment:" + ref);
}

export function ticketStatusButtons(locale: Locale, seatData: string, paymentData: string) {
  const [seat, payment] = refreshLabels[locale];
  return { inline_keyboard: [[
    { text: seat, callback_data: seatData },
    { text: payment, callback_data: paymentData },
  ]] };
}

function protectedButtonMessage(ctx: Context) {
  const q = ctx.callbackQuery;
  if (!q) return protectedReceipt(ctx) ? ctx.message?.reply_to_message : undefined;
  const m = q.message;
  if (m) {
    if (m.chat.type !== "private" || m.chat.id !== q.from.id || q.from.is_bot !== false ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0 || !Number.isSafeInteger(m.message_id) ||
      m.message_id <= 0 || m.from?.id !== ctx.me.id || !m.from.is_bot ||
      m.has_protected_content !== true || m.forward_origin) return;
    return m;
  }
}

// Only inherit the reference. The previous seat and amount are never reused.
export function ticketRefresh(ctx: Context) {
  const q = ctx.callbackQuery, m = protectedButtonMessage(ctx);
  if (!m?.text || !m.reply_markup || containsTicketMaterial(m.text)) return;
  const rows = m.reply_markup.inline_keyboard;
  if (rows.length !== 1 || rows[0].length !== 2) return;
  const [seat, payment] = rows[0];
  if (!("callback_data" in seat) || !("callback_data" in payment)) return;
  const id = /^vp_ticket:seat:((?:VINREG|REENTRY-)[A-Z0-9]{8})$/.exec(seat.callback_data)?.[1];
  if (!id || payment.callback_data !== "vp_ticket:payment:" + id ||
    !Object.values(refreshLabels).some(([a,b]) => seat.text === a && payment.text === b) ||
    (q && q.data !== seat.callback_data && q.data !== payment.callback_data)) return;
  return { id, chat: m.chat.id, sent: m.date, payment: q?.data === payment.callback_data };
}

export function expiredTicketButton(locale: Locale, entryLabel?: string) {
  if (!entryLabel) return refreshLabels[locale][2];
  // Match the original button even when the customer has switched languages.
  return {
    vi: `Nút đã hết hạn. Hãy trả lời tin có nút bằng “${entryLabel}” hoặc gửi /ticket kèm mã vé.`,
    en: `Button expired. Reply to the message with the buttons using “${entryLabel}” or send /ticket with your ticket code.`,
    "zh-CN": `按钮已过期。请用“${entryLabel}”回复带按钮的消息，或发送 /ticket 加票号。`,
    ja: `ボタンの期限が切れました。ボタン付きのメッセージに「${entryLabel}」と返信するか、/ticket とチケット番号を送信してください。`,
    ko: `버튼이 만료되었습니다. 버튼이 있는 메시지에 “${entryLabel}”로 답장하거나 /ticket 과 티켓 번호를 보내세요.`,
    th: `ปุ่มหมดอายุแล้ว กรุณาตอบกลับข้อความที่มีปุ่มด้วยคำว่า “${entryLabel}” หรือส่ง /ticket พร้อมรหัสบัตร`,
  }[locale];
}

export function paymentButtons(source: string, locale: Locale, tickets: boolean, meals: boolean) {
  const [entry, food] = paymentLabels[locale];
  const buttons = [];
  const ref = tickets && receiptReference(source);
  if (ref) buttons.push({ text: entry, callback_data: "vp_bill:ticket:" + ref });
  const lines = source.split("\n").filter(line => line.startsWith("/food "));
  if (meals && lines.length === 1 && /^\/food [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(lines[0])) {
    buttons.push({ text: food, callback_data: "vp_bill:food:" + lines[0].slice(6) });
  }
  return buttons.length ? { inline_keyboard: [buttons] } : undefined;
}

export const mealRecovery: Record<Locale, string> = {
  vi: "Chưa xác minh được đơn món. Hãy kiểm tra đơn hoặc hỏi nhân viên trước khi đặt lại hay thanh toán thêm.",
  en: "Food order unverified. Check the order or ask staff before ordering again or paying more.",
  ja: "注文状況を確認できません。再注文や追加のお支払いの前に、注文状況を確認するかスタッフにお尋ねください。",
  ko: "음식 주문을 확인할 수 없습니다. 재주문하거나 추가 결제하기 전에 주문을 조회하거나 직원에게 문의하세요.",
  th: "ยังยืนยันคำสั่งอาหารไม่ได้ โปรดตรวจสอบรายการหรือสอบถามพนักงานก่อนสั่งซ้ำหรือชำระเงินเพิ่ม",
  "zh-CN": "暂时无法核实餐饮订单。请先查看订单或咨询工作人员，避免重复下单或付款。",
};

const mealLabels: Record<Locale, string> = {
  vi: "Kiểm tra đơn món", en: "Check food order", "zh-CN": "查看餐饮订单",
  ja: "料理の注文を確認", ko: "음식 주문 확인", th: "ตรวจสอบคำสั่งอาหาร",
};

export function mealButton(locale: Locale, quote: string) {
  return { inline_keyboard: [[{ text: mealLabels[locale], callback_data: "vp_meal:" + quote }]] };
}

// Telegram may omit a keyboard on older replies. Never guess the last order.
export function paymentChoice(ctx: Context) {
  const q = ctx.callbackQuery, m = protectedButtonMessage(ctx);
  const source = m?.text;
  if (!source || !m?.reply_markup) return;
  const keyboard = m.reply_markup.inline_keyboard;
  const item = keyboard[0]?.[0];
  if (keyboard.length === 1 && keyboard[0].length === 1 && item && "callback_data" in item &&
    item.callback_data.startsWith("vp_meal:") && Object.values(mealLabels).includes(item.text)) {
    const id = /^vp_meal:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(item.callback_data)?.[1];
    // A protected recovery notice has no order number yet. Only its own button
    // can request status. A typed reply still needs an actual receipt.
    if (id && q?.data === item.callback_data && (Object.keys(mealRecovery) as Locale[]).some(
      locale => source === mealRecovery[locale] && item.text === mealLabels[locale],
    )) return { kind: "food", id, sent: m.date, chat: m.chat.id };
    if (!id || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/m.test(source) ||
      (q ? q.data !== item.callback_data : !matchesQuestion(ctx.message?.text ?? "", serviceQuestions.food) &&
        !isPaymentQuestion(ctx.message?.text ?? ""))) return;
    return { kind: "food", id, sent: q ? m.date : ctx.message?.date, chat: m.chat.id };
  }
  const locale = (Object.keys(paymentScope) as Locale[]).find(key => paymentScope[key] === source);
  if (!locale) return;
  const rows = m.reply_markup.inline_keyboard.flat();
  const choices = rows.filter(b => "callback_data" in b && (q ? b.callback_data === q.data :
    b.text.toLowerCase() === ctx.message?.text?.trim().toLowerCase()));
  if (choices.length !== 1 || !("callback_data" in choices[0])) return;
  const button = choices[0];
  const match = /^vp_bill:(ticket|food):([^:]+)$/.exec(button.callback_data);
  if (!match) return;
  const [, kind, id] = match;
  const expected = paymentButtons("/" + kind + " " + id, locale, true, true)?.inline_keyboard[0][0];
  if (!expected || expected.text !== button.text || expected.callback_data !== button.callback_data ||
    rows.filter(b => "callback_data" in b && b.callback_data.startsWith("vp_bill:" + kind + ":")).length !== 1) return;
  return { kind, id, label: button.text, sent: q ? m.date : ctx.message?.date, chat: m.chat.id };
}

// A receipt can repeat the same reference in its heading and command.
// Never infer a ticket from a free-form mention or an ambiguous receipt.
export function receiptReference(text: string) {
  const line = /^\/ticket ((?:VINREG|REENTRY-)[A-Z0-9]{8})$/m.exec(text);
  if (!line) return;
  const rest = text.replace(/(?:VINREG|REENTRY-)[A-Z0-9]{8}(?![A-Z0-9_])/gi,
    (ref) => ref.toUpperCase() === line[1] ? "" : ref);
  if (!containsTicketMaterial(rest)) return line[1];
}

const copy = {
  vi: [
    "Trả lời tin xác nhận có dòng /ticket hoặc gửi /ticket kèm mã VINREG hoặc REENTRY- của bạn.",
    "Không xác minh được vé. Kiểm tra liên kết tài khoản và mã đăng ký.",
    "Đã nhận đủ tiền, đang chờ ghế. Không cần thanh toán thêm.",
    "Đã thanh toán một phần.",
    "Chưa xác minh được thanh toán.",
    "Đã hoàn tiền.",
    "Đã xác nhận đăng ký.",
    "Chưa xác minh được ghế. Vui lòng hỏi thu ngân.",
    "Bàn",
    "Ghế",
    "Cần thu ngân kiểm tra. Không chuyển thêm tiền.",
  ],
  en: [
    "Reply to the confirmation containing /ticket or send /ticket followed by your VINREG or REENTRY- code.",
    "Ticket unavailable. Check your account link and code.",
    "Paid in full. Waiting for a seat. No further payment needed.",
    "Partially paid.",
    "Payment unverified.",
    "Refunded.",
    "Registration confirmed.",
    "Seat unverified. Ask the cashier.",
    "Table",
    "Seat",
    "Ask the cashier to review. Do not pay again.",
  ],
  "zh-CN": [
    "请回复含 /ticket 的确认消息，或发送 /ticket 加上本次报名的 VINREG 或 REENTRY- 编号。",
    "无法核实。请检查账号绑定和编号。",
    "已付清，等待座位。无需再次付款。",
    "已部分付款。",
    "付款尚未核实。",
    "已退款。",
    "报名已确认。",
    "座位未核实，请咨询收银员。",
    "桌号",
    "座位",
    "请联系收银员核实，勿重复付款。",
  ],
  ja: [
    "/ticket を含む確認メッセージに返信するか、/ticket に続けて VINREG または REENTRY- 番号を送信してください。",
    "アカウント連携と登録番号をご確認ください。",
    "全額支払い済み、席待ちです。追加支払いは不要です。",
    "一部入金済みです。",
    "入金未確認です。",
    "返金済みです。",
    "登録確定済みです。",
    "席は未確認です。受付にご確認ください。",
    "テーブル",
    "席",
    "受付にご確認ください。再度支払わないでください。",
  ],
  ko: [
    "/ticket 이 포함된 확인 메시지에 답장하거나 /ticket 뒤에 VINREG 또는 REENTRY- 코드를 보내세요.",
    "계정 연결 및 등록 코드를 확인하세요.",
    "결제 완료, 좌석 배정 대기 중입니다. 추가 결제는 필요 없습니다.",
    "일부 결제되었습니다.",
    "결제 미확인입니다.",
    "환불되었습니다.",
    "등록이 확정되었습니다.",
    "좌석 미확인입니다. 직원에게 문의하세요.",
    "테이블",
    "좌석",
    "직원에게 확인하세요. 다시 결제하지 마세요.",
  ],
  th: [
    "ตอบกลับข้อความยืนยันที่มี /ticket หรือส่ง /ticket ตามด้วยรหัส VINREG หรือ REENTRY- ของคุณ",
    "โปรดตรวจสอบการเชื่อมบัญชีและรหัส",
    "ชำระครบแล้ว รอที่นั่ง ไม่ต้องจ่ายเพิ่ม",
    "ชำระบางส่วนแล้ว",
    "ยังไม่ยืนยันการชำระเงิน",
    "คืนเงินแล้ว",
    "ยืนยันการลงทะเบียนแล้ว",
    "ยังไม่ยืนยันที่นั่ง โปรดสอบถามแคชเชียร์",
    "โต๊ะ",
    "ที่นั่ง",
    "โปรดให้แคชเชียร์ตรวจสอบ อย่าจ่ายซ้ำ",
  ],
};
const ticketUpdates = {
  vi: {
    cancelled: "Đăng ký đã bị hủy.", reentry: "Lượt re-entry đã bị hủy.",
    requested: "Đã nhận yêu cầu hoàn tiền. Chưa hoàn tiền.",
    cleared: "Floor đã xác nhận. Đang chờ thu ngân hoàn tiền.",
  },
  en: {
    cancelled: "Registration cancelled.", reentry: "Re-entry cancelled.",
    requested: "Refund requested. No refund has been issued yet.",
    cleared: "Floor clearance complete. Waiting for the cashier to issue the refund.",
  },
  "zh-CN": {
    cancelled: "报名已取消。", reentry: "再次报名已取消。",
    requested: "已收到退款申请，尚未退款。",
    cleared: "现场主管已确认，等待收银员退款。",
  },
  ja: {
    cancelled: "登録はキャンセルされました。", reentry: "リエントリーはキャンセルされました。",
    requested: "返金申請を受け付けました。まだ返金されていません。",
    cleared: "フロアの確認が完了し、会計担当者の返金処理を待っています。",
  },
  ko: {
    cancelled: "등록이 취소되었습니다.", reentry: "재참가 등록이 취소되었습니다.",
    requested: "환불 요청이 접수되었습니다. 아직 환불되지 않았습니다.",
    cleared: "플로어 확인이 완료되어 계산대의 환불 처리를 기다리고 있습니다.",
  },
  th: {
    cancelled: "ยกเลิกการลงทะเบียนแล้ว", reentry: "ยกเลิกการลงทะเบียนซ้ำแล้ว",
    requested: "ได้รับคำขอคืนเงินแล้ว ยังไม่ได้คืนเงิน",
    cleared: "ผู้ดูแลการแข่งขันตรวจสอบแล้ว รอแคชเชียร์คืนเงิน",
  },
};
const receiptLabels = {
  vi: ["Đã nhận", "Còn thiếu"],
  en: ["Received", "Outstanding"],
  "zh-CN": ["已收", "待付"],
  ja: ["入金済み", "残額"],
  ko: ["수납액", "잔액"],
  th: ["รับแล้ว", "ยอดคงเหลือ"],
};
function receiptAmount(value: unknown) {
  return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value)
    ? BigInt(value).toLocaleString("en-US") + " VND"
    : null;
}
function waitingReceipt(r: Record<string, unknown>) {
  return r.registration === "pending" && r.payment === "paid_waiting_seat" &&
      r.refund == null && r.seat === "waiting" && r.collection === "matched" &&
      r.remaining === "0" ? receiptAmount(r.received) : null;
}

export function ticketPayment(locale: Locale, value: unknown) {
  const status = ticketText(locale, value);
  if (!value || typeof value !== "object") return status;
  const r = value as Record<string, unknown>;
  const waiting = waitingReceipt(r);
  if (waiting) return receiptLabels[locale][0] + " " + waiting + "\n" + status;
  if (r.registration !== "confirmed" || r.payment !== "confirmed" || r.refund != null) return status;
  const amount = receiptAmount(r.received);
  if (r.collection === "matched" && amount && r.remaining == null) {
    return receiptLabels[locale][0] + " " + amount + "\n" + status;
  }
  if (r.collection === "no_charge" && (r.received === null || r.received === "0") && r.remaining == null) {
    return {
      vi: "Không thu phí.", en: "No charge.", "zh-CN": "无需付款。",
      ja: "お支払いは不要です。", ko: "결제할 금액이 없습니다.", th: "ไม่มีค่าใช้จ่าย",
    }[locale] + "\n" + status;
  }
  return copy[locale][10];
}
const refundUnknown: Record<Locale,string> = {
  vi: "Chưa xác minh được trạng thái hoàn tiền. Vui lòng hỏi thu ngân.",
  en: "Refund status unverified. Please ask the cashier.",
  "zh-CN": "尚未核实退款状态。请咨询收银员。",
  ja: "返金状況を確認できません。会計スタッフにお尋ねください。",
  ko: "환불 상태를 확인할 수 없습니다. 계산대 직원에게 문의해 주세요.",
  th: "ยังยืนยันสถานะการคืนเงินไม่ได้ โปรดสอบถามแคชเชียร์",
};

const finalDayLabels: Record<Locale, [string, string]> = {
  vi: ["Đã vào Final Day. Đang chờ xếp ghế.", "Final Day"],
  en: ["Qualified for Final Day. Awaiting a seat assignment.", "Final Day"],
  "zh-CN": ["已晋级决赛日，正在等待分配座位。", "决赛日"],
  ja: ["最終日への進出が確定しました。座席の割り当てをお待ちください。", "最終日"],
  ko: ["파이널 데이 진출이 확정되었습니다. 좌석 배정을 기다려 주세요.", "파이널 데이"],
  th: ["ผ่านเข้ารอบวันสุดท้ายแล้ว กำลังรอจัดที่นั่ง", "วันสุดท้าย"],
};

const flightEnded: Record<Locale, string> = {
  vi: "Lượt đấu này đã kết thúc. Vé này không xác nhận ghế cho ngày tiếp theo. Vui lòng hỏi nhân viên về lịch và chỗ ngồi.",
  en: "This flight has ended. This ticket does not confirm a seat for the next day. Please ask staff about the schedule and seating.",
  "zh-CN": "本场比赛已结束。此票不能确认下一比赛日的座位。请向工作人员查询赛程和座位。",
  ja: "このフライトは終了しました。このチケットでは次の競技日の座席は確定しません。日程と座席はスタッフにご確認ください。",
  ko: "이번 플라이트는 종료되었습니다. 이 티켓으로 다음 경기일의 좌석이 확정되지는 않습니다. 일정과 좌석은 직원에게 문의해 주세요.",
  th: "การแข่งขันรอบนี้สิ้นสุดแล้ว ตั๋วนี้ไม่ได้ยืนยันที่นั่งสำหรับวันแข่งขันถัดไป กรุณาสอบถามเจ้าหน้าที่เรื่องกำหนดการและที่นั่ง",
};

export function ticketText(locale: Locale, value: unknown, refundOnly = false) {
  const c = copy[locale];
  if (value === undefined) return c[0];
  if (!value || typeof value !== "object") return c[1];
  const r = value as Record<string, unknown>;
  const status = ticketUpdates[locale];
  // A request or Floor clearance alone is never a payout receipt.
  if (r.payment === "refunded" || r.collection === "refunded" || r.refund === "paid") {
    return r.payment === "refunded" && r.collection === "refunded" && r.refund === "paid"
      ? c[5] : c[10];
  }
  if (r.refund === "requested" || r.refund === "floor_cleared") {
    if ((r.registration !== "pending" && r.registration !== "confirmed") ||
      r.collection !== "review" || r.payment !== "paid_review") return c[10];
    return (r.refund === "requested" ? status.requested : status.cleared) + "\n" + c[10];
  }
  if (refundOnly) return refundUnknown[locale];
  if (r.registration === "cancelled" && r.refund == null) {
    return (r.reentry === true ? status.reentry : status.cancelled) + "\n" + c[10];
  }
  if (
    r.refund != null || r.seat === "review" && r.registration !== "confirmed"
  ) return c[10];
  const positive = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  if (r.seat === "flight_ended") {
    if (r.registration !== "confirmed" || r.payment !== "confirmed" ||
      (r.collection !== "matched" && r.collection !== "no_charge")) return c[10];
    const final = r.finalDay as Record<string, unknown> | undefined;
    const [waiting, day] = finalDayLabels[locale];
    if (final?.seat === "waiting" && final.tableNumber == null && final.seatNumber == null) {
      return waiting;
    }
    if (final?.seat === "current" && positive(final.tableNumber) && positive(final.seatNumber)) {
      return day + " · " + c[8] + " " + final.tableNumber + " · " + c[9] + " " + final.seatNumber;
    }
    return flightEnded[locale];
  }
  if (r.registration === "pending") {
    if (r.collection === "review" || r.collection === "no_charge") return c[10];
    if (
      r.collection != null && !(
        (r.collection === "matched" && r.payment === "paid_waiting_seat") ||
        (r.collection === "partial" && r.payment === "partial") ||
        (r.collection === "unverified" && r.payment === "unverified")
      )
    ) return c[10];
    if (r.payment === "paid_waiting_seat") {
      return waitingReceipt(r) ? c[2] : c[10];
    }
    if (r.payment === "partial") {
      if (r.collection == null) return c[3];
      const received = receiptAmount(r.received);
      const remaining = receiptAmount(r.remaining);
      if (r.seat !== "unverified" || !received || !remaining) return c[10];
      const [paid, balance] = receiptLabels[locale];
      return c[3] + "\n" + paid + " " + received + "\n" + balance + " " +
        remaining;
    }
    if (r.payment === "unverified") return c[4];
  }
  if (r.registration !== "confirmed") return c[10];
  const review = r.payment === "paid_review" ||
    (r.collection != null && r.collection !== "matched" &&
      r.collection !== "no_charge");
  if (r.payment !== "confirmed" && r.payment !== "paid_review") return c[10];
  return c[6] + "\n" + (review ? c[10] + "\n" : "") +
    (r.seat === "current" && positive(r.tableNumber) && positive(r.seatNumber)
      ? c[8] + " " + r.tableNumber + " · " + c[9] + " " + r.seatNumber
      : c[7]);
}
