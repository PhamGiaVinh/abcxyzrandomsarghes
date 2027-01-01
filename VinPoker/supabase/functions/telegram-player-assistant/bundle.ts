import { clubTime, type ServiceZone } from "./clubTime.ts";
import type { LookupRecorder } from "./webhook.ts";
import { foodStatus, isFoodReceipt } from "./menu.ts";
import { cashierLookup, ticketText } from "./ticket.ts";
import { helpLink } from "./journeyHelp.ts";
import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";
import { copy, preview } from "./booking.ts";
import { editBookingReceipt } from "./receiptEdit.ts";
import { type QuotedOrder, receipt, verifyOrderTerms } from "./journey.ts";

const checkBundle = {
  vi: "Kiểm tra hành trình", en: "Check booking status", ja: "予約状況を確認",
  ko: "예약 상태 확인", th: "ตรวจสอบสถานะการจอง", "zh-CN": "查看预订状态",
};
const words = {
  vi: [
    "Tạo một báo giá /book và một báo giá cho mỗi dịch vụ muốn ghép. Chưa xác nhận riêng. Nếu có nhiều báo giá, chờ báo giá cũ hết hạn.",
    "Xác nhận cả hành trình",
    "Chưa xác minh được. Kiểm tra lại hoặc liên hệ nhân viên trước khi đặt lại.",
    "Cần nhân viên kiểm tra",
    "Đã tạo yêu cầu, chưa xác minh thanh toán",
    "Hết hạn. Dùng /book để lấy báo giá mới cho phòng hoặc xe, rồi lấy lại báo giá cho từng dịch vụ kèm theo.",
    "Đăng ký mới",
    "Tiền mặt",
  ],
  en: [
    "Prepare one /book quote and one per extra service. Do not confirm separately. Wait for old quotes to expire.",
    "Confirm all",
    "Unverified. Check with staff before rebooking.",
    "Staff review needed",
    "Request created, payment unverified",
    "Expired. Use /book for a new room or ride quote, then request fresh quotes for each additional service.",
    "First entry",
    "Cash",
  ],
  ja: [
    "/book と各サービスの見積を一つずつ作成。個別に確定せず、古い見積の期限切れをお待ちください。",
    "一括確定",
    "再予約前にスタッフに確認してください。",
    "要確認",
    "申込済み・支払い未確認",
    "期限切れです。/book で客室や送迎の見積もりを取り直し、追加サービスもそれぞれ再見積もりしてください。",
    "初回登録",
    "現金",
  ],
  ko: [
    "/book 및 서비스별 견적을 하나씩 만드세요. 개별 확정하지 말고 기존 견적 만료를 기다리세요.",
    "일괄 확정",
    "다시 예약하기 전 직원에게 확인하세요.",
    "직원 확인 필요",
    "신청 완료, 결제 미확인",
    "견적이 만료되었습니다. /book 으로 객실이나 차량 견적을 다시 받고 추가 서비스도 각각 새로 견적을 받으세요.",
    "첫 등록",
    "현금",
  ],
  th: [
    "สร้างราคา /book และบริการละหนึ่งรายการ อย่ายืนยันแยก รอราคาเก่าหมดอายุ",
    "ยืนยันทั้งหมด",
    "สอบถามพนักงานก่อนจองซ้ำ",
    "ให้พนักงานตรวจสอบ",
    "สร้างคำขอแล้ว ยังไม่ยืนยันการชำระเงิน",
    "ใบเสนอราคาหมดอายุแล้ว ใช้ /book เพื่อขอราคาใหม่สำหรับห้องพักหรือรถ แล้วขอราคาใหม่สำหรับบริการเสริมแต่ละรายการ",
    "ลงทะเบียนครั้งแรก",
    "เงินสด",
  ],
  "zh-CN": [
    "请先获取一份 /book 报价和各项服务的单份报价。不要单独确认，请等待旧报价过期。",
    "确认全部",
    "再次预订前请咨询员工。",
    "需要员工核实",
    "已申请，付款未核实",
    "报价已过期。请使用 /book 重新获取客房或用车报价，再分别获取各项附加服务的新报价。",
    "首次报名",
    "现金",
  ],
};
const partialReceipt = {
  vi: [
    "Hành trình được xác nhận một phần",
    "Đăng ký giải chưa được xác nhận. Hãy hỏi nhân viên trước khi đăng ký lại hoặc chuyển tiền.",
  ],
  en: [
    "Partially confirmed",
    "Tournament registration is unconfirmed. Check with staff before registering again or paying.",
  ],
  "zh-CN": [
    "行程已部分确认",
    "赛事报名尚未确认。请先联系工作人员，再决定是否重新报名或付款。",
  ],
  ja: [
    "一部のみ確定しました",
    "大会への登録は未確定です。再登録やお支払いの前にスタッフにご確認ください。",
  ],
  ko: [
    "일부만 확정되었습니다",
    "대회 등록이 확정되지 않았습니다. 재등록하거나 결제하기 전에 직원에게 확인해 주세요.",
  ],
  th: [
    "ยืนยันบางรายการแล้ว",
    "ยังไม่ได้ยืนยันการลงทะเบียนแข่งขัน โปรดสอบถามเจ้าหน้าที่ก่อนลงทะเบียนซ้ำหรือชำระเงิน",
  ],
};

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
type Flags = Partial<
  Record<
    | "ticketEnabled"
    | "bundleEnabled"
    | "journeyEnabled"
    | "registrationEnabled"
    | "reentryEnabled"
    | "menuEnabled"
    | "foodOrdersEnabled",
    () => boolean
  >
>;

type Offer = {
  id: string;
  expires: string;
  services: { orders: QuotedOrder[]; total: number };
  registration?: {
    id: string;
    reentry: boolean;
    name: string;
    start: number;
    total: string;
  };
  food?: {
    id: string;
    tableNumber: number;
    seatNumber: number;
    currency: string;
    method: string;
    total: number;
    lines: { name: string; qty: number; price: number }[];
  };
};
const available = (f: Flags) =>
  f.bundleEnabled?.() === true && f.journeyEnabled?.() === true;
function allowed(v: Offer, f: Flags) {
  const r = v?.registration;
  return available(f) && !!(r || v?.food) &&
    (!r ||
      (r.reentry ? f.reentryEnabled?.() : f.registrationEnabled?.()) ===
        true) &&
    (!v.food || f.menuEnabled?.() === true && f.foodOrdersEnabled?.() === true);
}
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const name = (s: string) =>
  typeof s === "string" && s.trim() && s.length <= 200 && !/[\r\n]/.test(s);
export function summary(v: Offer, code: string, zone?: string) {
  const locale = language(code), w = words[locale], s = v.services;
  const ids = s.orders.flatMap((o) => o.slots.map((x) => x.id));
  if (!ids.every((id) => uuid.test(id)) || ids.length > 32) {
    throw Error("slots");
  }
  const base = preview(
    { ...s, id: v.id, expires: v.expires },
    ids,
    copy[locale], zone,
  );
  const lines = [base.text.split("\nΣ ")[0]];
  let total = BigInt(s.total);
  const r = v.registration;
  if (r) {
    if (
      !uuid.test(r.id) || typeof r.reentry !== "boolean" || !name(r.name) ||
      !positive(Math.floor(r.start)) || !/^\d{1,19}$/.test(r.total) ||
      BigInt(r.total) <= 0n
    ) throw Error("registration");
    lines.push(
      (r.reentry ? "Re-entry" : w[6]) + " · " + r.name + " · " +
        BigInt(r.total).toLocaleString("en-US") + " VND",
      clubTime(r.start * 1000, zone, "iso"),
    );
    total += BigInt(r.total);
  }
  const food = v.food;
  if (food) {
    if (
      !uuid.test(food.id) || food.method !== "cash" ||
      food.currency !== "VND" || !positive(food.tableNumber) ||
      !positive(food.seatNumber) || !food.lines.length
    ) throw Error("food");
    lines.push(
      "F&B · " + w[7] + " · 🪑 " + food.tableNumber + " / " + food.seatNumber,
    );
    let amount = 0;
    for (const l of food.lines) {
      if (
        !name(l.name) || !positive(l.qty) || !Number.isSafeInteger(l.price) ||
        l.price < 0
      ) throw Error("line");
      amount += l.qty * l.price;
      lines.push(
        l.qty + " × " + l.name + " · " + l.price.toLocaleString("en-US") +
          " VND",
      );
    }
    if (!Number.isSafeInteger(amount) || amount !== food.total) {
      throw Error("amount");
    }
    total += BigInt(amount);
  }
  lines.push(
    "Σ " + total.toLocaleString("en-US") + " VND",
    copy[locale][2],
    "⏳ " + (zone ? clubTime(Date.parse(v.expires), zone, "iso") : v.expires),
    "/bundle " + v.id,
  );
  const text = lines.join("\n");
  if (text.length > 4000) throw Error("too long");
  return text;
}
type Outcome = {
  id: string;
  status: string;
  services?: {
    id: string;
    status: string;
    keep_state?: string;
    orders?: QuotedOrder[];
  };
  registration?: { status: string; reference: string; total: string };
  food?: {
    status?: string;
    method: string;
    quote: string;
    order: string;
    total: number;
  };
};
// Compare immutable booking terms only. Later cancellations and keep decisions
// are projections and do not change the original confirmation outcome.
function verifyOutcome(v: Offer, result: Outcome) {
  const { services, registration, food } = result;
  if (result.status === "CANCELLED" || result.status === "EXPIRED") {
    if (services || registration || food) throw Error("terminal conflict");
    return;
  }
  if (
    services?.id !== v.id || !!v.registration !== !!registration ||
    !!v.food !== !!food
  ) throw Error("components");
  if (services.status === "EXPIRED") {
    if (services.orders) throw Error("expired orders");
  } else {
    verifyOrderTerms(v.services.orders, services.orders);
  }
  const states = [services.status];
  if (registration) {
    states.push(
      registration.status === "NEEDS_REVIEW" ? "NEEDS_REVIEW" : "CONFIRMED",
    );
  }
  if (food) {
    states.push(food.status === "NEEDS_REVIEW" ? "NEEDS_REVIEW" : "CONFIRMED");
  }
  const expected = states.every((s) => s === "CONFIRMED")
    ? "CONFIRMED"
    : states.some((s) => s === "CONFIRMED" || s === "PARTIALLY_CONFIRMED")
    ? "PARTIALLY_CONFIRMED"
    : "NEEDS_REVIEW";
  if (result.status !== expected) throw Error("inconsistent outcome");
}
async function resultText(
  v: Offer, result: Outcome, code: string, flags: Flags,
  read: (op: "fnb_status" | "quote_ticket", args: object) => Promise<unknown>,
  zone?: string,
) {
  const w = words[language(code)];
  if (result?.id !== v.id) throw Error("id");
  verifyOutcome(v, result);
  if (result.status === "CANCELLED") return receipt(result, v.id, code)[0];
  if (result.status === "EXPIRED") return w[5];
  const [partial, unconfirmed] = partialReceipt[language(code)];
  const services = receipt(result.services, v.id, code, zone);
  if (services.length < 2 && result.services?.status !== "EXPIRED") {
    throw Error("services");
  }
  const lines: string[] = [];
  if (v.food) {
    const f = result.food;
    if (f?.status === "NEEDS_REVIEW") lines.push("F&B · " + w[3]);
    else if (
      f?.status === undefined && f?.method === "cash" &&
      v.food.method === "cash" && f.quote === v.food.id && uuid.test(f.order) &&
      f.total === v.food.total
    ) {
      const current = await read("fnb_status", { p_quote: f.quote });
      if (!isFoodReceipt(current) || current.order !== f.order || current.total !== f.total) {
        throw Error("inconsistent meal receipt");
      }
      lines.push("F&B · " + foodStatus(current, language(code)), "/food " + f.quote);
    } else throw Error("food");
  }
  if (v.registration) {
    const r = result.registration;
    if (r?.status === "NEEDS_REVIEW") lines.unshift("🏆 " + unconfirmed);
    else if (
      r && (r.status === "pending" || r.status === "confirmed") &&
      (v.registration.reentry ? /^REENTRY-[A-Z0-9]{8}$/ : /^VINREG[A-Z0-9]{8}$/)
        .test(r.reference) &&
      r.total === v.registration.total
    ) {
      const { id, reentry } = v.registration;
      if (!uuid.test(id) || typeof reentry !== "boolean") throw Error("quote");
      const amount = BigInt(r.total).toLocaleString("en-US") + " VND";
      if (flags.ticketEnabled?.() === true) {
        const current = await read("quote_ticket", { p_quote: id, p_reentry: reentry });
        if (!flags.ticketEnabled() || !current || typeof current !== "object" ||
          !("reference" in current) || current.reference !== r.reference ||
          !("ticket" in current) || !current.ticket || typeof current.ticket !== "object" ||
          !("reentry" in current.ticket) || current.ticket.reentry !== reentry) {
          throw Error("inconsistent registration receipt");
        }
        lines.unshift(
          "🏆 " + (reentry ? "Re-entry" : w[6]) + " · " + amount,
          ticketText(language(code), current.ticket), "/ticket " + r.reference,
        );
      } else {
        lines.unshift("🏆 " + w[4] + " · " + amount, r.reference + "\n" + cashierLookup[language(code)]);
      }
    } else throw Error("registration");
  }
  const heading = result.status === "PARTIALLY_CONFIRMED" ? [partial] : [];
  const help = helpLink(result.status, v.id, result.services?.keep_state, code);
  const render = (details: string[]) =>
    [...heading, ...details, ...lines].join("\n") + help;
  const full = render([...services, "/journey " + v.id]);
  if (full.length <= 4000) return full;
  const compact = receipt(result.services, v.id, code, zone, "compact");
  const short = render([...compact, "/journey " + v.id]);
  return short.length <= 4000 ? short : render(["/journey " + v.id]);
}
export function bindBundle(
  bot: Bot,
  club: string,
  flags: Flags,
  request: (path: string, init: RequestInit) => Promise<Response>,
  recordLookup?: LookupRecorder,
  serviceZone?: ServiceZone,
) {
  async function rpc(op: string, chat: number, args: object) {
    if (!available(flags)) throw Error("disabled");
    const path = op === "fnb_status" || op === "quote_ticket" ? op : "bundle_" + op;
    const r = await request("/rest/v1/rpc/assistant_" + path, {
      ...(["status","quote_ticket","fnb_status"].includes(op) ? { signal: AbortSignal.timeout(5000) } : {}),
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_club: club,
        p_bot: bot.botInfo.id,
        p_chat: chat,
        ...args,
      }),
    });
    if (!r.ok) throw Error("unavailable");
    return r.json();
  }
  function menu(code: string) {
    const locale = language(code), w = words[locale];
    const [prompt, again, meal] = {
      vi: [
        "Chọn dịch vụ ghép với /book để xem tổng giá trước khi xác nhận.",
        "Mua lại",
        "Đồ ăn, thức uống",
      ],
      en: [
        "Choose extras for /book to review the total before confirming.",
        "Re-entry",
        "Food and drinks",
      ],
      ja: [
        "/book に追加するサービスを選び、確定前に合計をご確認ください。",
        "リエントリー",
        "お食事・飲み物",
      ],
      ko: [
        "/book 에 추가할 서비스를 선택하고 확정 전에 합계를 확인하세요.",
        "재참가",
        "음식 및 음료",
      ],
      th: [
        "เลือกบริการเสริมสำหรับ /book เพื่อดูยอดรวมก่อนยืนยัน",
        "ลงทะเบียนซ้ำ",
        "อาหารและเครื่องดื่ม",
      ],
      "zh-CN": [
        "选择要与 /book 合并的服务，确认前请核对总价。",
        "再次报名",
        "餐饮",
      ],
    }[locale];
    const register = flags.registrationEnabled?.() === true;
    const reentry = flags.reentryEnabled?.() === true;
    const food = flags.foodOrdersEnabled?.() === true &&
      flags.menuEnabled?.() === true;
    const choices = [
      ...(register ? ["register"] : []),
      ...(reentry ? ["reentry"] : []),
      ...(food ? ["food"] : []),
      ...(register && food ? ["register+food"] : []),
      ...(reentry && food ? ["reentry+food"] : []),
    ];
    const help = choices.length
      ? [w[0], prompt, ...choices.map((kind) => "/bundle " + kind)].join("\n")
      : w[3];
    const rows = choices.map((kind) => [{
      text: kind.split("+").map((k) =>
        k === "food" ? meal : k === "register" ? w[6] : again
      ).join(" + "),
      callback_data: "bun_pick:" + kind,
    }]);
    return { help, rows, choices };
  }
  async function select(
    chat: number,
    sent: number,
    kind: string,
    code: string,
  ) {
    if (!menu(code).choices.includes(kind)) return;
    const zone = await serviceZone?.(chat);
    const offer = await rpc("select", chat, { p_kind: kind, p_sent: sent });
    if (!available(flags) || !menu(code).choices.includes(kind)) return;
    if (offer === null) {
      const w = words[language(code)];
      return { text: [w[2], w[0], "/bundle"].join("\n"), button: "" };
    }
    if (
      !offer || !allowed(offer, flags) ||
      Boolean(offer.food) !== kind.includes("food") ||
      Boolean(offer.registration) !== (kind !== "food") ||
      Boolean(offer.registration?.reentry) !== kind.startsWith("reentry")
    ) throw Error("selection");
    return { text: summary(offer, code, zone), button: "bundle:" + offer.id };
  }
  function keyboard(button: string, code: string) {
    const w = words[language(code)];
    return button
      ? {
        inline_keyboard: [[{ text: w[1], callback_data: button }], [{
          text: copy[language(code)][6],
          callback_data: "bun_no:" + button.slice(7),
        }]],
      }
      : undefined;
  }
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message, [cmd, arg, ...extra] = m.text.trim().split(/\s+/);
    if (cmd.toLowerCase() !== "/bundle") return next();
    if (
      !available(flags) || m.chat.type !== "private" ||
      m.from.id !== m.chat.id || m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const code = m.from.language_code || "vi", w = words[language(code)];
    const { help, rows } = menu(code);
    let text = help, button = "";
    let receiptOffer: Offer | undefined;
    try {
      if (!extra.length && uuid.test(arg)) {
        const zone = await serviceZone?.(m.chat.id);
        const state = await rpc("status", m.chat.id, { p_journey: arg });
        if (!state || state.preview?.id !== arg) throw Error();
        if (!allowed(state.preview, flags)) return;
        text = state.result
          ? await resultText(state.preview, state.result, code, flags,
            (op, args) => rpc(op, m.chat.id, args), zone)
          : summary(state.preview, code, zone);
        if (!allowed(state.preview, flags)) return;
        if (!state.result) {
          button = "bundle:" + arg;
        } else if (state.result.status === "CONFIRMED" || state.result.status === "PARTIALLY_CONFIRMED") {
          receiptOffer = state.preview;
        }
      } else if (
        !extra.length &&
        /^(register|reentry|food|register\+food|reentry\+food)$/.test(arg)
      ) {
        const selected = await select(m.chat.id, m.date, arg, code);
        if (!selected) return;
        text = selected.text;
        button = selected.button;
      }
    } catch {
      text = w[2];
    }
    if (!available(flags)) return;
    const response = await ctx.reply(text, {
      protect_content: true,
      disable_notification: true,
      reply_markup: text === help && rows.length
        ? { inline_keyboard: rows }
        : keyboard(button, code),
    });
    if (receiptOffer && available(flags) && allowed(receiptOffer, flags)) {
      await recordLookup?.(ctx, "journey", response);
    }
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    const cancel = q.data.startsWith("bun_no:");
    const pick = q.data.startsWith("bun_pick:");
    const checking = q.data.startsWith("bun_rd:");
    if (!checking && !pick && !cancel && !q.data.startsWith("bundle:")) return next();
    const id = q.data.slice(7);
    if (
      !available(flags) || (!pick && !uuid.test(id)) || !m ||
      m.forward_origin || m.chat.type !== "private" ||
      m.chat.id !== q.from.id || q.from.is_bot !== false ||
      m.from?.id !== bot.botInfo.id ||
      !m.reply_markup?.inline_keyboard.flat().some((b) =>
        "callback_data" in b && b.callback_data === q.data
      )
    ) return;
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!available(flags)) return;
    const code = q.from.language_code || "vi", args = { p_journey: id };
    if (pick) {
      const kind = q.data.slice(9);
      if (
        m.text !== menu(code).help || !Number.isSafeInteger(m.date) ||
        m.date <= 0
      ) return;
      let selected;
      try {
        // The server checks the original menu timestamp against the active link.
        selected = await select(m.chat.id, m.date, kind, code);
      } catch {
        if (available(flags) && menu(code).choices.includes(kind)) {
          await ctx.reply(words[language(code)][2] + "\n/bundle", {
            protect_content: true,
          });
        }
        return;
      }
      if (selected && available(flags) && menu(code).choices.includes(kind)) {
        if (!selected.button) {
          await ctx.reply(selected.text, { protect_content: true });
          return;
        }
        await ctx.editMessageText(selected.text, {
          reply_markup: keyboard(selected.button, code),
        });
      }
      return;
    }
    const locale = language(code);
    const warning = words[locale][2] + "\n/bundle " + id;
    if (checking && (!m.has_protected_content || !m.from.is_bot ||
      m.reply_markup.inline_keyboard.flat().length !== 1 ||
      !Object.values(words).some(w => m.text === w[2] + "\n/bundle " + id))) return;
    const startedAt = Math.floor(Date.now() / 1000);
    let text, attempted = false, countLookup = false, unavailable = false;
    let offer: Offer | undefined;
    try {
      const zone = await serviceZone?.(m.chat.id);
      const state = await rpc("status", m.chat.id, args);
      if (state?.preview?.id !== id) {
        unavailable = checking;
        throw Error();
      }
      offer = state.preview;
      if (!offer || !allowed(offer, flags)) return;
      // A recovery button can only read the stored outcome. A pending
      // quote must never fall through to confirmation or cancellation.
      if (checking && !state.result) throw Error("no stored outcome");
      if (!state.result && summary(state.preview, code, zone) !== m.text) {
        throw Error();
      }
      let outcome = state.result;
      if (outcome == null) {
        try {
          attempted = true;
          outcome = await rpc(cancel ? "cancel" : "confirm", m.chat.id, args);
        } catch (error) {
          // The write may have committed. Read the same linked bundle once, never resubmit.
          if (!allowed(offer, flags)) return;
          const current = await rpc("status", m.chat.id, args);
          if (!allowed(offer, flags)) return;
          if (current?.preview?.id !== id || !current.result || !allowed(current.preview, flags) ||
            summary(current.preview, code, zone) !== m.text) throw error;
          outcome = current.result;
        }
      }
      if (!allowed(offer, flags)) return;
      countLookup = outcome.status === "CONFIRMED" || outcome.status === "PARTIALLY_CONFIRMED";
      text = await resultText(offer, outcome, code, flags,
        (op, args) => rpc(op, m.chat.id, args), zone);
      if (!allowed(offer, flags)) return;
    } catch {
      if (!available(flags) || (offer && !allowed(offer, flags))) return;
      const retry = attempted || (checking && !unavailable);
      await ctx.reply(unavailable ? words[locale][2] : warning, {
        protect_content: true, disable_notification: true,
        reply_markup: retry ? { inline_keyboard: [[{
          text: checkBundle[locale], callback_data: "bun_rd:" + id,
        }]] } : undefined,
      });
      return;
    }
    const lookup = "/bundle " + id;
    if (checking) {
      const response = await ctx.reply(text + "\n" + lookup, { protect_content: true, disable_notification: true });
      if (countLookup && allowed(offer, flags)) await recordLookup?.(ctx, "journey", response, startedAt);
      return;
    }
    await editBookingReceipt(ctx, text + "\n" + lookup, lookup, () => !!offer && allowed(offer, flags));
  });
}
