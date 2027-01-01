import type { ServiceZone } from "./clubTime.ts";
import type { LookupRecorder } from "./webhook.ts";
import { serviceReply } from "./ticket.ts";
import { helpLink } from "./journeyHelp.ts";
import type { Bot, Context } from "grammy";
import { editBookingReceipt } from "./receiptEdit.ts";
import { language } from "./publicKnowledge.ts";
import { receipt, time, validOrderSlots, verifyOrderTerms } from "./journey.ts";
const uncertainBooking = {
  vi: ["Chưa rõ kết quả. Không đặt lại hoặc thanh toán thêm trước khi kiểm tra với CLB.", "Tra cứu đặt chỗ"],
  en: ["Outcome unknown. Check with the club before booking again or making another payment.", "Check booking"],
  ja: ["結果を確認できません。再予約や追加のお支払いの前にクラブにご確認ください。", "予約状況を確認"],
  ko: ["결과를 확인할 수 없습니다. 다시 예약하거나 추가로 결제하기 전에 클럽에 문의하세요.", "예약 조회"],
  th: ["ยังไม่ทราบผล โปรดตรวจสอบกับคลับก่อนจองซ้ำหรือชำระเงินเพิ่ม", "ตรวจสอบการจอง"],
  "zh-CN": ["结果尚未确认。请先联系俱乐部核实，切勿重复预订或再次付款。", "查询预订"],
};
const selectionHelp = {
  vi: ["Chọn ít nhất một đêm phòng hoặc chuyến xe rồi bấm Xem giá.",
    "Chưa tạo được báo giá. Dùng /book để chọn lại. Nếu đặt nhiều đêm cùng phòng, hãy chọn các đêm liên tiếp."],
  en: ["Select at least one room night or ride, then tap Get quote.",
    "No quote available. Choose again with /book. For the same room, select consecutive nights."],
  ja: ["宿泊日または送迎を一つ以上選び、見積もりを表示してください。",
    "見積もりを作成できませんでした。/book で選び直してください。同じ部屋では連続する宿泊日を選んでください。"],
  ko: ["숙박일이나 차량을 하나 이상 선택한 후 견적을 확인하세요.",
    "견적을 만들 수 없습니다. /book 으로 다시 선택하세요. 같은 객실은 연속된 숙박일을 선택하세요."],
  th: ["เลือกคืนที่พักหรือรถอย่างน้อยหนึ่งรายการ แล้วกดดูราคา",
    "ยังออกใบเสนอราคาไม่ได้ ใช้ /book เพื่อเลือกใหม่ หากพักห้องเดิมหลายคืน โปรดเลือกคืนที่ต่อเนื่องกัน"],
  "zh-CN": ["请至少选择一晚住宿或一趟接送，再查看报价。",
    "暂时无法生成报价。请使用 /book 重新选择。同一房间请选择连续的住宿日期。"],
};
const emptyInventory = {
  vi: "Hiện không còn phòng hoặc chuyến xe nào để đặt. Bạn có thể hỏi nhân viên hoặc xem lại sau bằng /book.",
  en: "No rooms or rides are available to book right now. Ask staff or check again later with /book.",
  ja: "現在予約できる客室や送迎はありません。スタッフにお問い合わせいただくか、後ほど /book でご確認ください。",
  ko: "현재 예약 가능한 객실이나 차량이 없습니다. 직원에게 문의하거나 나중에 /book 으로 다시 확인하세요.",
  th: "ขณะนี้ไม่มีห้องพักหรือรถให้จอง โปรดสอบถามพนักงานหรือตรวจสอบอีกครั้งภายหลังด้วย /book",
  "zh-CN": "目前没有可预订的客房或接送车辆。请咨询工作人员，或稍后使用 /book 再次查看。",
};
export const copy = {
  vi: [
    "Chọn từng đêm phòng hoặc chuyến xe",
    "Xem giá",
    "Chưa giữ chỗ. Có thể chỉ đặt được một phần.",
    "Xác nhận đặt",
    "Thử lại /book hoặc liên hệ nhân viên.",
    "Hết hạn",
    "Hủy báo giá",
  ],
  en: [
    "Choose room nights or rides",
    "Get quote",
    "No hold. Some items may fail.",
    "Confirm booking",
    "Retry /book or contact staff.",
    "Expires",
    "Cancel quote",
  ],
  ja: [
    "宿泊日・送迎を選択",
    "見積もり",
    "未確保。一部のみ予約される場合があります。",
    "予約確定",
    "/book またはスタッフへ",
    "有効期限",
    "見積もりを取り消す",
  ],
  ko: [
    "숙박일 또는 차량 선택",
    "견적",
    "미확정. 일부만 예약될 수 있습니다.",
    "예약 확정",
    "/book 또는 직원에게 문의",
    "만료",
    "견적 취소",
  ],
  th: [
    "เลือกคืนที่พักหรือรถ",
    "ดูราคา",
    "ยังไม่กันที่ อาจจองได้บางส่วน",
    "ยืนยันการจอง",
    "ลอง /book หรือติดต่อเจ้าหน้าที่",
    "หมดอายุ",
    "ยกเลิกใบเสนอราคา",
  ],
  "zh-CN": [
    "选择住宿日期或接送",
    "查看报价",
    "尚未保留，可能仅部分预订成功。",
    "确认预订",
    "请重试 /book 或联系员工",
    "有效期至",
    "取消报价",
  ],
};
const recentType = {
  vi: ["Đặt riêng", "Gói"],
  en: ["Standalone", "Bundle"],
  ja: ["単独", "セット"],
  ko: ["개별", "패키지"],
  th: ["แยก", "แพ็กเกจ"],
  "zh-CN": ["单项", "套餐"],
};
const olderCopy = {
  vi: "Xem hành trình cũ hơn", en: "View earlier journeys", ja: "以前の旅程を見る",
  ko: "이전 일정 보기", th: "ดูแผนการเดินทางก่อนหน้า", "zh-CN": "查看更早的行程",
};
const restartCopy = {
  vi: ["Không còn hành trình cũ hơn.", "Xem danh sách mới nhất bằng cách gửi /journeys"],
  en: ["No earlier journeys.", "For the latest list, send /journeys"],
  ja: ["これより前の旅程はありません。", "最新の一覧を表示するには次のコマンドを送信してください /journeys"],
  ko: ["더 이전 일정이 없습니다.", "최신 목록을 보려면 다음 명령어를 보내세요 /journeys"],
  th: ["ไม่มีแผนการเดินทางก่อนหน้านี้", "ดูรายการล่าสุดโดยส่ง /journeys"],
  "zh-CN": ["没有更早的行程。", "查看最新列表，请发送 /journeys"],
};
const recentCopy = {
  vi: ["Chọn giờ bắt đầu dịch vụ để sao chép lệnh, rồi gửi lại để xem hành trình.", "Chưa có hành trình để xem."],
  en: ["Tap a service start time to copy the command, then send it to view the journey.", "No journeys to show."],
  ja: ["利用開始時刻を押してコマンドをコピーし、送信すると旅程を確認できます。", "表示できる旅程はありません。"],
  ko: ["서비스 시작 시간을 눌러 명령어를 복사한 후 전송하면 일정을 볼 수 있습니다.", "표시할 일정이 없습니다."],
  th: ["แตะเวลาเริ่มบริการเพื่อคัดลอกคำสั่ง แล้วส่งเพื่อดูแผนการเดินทาง", "ไม่มีแผนการเดินทางให้แสดง"],
  "zh-CN": ["点击服务开始时间复制命令，再发送命令查看行程。", "暂无可查看的行程。"],
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const money = (n: number) => Number.isSafeInteger(n) && n >= 0;
function line(kind: string, label: string, start: number, price: number, zone?: string) {
  if (
    !["room", "ride"].includes(kind) || typeof label !== "string" ||
    !label.trim() || label.length > 120 || /[\n\r]/.test(label) || !money(price)
  ) throw Error("item");
  return (kind === "room" ? "🏨 " : "🚐 ") + label + " · " + time(start, zone) +
    " · " + price.toLocaleString("en-US") + " VND";
}
export function preview(
  v: Record<string, unknown>,
  selected: string[],
  c: string[],
  zone?: string,
) {
  if (
    !v || typeof v.id !== "string" || !uuid.test(v.id) ||
    v.status !== "AWAITING_CONFIRMATION" || v.currency !== "VND" ||
    !Array.isArray(v.orders) || typeof v.expires !== "string" ||
    Date.parse(v.expires) <= Date.now()
  ) throw Error("quote");
  const pending = new Set(selected), lines: string[] = [];
  const orderIds = new Set<string>(), seen = new Set<string>();
  if (pending.size !== selected.length || pending.size > 32 ||
    selected.some(id => typeof id !== "string" || !uuid.test(id))) throw Error("slots");
  let total = 0;
  for (const order of v.orders) {
    if (typeof order.id !== "string" || !uuid.test(order.id) || orderIds.has(order.id)) {
      throw Error("order id");
    }
    orderIds.add(order.id);
    if (!validOrderSlots(order, seen)) throw Error("slots");
    for (const slot of order.slots) {
      if (!pending.delete(slot.id)) throw Error("selection");
      lines.push(line(order.kind, order.label, slot.start, slot.price, zone));
    }
    total += order.price;
  }
  if (!money(total) || total !== v.total || pending.size || !lines.length) {
    throw Error("total");
  }
  return {
    text: [
      ...lines,
      "Σ " + total.toLocaleString("en-US") + " VND",
      c[2],
      c[5] + " " + time(Date.parse(v.expires) / 1000, zone),
      "/journey " + v.id,
    ].join("\n"),
    reply_markup: {
      inline_keyboard: [[{ text: c[3], callback_data: "jb_ok:" + v.id }], [{
        text: c[6],
        callback_data: "jb_no:" + v.id,
      }]],
    },
  };
}
function restorePreview(state: Record<string, unknown>, labels: string[], zone?: string) {
  if (!Array.isArray(state.orders)) throw Error("missing orders");
  const slots = state.orders.flatMap(order => order.slots.map((slot: { id: string }) => slot.id));
  const offer = preview(state, slots, labels, zone);
  if (offer.text.length > 4096) throw Error("quote too long");
  return offer;
}

export function bindBooking(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
  bundleEnabled = () => false,
  recordLookup?: LookupRecorder,
  serviceZone?: ServiceZone,
) {
  class StatusDenied extends Error {}
  async function rpc(op: string, chat: number, args: Record<string, unknown>) {
    if (!enabled()) throw Error("disabled");
    const r = await request("/rest/v1/rpc/assistant_journey_" + op, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_bot: bot.botInfo.id,
        p_chat: chat,
        p_club: club,
        ...args,
      }),
    });
    if (op === "status" && r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status)) {
      throw new StatusDenied("unavailable");
    }
    if (!r.ok) throw Error("unavailable");
    return r.json();
  }
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message;
    const inherited = serviceReply(ctx, "journey");
    const [command, id, ...rest] = (inherited ?? m.text.trim()).split(/\s+/);
    const recent = command.toLowerCase() === "/journeys";
    if (!recent && command.toLowerCase() !== "/journey") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const code = m.from.language_code || "vi";
    if (recent && (rest.length || (id !== undefined && !uuid.test(id)) || !Number.isSafeInteger(m.date))) return;
    const zone = recent || (uuid.test(id) && !rest.length) ? await serviceZone?.(m.chat.id) : undefined;
    if (recent) {
      const locale = language(code);
      const labels = recentCopy[locale];
      let rows: { text: string; copy_text: { text: string } }[][] | undefined;
      try {
        const list = id
          ? await rpc("older", m.chat.id, { p_sent: m.date, p_journey: id })
          : await rpc("recent", m.chat.id, { p_sent: m.date });
        if (!Array.isArray(list) || list.length > 5) throw Error("invalid list");
        const seen = new Set<string>();
        if (id) seen.add(id);
        rows = list.map((item, index) => {
          if (item.more !== undefined && (item.more !== true || index !== 4)) throw Error("invalid continuation");
          if (typeof item.id !== "string" || !uuid.test(item.id) || seen.has(item.id) ||
            typeof item.bundle !== "boolean") throw Error("invalid journey");
          seen.add(item.id);
          const prefix = item.bundle && bundleEnabled() ? "/bundle " : "/journey ";
          return [{
            text: recentType[locale][item.bundle ? 1 : 0] + " · " + time(item.start, zone) + " · " + item.id.slice(0, 8),
            copy_text: { text: prefix + item.id },
          }];
        });
        if (list[4]?.more) {
          rows.push([{ text: olderCopy[locale], copy_text: { text: "/journeys " + list[4].id } }]);
        }
      } catch {
        rows = undefined;
      }
      if (!enabled()) return;
      const [end, restart] = restartCopy[locale];
      let text = rows ? labels[0] : receipt(null, "", code)[0];
      if (rows?.length === 0) text = id ? end : labels[1];
      if (id) text += "\n" + restart;
      const response = await ctx.reply(text, {
        protect_content: true,
        disable_notification: true,
        reply_markup: rows?.length ? { inline_keyboard: rows } : undefined,
      });
      if (rows?.length) await recordLookup?.(ctx, "journey", response);
      return;
    }
    let value;
    if (uuid.test(id) && !rest.length) {
      try {
        value = await rpc("status", m.chat.id, { p_journey: id });
      } catch {
        value = null;
      }
    }
    if (!enabled()) return;
    if (!inherited && value && value.id === id && value.status === "AWAITING_CONFIRMATION") {
      if (value.scope === "bundle" && bundleEnabled()) {
        await ctx.reply("/bundle " + id, { protect_content: true });
        return;
      }
      // Older readers do not distinguish bundle components. Never offer
      // standalone actions without an explicit server scope.
      if (value.scope === "standalone") {
        let offer;
        try {
          offer = restorePreview(value, copy[language(code)], zone);
        } catch {
          value = null;
        }
        if (offer) {
          await ctx.reply(offer.text, { protect_content: true, reply_markup: offer.reply_markup });
          return;
        }
      }
    }
    await sendReceipt(ctx, m.chat.id, value, id, code, zone);
  });

  async function sendReceipt(ctx: Context, chat: number, value: Awaited<ReturnType<typeof rpc>>,
    id: string, code: string, zone?: string, startedAt?: number) {
    const lines = receipt(value, id, code, zone);
    if (!id) lines[0] += "\n/journeys";
    const hasOrders = lines.length > 1;
    // A reply to any page must be able to re-read this journey. Keep the total
    // beside the final order and record a single lookup after the last send.
    const total = hasOrders ? "\n" + lines.pop() : "";
    const snapshot = lines.length > 8 ? JSON.stringify(value) : undefined;
    while (lines.length && enabled()) {
      let page = lines.splice(0, 8).join("\n");
      if (hasOrders) {
        if (!lines.length) page += total;
        page += "\n/journey " + id;
        if (!lines.length) page += helpLink(value.status, id, value.keep_state, code);
      }
      const response = await ctx.reply(page, {
        disable_notification: true,
        protect_content: true,
      });
      if (hasOrders && !lines.length) await recordLookup?.(ctx, "journey", response, startedAt);
      // A link can be revoked or a cancellation approved during the previous send.
      // Do not mix two versions, repeat a page, or count an incomplete lookup.
      if (lines.length && enabled()) {
        try {
          const current = await rpc("status", chat, { p_journey: id });
          if (!current || JSON.stringify(current) !== snapshot) return;
        } catch {
          return;
        }
      }
    }
  }

  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message;
    if (m.text.trim().toLowerCase() !== "/book") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.chat.id !== m.from.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const locale = language(m.from.language_code || "vi"), c = copy[locale];
    let rows;
    try {
      const zone = await serviceZone?.(m.chat.id);
      const list = await rpc("options", m.chat.id, { p_sent: m.date });
      if (!Array.isArray(list) || list.length > 16) {
        throw Error("menu");
      }
      rows = list.map((s, i) => {
        if (!uuid.test(s.id)) throw Error("id");
        return [{
          text: "○ " + (i + 1) + " " + line(s.kind, s.label, s.start, s.price, zone),
          callback_data: "jb_add:" + s.id,
        }];
      });
      if (rows.length) rows.push([{ text: c[1], callback_data: "jb_quote" }]);
    } catch {
      if (enabled()) await ctx.reply(c[4], { protect_content: true });
      return;
    }
    if (!enabled()) return;
    if (!rows.length) {
      await ctx.reply(emptyInventory[locale], { protect_content: true, disable_notification: true });
      return;
    }
    await ctx.reply(
      [c[0], ...rows.slice(0, -1).map((row) => row[0].text.slice(2))].join(
        "\n",
      ),
      { protect_content: true, reply_markup: { inline_keyboard: rows } },
    );
  });
  function warnBooking(ctx: Context, id: string, code: string, includeCommand: boolean) {
    const [warning, label] = uncertainBooking[language(code)];
    return ctx.reply(warning + (includeCommand ? "\n/journey " + id : ""), {
      protect_content: true, disable_notification: true,
      reply_markup: { inline_keyboard: [[{ text: label, callback_data: "jb_read:" + id }]] },
    });
  }

  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    if (!q.data.startsWith("jb_")) return next();
    if (
      !enabled() || !m || m.forward_origin || m.chat.type !== "private" ||
      m.chat.id !== q.from.id || q.from.is_bot !== false ||
      m.from?.id !== bot.botInfo.id || !Number.isSafeInteger(m.message_id) ||
      m.message_id <= 0
    ) return;
    const buttons = m.reply_markup?.inline_keyboard.flat().filter((b) =>
      "callback_data" in b
    );
    if (!buttons?.some((b) => b.callback_data === q.data)) return;
    const c = copy[language(q.from.language_code || "vi")];
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!enabled()) return;
    if (/^jb_(add|del):/.test(q.data)) {
      const rows = buttons.map((b) => {
        if (b.callback_data !== q.data) return [b];
        const add = q.data.startsWith("jb_add:");
        return [{
          text: (add ? "✓ " : "○ ") + b.text.slice(2),
          callback_data: (add ? "jb_del:" : "jb_add:") + q.data.slice(7),
        }];
      });
      await ctx.editMessageReplyMarkup({
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }
    if (q.data === "jb_quote") {
      const slots = buttons.filter((b) => b.callback_data.startsWith("jb_del:"))
        .map((b) => b.callback_data.slice(7));
      const help = selectionHelp[language(q.from.language_code || "vi")];
      if (!slots.length || slots.some(id => !uuid.test(id)) || new Set(slots).size !== slots.length) {
        await ctx.reply(slots.length ? help[1] : help[0], { protect_content: true, disable_notification: true });
        return;
      }
      let offer;
      try {
        const zone = await serviceZone?.(m.chat.id);
        const quote = await rpc("quote", m.chat.id, {
          p_sent: m.date,
          p_request: m.message_id,
          p_slots: slots,
        });
        if (quote !== null) offer = preview(quote, slots, c, zone);
      } catch {
        if (enabled()) await ctx.reply(c[4], { protect_content: true, disable_notification: true });
        return;
      }
      if (!enabled()) return;
      if (!offer) {
        await ctx.reply(help[1], { protect_content: true, disable_notification: true });
        return;
      }
      await ctx.editMessageText(offer.text, {
        reply_markup: offer.reply_markup,
      });
      return;
    }
    if (q.data.startsWith("jb_read:")) {
      const id = q.data.slice(8);
      const code = q.from.language_code || "vi";
      if (!uuid.test(id) || (!m.text?.endsWith("\n/journey " + id) &&
          !Object.values(uncertainBooking).some(([warning]) => m.text === warning))) return;
      const startedAt = Math.floor(Date.now() / 1000);
      const zone = await serviceZone?.(m.chat.id);
      let value;
      try {
        value = await rpc("status", m.chat.id, { p_journey: id });
      } catch (error) {
        if (!(error instanceof StatusDenied)) {
          if (enabled()) await warnBooking(ctx, id, code, false);
          return;
        }
        value = null;
      }
      // Even a pending quote must never restore write buttons on this path.
      if (enabled()) await sendReceipt(ctx, m.chat.id, value, id, q.from.language_code || "vi", zone, startedAt);
      return;
    }
    const id = q.data.slice(6);
    const cancel = q.data.startsWith("jb_no:");
    if ((!cancel && !q.data.startsWith("jb_ok:")) || !uuid.test(id)) return;
    const args = { p_journey: id };
    // Never echo a journey identifier if the server could not verify this chat's quote.
    const zone = await serviceZone?.(m.chat.id);
    const state = await rpc("status", m.chat.id, args).catch(() => null);
    if (!enabled()) return;
    if (state?.id !== id) {
      await ctx.reply(receipt(null, id, q.from.language_code || "vi")[0], {
        protect_content: true, disable_notification: true,
      });
      return;
    }
    let result, lostResponse = false;
    try {
      // A late click on the opposite button only retrieves the stored receipt.
      if (state.status === "AWAITING_CONFIRMATION") {
        if (state.scope === "bundle") {
          if (enabled() && bundleEnabled()) await ctx.reply("/bundle " + id, { protect_content: true });
          return;
        }
        if (state.scope !== undefined && state.scope !== "standalone") throw Error("scope");
        if (restorePreview(state, c, zone).text !== m.text) throw Error("changed quote");
        try {
          result = await rpc(cancel ? "cancel" : "confirm", m.chat.id, args);
        } catch {
          // The write may have committed. Re-read once without resubmitting either action.
          if (!enabled()) return;
          lostResponse = true;
          result = await rpc("status", m.chat.id, args);
          if (result?.id !== id || result.status === "AWAITING_CONFIRMATION") {
            throw Error("unresolved booking");
          }
        }
        // A concurrent action can win even when this click was a cancellation.
        // Accept the stored outcome only for the orders the guest reviewed.
        if (["EXPIRED", "CANCELLED", "BUNDLED"].includes(result?.status)) {
          if ("orders" in result || "confirmed_total" in result || "active_total" in result) {
            throw Error("conflicting terminal state");
          }
        } else {
          verifyOrderTerms(state.orders, result?.orders);
        }
      } else {
        result = state;
      }
    } catch {
      result = null;
    }
    if (!enabled()) return;
    if (result?.id === id && result.status === "BUNDLED") {
      await ctx.reply("/bundle " + id, { protect_content: true });
      return;
    }
    const lines = receipt(result, id, q.from.language_code || "vi", zone);
    if (
      !result || result.id !== id ||
      lines.length === 1 && !["EXPIRED", "CANCELLED"].includes(result.status)
    ) {
      if (lostResponse) {
        await warnBooking(ctx, id, q.from.language_code || "vi", true);
        return;
      }
      await ctx.reply("/journey " + id, { protect_content: true });
      return;
    }
    const lookup = "/journey " + id;
    const help = helpLink(result.status, id, result.keep_state, q.from.language_code);
    const render = (details: string[]) => [...details, lookup + help].join("\n");
    const full = render(lines);
    const text = full.length <= 4096 ? full : render(receipt(result, id, q.from.language_code || "vi", zone, "compact"));
    await editBookingReceipt(ctx, text.length <= 4096 ? text : lookup + help, lookup, enabled);
  });
}
