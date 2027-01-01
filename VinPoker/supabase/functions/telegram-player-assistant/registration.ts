import { clubTime } from "./clubTime.ts";
import type { LookupRecorder } from "./webhook.ts";
import { editBookingReceipt } from "./receiptEdit.ts";
import { cashierLookup, ticketPayment, ticketStatusButtons, ticketText, ticketUnavailable } from "./ticket.ts";
import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";
import { reminderHint } from "./reminder.ts";

const checkLabel = {
  vi: "Kiểm tra đăng ký", en: "Check registration", ja: "登録状況を確認",
  ko: "등록 상태 확인", th: "ตรวจสอบการลงทะเบียน", "zh-CN": "查询报名状态",
};
const uncertainRegistration = {
  vi: "Chưa xác minh được kết quả đăng ký. Không đăng ký hoặc thanh toán lại. Bấm nút bên dưới để kiểm tra hoặc hỏi thu ngân.",
  en: "We couldn't verify the registration result. Don't register or pay again. Check with the button below or ask the cashier.",
  ja: "登録結果を確認できません。再登録や再支払いはせず、下のボタンで確認するか、会計担当者にお問い合わせください。",
  ko: "등록 결과를 확인할 수 없습니다. 다시 등록하거나 결제하지 마세요. 아래 버튼으로 확인하거나 카운터에 문의하세요.",
  th: "ยังตรวจสอบผลการลงทะเบียนไม่ได้ อย่าลงทะเบียนหรือชำระเงินซ้ำ โปรดกดปุ่มด้านล่างเพื่อตรวจสอบหรือสอบถามแคชเชียร์",
  "zh-CN": "暂时无法核实报名结果。请勿重复报名或付款。请点击下方按钮查询，或向收银员核实。",
};
const noReceipt = {
  vi: "Chưa thấy đăng ký từ báo giá này. Nếu đã xác nhận, hãy hỏi thu ngân trước khi đăng ký hoặc thanh toán lại.",
  en: "No registration found for this quote yet. If you confirmed, check with the cashier before registering or paying again.",
  ja: "この見積もりの登録はまだ確認できません。確定済みの場合は再登録や再支払いの前に会計担当者にご確認ください。",
  ko: "이 견적의 등록 내역이 아직 없습니다. 이미 확정했다면 재등록이나 재결제 전에 카운터에 문의하세요.",
  th: "ยังไม่พบการลงทะเบียนจากใบเสนอราคานี้ หากยืนยันแล้ว โปรดสอบถามแคชเชียร์ก่อนลงทะเบียนหรือชำระเงินอีกครั้ง",
  "zh-CN": "暂未查到此报价对应的报名。如已确认，请先向收银员核实，切勿重复报名或付款。",
};
const copy = {
  vi: [
    "Đăng ký lần đầu",
    "Phí CLB",
    "Phí dịch vụ",
    "Tổng",
    "Hết hạn",
    "Xác nhận đăng ký",
    "Chưa giữ ghế. Chưa thu tiền.",
    "Không thể xác nhận. Kiểm tra liên kết và yêu cầu báo giá mới.",
    "Mã đăng ký",
    "Kiểm tra thanh toán và ghế bằng",
  ],
  en: [
    "Initial registration",
    "Club fee",
    "Service fee",
    "Total",
    "Expires",
    "Confirm registration",
    "No seat held or payment taken.",
    "Unable to confirm. Check your link and request a new quote.",
    "Registration code",
    "Check payment and seat with",
  ],
  ja: [
    "初回登録",
    "クラブ料金",
    "サービス料",
    "合計",
    "有効期限",
    "登録を確定",
    "席の確保・決済はまだです。",
    "連携を確認し、見積もりを再取得してください。",
    "登録番号",
    "支払いと座席の確認",
  ],
  ko: [
    "최초 등록",
    "클럽 수수료",
    "서비스 수수료",
    "합계",
    "만료",
    "등록 확인",
    "좌석 확보 및 결제 전입니다.",
    "연결을 확인하고 새 견적을 요청하세요.",
    "등록 번호",
    "결제 및 좌석 확인",
  ],
  th: [
    "ลงทะเบียนครั้งแรก",
    "ค่าคลับ",
    "ค่าบริการ",
    "รวม",
    "หมดอายุ",
    "ยืนยันลงทะเบียน",
    "ยังไม่กันที่นั่งหรือเก็บเงิน",
    "โปรดตรวจสอบบัญชีที่เชื่อมและขอราคาใหม่",
    "รหัสลงทะเบียน",
    "ตรวจสอบการชำระเงินและที่นั่งด้วย",
  ],
  "zh-CN": [
    "首次报名",
    "俱乐部费用",
    "服务费",
    "合计",
    "有效期至",
    "确认报名",
    "尚未留座或收款。",
    "请检查账号绑定并重新获取报价。",
    "报名编号",
    "查询付款和座位",
  ],
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const amount = (v: unknown) => typeof v === "string" && /^\d{1,19}$/.test(v);
export function bindRegistration(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
  mode: "register" | "reentry" = "register",
  now: () => number = Date.now,
  ticketEnabled?: () => boolean,
  remindersEnabled?: () => boolean,
  recordLookup?: LookupRecorder,
) {
  const reentry = mode === "reentry";
  const pick = reentry ? "vp_repick:" : "vp_pick:",
    paymentCheck = reentry ? "vp_rebill:" : "vp_qbill:",
    check = reentry ? "vp_recheck:" : "vp_check:",
    confirm = reentry ? "vp_reconfirm:" : "vp_confirm:";
  const command = "/" + mode;
  function words(code: string) {
    const locale = language(code);
    const labels = [...copy[locale]];
    if (reentry) {
      labels[0] = {
        vi: "Đăng ký lại",
        en: "Re-entry",
        ja: "リエントリー",
        ko: "재참가",
        th: "ลงทะเบียนซ้ำ",
        "zh-CN": "重新报名",
      }[locale];
      labels[5] = labels[0] + " · " + labels[5];
    }
    return labels;
  }
  async function rpc(
    op: "options" | "quote" | "confirm" | "quote_ticket",
    chat: number,
    args: Record<string, unknown>,
  ) {
    if (enabled() !== true) return null;
    const action = op === "quote_ticket" ? op : mode + "_" + op;
    const r = await request("/rest/v1/rpc/assistant_" + action, {
      ...(op === "quote_ticket" ? { signal: AbortSignal.timeout(5000) } : {}),
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_club: club,
        p_chat: chat,
        p_bot: bot.botInfo.id,
        ...args,
      }),
    });
    if (!r.ok && op === "quote_ticket" && r.status < 500 && r.status !== 408 && r.status !== 429) return;
    if (!r.ok) throw Error("registration unavailable");
    return r.json();
  }
  async function readReceipt(chat: number, id: string) {
    const result = await rpc("quote_ticket", chat, { p_quote: id, p_reentry: reentry });
    if (result?.state === "unrecorded") return Object.keys(result).length === 1 ? null : undefined;
    if (result?.ticket?.reentry !== reentry || typeof result.reference !== "string" ||
      !["pending", "confirmed", "cancelled"].includes(result.ticket.registration) ||
      !(reentry ? /^REENTRY-[A-F0-9]{8}$/ : /^VINREG[A-Z0-9]{8}$/).test(result.reference)) return;
    return { reference: result.reference, ticket: result.ticket };
  }
  // A display consistency check only. Cashier validates the linked quote on commit.
  async function confirmationData(id: string, text: string) {
    const input = new TextEncoder().encode(confirm + id + "\n" + text);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
    const tag = btoa(String.fromCharCode(...digest.slice(0, 10))).replace(/=+$/, "");
    return confirm + id + ":" + tag;
  }
  async function preview(q: Awaited<ReturnType<typeof rpc>>, c: string[], code: string) {
    if (
      !q || typeof q.id !== "string" || !uuid.test(q.id) ||
      typeof q.name !== "string" || !q.name.trim() || q.name.length > 200 ||
      !Number.isFinite(q.start) || !Number.isFinite(new Date(q.start * 1000).getTime()) || typeof q.expires !== "string" ||
      !(Date.parse(q.expires) > now()) ||
      ![q.buyIn, q.rake, q.fee, q.total].every(amount) ||
      BigInt(q.total) <= 0n ||
      BigInt(q.buyIn) + BigInt(q.rake) + BigInt(q.fee) !== BigInt(q.total)
    ) {
      return { text: c[7], options: { protect_content: true } };
    }
    const money = (v: string) => BigInt(v).toLocaleString("en-US") + " VND";
    const text = [
      c[0] + " · " + q.name.replace(/[\r\n]/g, " "),
      clubTime(q.start * 1000, q.zone),
      "Buy-in · " + money(q.buyIn),
      c[1] + " · " + money(q.rake),
      c[2] + " · " + money(q.fee),
      c[3] + " · " + money(q.total),
      c[4] + " · " + clubTime(Date.parse(q.expires), q.zone),
      c[6],
    ].join("\n");
    const data = await confirmationData(q.id, text);
    if (Date.parse(q.expires) <= now()) {
      return { text: c[7], options: { protect_content: true } };
    }
    return {
      text,
      options: {
        protect_content: true,
        link_preview_options: { is_disabled: true },
        reply_markup: {
          inline_keyboard: [[{
            text: c[5],
            callback_data: data,
          }], ...(ticketEnabled?.() === true ? [[{
            text: checkLabel[language(code)],
            callback_data: check + data.slice(confirm.length),
          }]] : [])],
        },
      },
    };
  }
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message;
    if (m.text.trim().split(/\s+/)[0].toLowerCase() !== command) return next();
    if (
      m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0 ||
      !Number.isSafeInteger(m.message_id) || m.message_id <= 0 ||
      !Number.isSafeInteger(m.date)
    ) return;
    const c = words(m.from.language_code || "vi");
    if (m.text.trim() === command) {
      const locale = language(m.from.language_code || "vi");
      const choices = await rpc("options", m.chat.id, { p_sent: m.date });
      if (!enabled()) return;
      if (
        !Array.isArray(choices) || !choices.length || choices.length > 8 ||
        choices.some((t) =>
          !t || !uuid.test(t.id) || typeof t.name !== "string" ||
          !Number.isFinite(t.start) || !Number.isFinite(new Date(t.start * 1000).getTime())
        )
      ) {
        await ctx.reply(c[7], { protect_content: true });
        return;
      }
      const prompt = {
        vi: "Chọn giải để xem báo giá",
        en: "Choose a tournament for a quote",
        ja: "大会を選択して料金を確認",
        ko: "대회를 선택해 금액을 확인하세요",
        th: "เลือกการแข่งขันเพื่อดูราคา",
        "zh-CN": "选择赛事查看报价",
      }[locale];
      await ctx.reply(c[0] + " · " + prompt, {
        protect_content: true,
        reply_markup: {
          inline_keyboard: choices.map(
            (t) => [{
              text: clubTime(t.start * 1000, t.zone) + " · " +
                Array.from(t.name.replace(/[\r\n]/g, " ")).slice(0, 35).join(
                  "",
                ),
              callback_data: pick + t.id,
            }],
          ),
        },
      });
      return;
    }
    const tour = m.text.trim().split(/\s+/);
    const q = tour.length === 2 && tour[0] === command && uuid.test(tour[1])
      ? await rpc("quote", m.chat.id, {
        p_tour: tour[1],
        p_request: m.message_id,
        p_sent: m.date,
      })
      : null;
    const answer = await preview(q, c, m.from.language_code || "vi");
    if (enabled()) await ctx.reply(answer.text, answer.options);
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    const selecting = q.data.startsWith(pick);
    const payment = q.data.startsWith(paymentCheck);
    const checking = payment || q.data.startsWith(check);
    if (!selecting && !checking && !q.data.startsWith(confirm)) return next();
    const id = selecting ? q.data.slice(pick.length) : q.data.split(":")[1];
    if (
      !uuid.test(id) || !m || m.forward_origin || m.chat.type !== "private" ||
      m.from?.id !== bot.botInfo.id || q.from.is_bot !== false ||
      m.chat.id !== q.from.id ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0 ||
      !Number.isSafeInteger(m.message_id) || m.message_id <= 0 ||
      !m.reply_markup?.inline_keyboard.some((row) =>
        row.some((b) => "callback_data" in b && b.callback_data === q.data)
      )
    ) return;
    if (enabled() !== true) {
      await ctx.answerCallbackQuery().catch(() => undefined);
      return;
    }
    const c = words(q.from.language_code || "vi");
    if (selecting) {
      const quote = await rpc("quote", m.chat.id, {
        p_tour: id,
        // One menu can quote different tournaments. Reserve the upper range for callback updates.
        p_request: 2 ** 32 + ctx.update.update_id,
        p_sent: m.date,
      });
      await ctx.answerCallbackQuery().catch(() => undefined);
      const answer = await preview(quote, c, q.from.language_code || "vi");
      if (enabled()) await ctx.reply(answer.text, answer.options);
      return;
    }
    // Finish the Telegram round trip before the server locks and checks the binding.
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (enabled() !== true) return;
    const locale = language(q.from.language_code || "vi");
    const receiptActions = async (text: string) => {
      const suffix = (await confirmationData(id, text)).slice(confirm.length);
      return ticketStatusButtons(locale, check + suffix, paymentCheck + suffix);
    };
    const retryReceipt = async () => {
      if (!enabled() || !ticketEnabled?.()) return;
      const text = uncertainRegistration[locale];
      const data = await confirmationData(id, text);
      if (!enabled() || !ticketEnabled()) return;
      await ctx.reply(text, {
        protect_content: true, disable_notification: true,
        reply_markup: { inline_keyboard: [[{
          text: checkLabel[locale], callback_data: check + data.slice(confirm.length),
        }]] },
      });
    };
    if (checking) {
      if (ticketEnabled?.() !== true || !m.text || (payment && !m.has_protected_content) ||
          confirm + q.data.slice(payment ? paymentCheck.length : check.length) !== await confirmationData(id, m.text) ||
          !enabled() || !ticketEnabled()) return;
      // A lookup must never retry Cashier, consume the quote or replace its keyboard.
      // Telegram dates the original quote, not the tap. Capture the start before
      // verifying its binding so a later relink cannot inherit this receipt.
      const startedAt = Math.floor(now() / 1000);
      let text = ticketUnavailable[locale], found = false;
      try {
        const result = await readReceipt(m.chat.id, id);
        if (result === null) text = noReceipt[locale];
        else if (result) {
          found = true;
          text = (payment ? ticketPayment : ticketText)(locale, result.ticket) + "\n/ticket " + result.reference;
        }
      } catch { return retryReceipt(); }
      if (enabled() && ticketEnabled()) {
        // Keep both actions bound to this quote even if the account is relinked later.
        const actions = found ? await receiptActions(text) : undefined;
        if (!enabled() || !ticketEnabled()) return;
        const response = await ctx.reply(text, { protect_content: true, disable_notification: true,
          reply_markup: actions,
        });
        if (found) await recordLookup?.(ctx, "ticket", response, startedAt);
      }
      return;
    }
    if (!m.text || q.data !== await confirmationData(id, m.text)) {
      if (enabled()) await ctx.reply(c[7], { protect_content: true });
      return;
    }
    let r, recovered;
    try {
      r = await rpc("confirm", m.chat.id, { p_quote: id });
    } catch (error) {
      // Cashier may have committed before the response was lost. Only read the same quote.
      if (!enabled()) return;
      if (!ticketEnabled?.()) throw error;
      try {
        recovered = await readReceipt(m.chat.id, id);
      } catch {
        // Another tap may already have updated the original message. Keep it intact.
        // A separate status button can only read this quote under the current binding.
        return retryReceipt();
      }
      if (!enabled() || !ticketEnabled()) return;
      // A completed read with no usable receipt is not permission to replay the write.
      if (!recovered) {
        await ctx.reply(recovered === null ? noReceipt[locale] : ticketUnavailable[locale], {
          protect_content: true, disable_notification: true,
        });
        return;
      }
      r = { reference: recovered.reference, status: recovered.ticket.registration };
    }
    if (enabled() !== true) return;
    if (
      r?.status === "BUNDLED" && typeof r.id === "string" && uuid.test(r.id)
    ) {
      await ctx.reply("/bundle " + r.id, { protect_content: true });
      return;
    }
    const recorded = r && typeof r.reference === "string" &&
        (reentry ? /^REENTRY-[A-F0-9]{8}$/ : /^VINREG[A-Z0-9]{8}$/).test(
          r.reference,
        ) &&
        ["pending", "confirmed", "cancelled"].includes(r.status);
    const text = recovered
      ? ticketText(locale, recovered.ticket) + "\n/ticket " + recovered.reference
      : recorded
      ? (r.status === "cancelled" ? ticketText(locale, { registration: r.status, reentry }) + "\n" : "") +
        c[8] + " · " + r.reference + "\n" +
        (ticketEnabled?.() === true
          ? c[9] + "\n/ticket " + r.reference
          : cashierLookup[locale]) +
        (!reentry && r.status !== "cancelled" && remindersEnabled?.() === true
          ? "\n" + reminderHint(locale, r.reference) : "")
      : c[7];
    const actions = recorded && ticketEnabled?.() ? await receiptActions(text) : undefined;
    if (!enabled() || (actions && !ticketEnabled?.())) return;
    await editBookingReceipt(ctx, text, async () => {
      // The link may have changed while Telegram was trying to edit the quote.
      // Verify the same receipt again without replaying confirmation.
      if (recorded && ticketEnabled?.() === true) {
        try {
          const current = await readReceipt(m.chat.id, id);
          if (ticketEnabled() && current && current.reference === r.reference) {
            const hint = "/ticket " + current.reference;
            const buttons = await receiptActions(hint);
            if (ticketEnabled()) return { text: hint, actions: buttons };
          }
        } catch { /* A missing read must not cause another confirmation. */ }
      }
      return ticketUnavailable[locale];
    }, enabled, actions);
  });
}
