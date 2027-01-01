import type { LookupRecorder } from "./webhook.ts";
import { mealButton, mealRecovery, serviceReply } from "./ticket.ts";
import { editBookingReceipt } from "./receiptEdit.ts";
import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";

const noItems = {
  vi: "Hiện chưa có món nào để đặt. Bạn có thể xem lại thực đơn sau.",
  en: "No items are available to order right now. Please check the menu again later.",
  ja: "現在注文できる商品はありません。後ほどメニューをご確認ください。",
  ko: "지금 주문할 수 있는 메뉴가 없습니다. 잠시 후 다시 확인해 주세요.",
  th: "ขณะนี้ยังไม่มีรายการที่สั่งได้ โปรดตรวจสอบเมนูอีกครั้งภายหลัง",
  "zh-CN": "目前没有可点的餐品，请稍后再查看菜单。",
};
const checkMenu = {
  vi: "Dùng /menu kèm mã đăng ký để xem giá mới. Kiểm tra ghế và hỏi nhân viên trước khi đặt lại.",
  en: "Use /menu with your registration code for current prices. Check your seat and ask staff before reordering.",
  ja: "/menu に登録番号を添えて最新の料金をご確認ください。再注文前に座席を確認し、スタッフにご相談ください。",
  ko: "/menu 뒤에 등록 번호를 입력해 최신 가격을 확인하세요. 재주문 전 좌석을 확인하고 직원에게 문의하세요.",
  th: "ใช้ /menu ตามด้วยรหัสลงทะเบียนเพื่อดูราคาล่าสุด ตรวจสอบที่นั่งและสอบถามพนักงานก่อนสั่งซ้ำ",
  "zh-CN": "用 /menu 加报名编号查看最新价格。再次下单前请核对座位并咨询工作人员。",
};
const labels = {
  vi: [
    "Bàn",
    "Ghế",
    "Chưa xem được thực đơn. Kiểm tra mã đăng ký và ghế với nhân viên.",
  ],
  en: [
    "Table",
    "Seat",
    "Menu unavailable. Check registration and seat with staff.",
  ],
  ja: [
    "テーブル",
    "席",
    "メニューを表示できません。受付で登録と席をご確認ください。",
  ],
  ko: [
    "테이블",
    "좌석",
    "메뉴를 볼 수 없습니다. 직원에게 등록과 좌석을 확인하세요.",
  ],
  th: ["โต๊ะ", "ที่นั่ง", "ไม่มีเมนู กรุณาตรวจสอบการลงทะเบียนและที่นั่งกับเจ้าหน้าที่"],
  "zh-CN": ["桌号", "座位", "暂时无法查看菜单，请向员工核实报名和座位。"],
};
export async function readFoodStatus(
  request: (path: string, init: RequestInit) => Promise<Response>,
  club: string, botId: number, chat: number, id: string, code: keyof typeof food,
) {
  let text = food[code][2], recorded = false, retry = false;
  if (uuid.test(id)) {
    try {
      const r = await request("/rest/v1/rpc/assistant_fnb_status", {
        signal: AbortSignal.timeout(5000),
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: club,
          p_chat: chat,
          p_bot: botId,
          p_quote: id,
        }),
      });
      if (r.ok) {
        const value = await r.json();
        recorded = isFoodReceipt(value);
        text = foodStatus(value, code);
      } else {
        retry = r.status === 408 || r.status === 429 || r.status >= 500;
      }
    } catch {
      retry = true;
    }
  }
  // A failed read can be repeated by the customer. It is never a receipt.
  return { text: retry ? mealRecovery[code] : text, recorded, retry };
}

export function bindMenu(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  orders: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
  recordLookup: LookupRecorder,
) {
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message, inherited = serviceReply(ctx, "food");
    const [cmd, id, ...extra] = (inherited ?? m.text.trim()).split(/\s+/);
    if (cmd.toLowerCase() !== "/food") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const code = language(m.from.language_code || "vi");
    const { text, recorded, retry } = await readFoodStatus(request, club, bot.botInfo.id, m.chat.id, extra.length ? "" : id, code);
    if (enabled()) {
      const response = await ctx.reply(text, { protect_content: true, disable_notification: true,
        reply_markup: recorded || retry ? mealButton(code, id) : undefined });
      if (recorded) await recordLookup(ctx, "food", response);
    }
  });
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message, [cmd, ref, ...extra] = m.text.trim().split(/\s+/);
    if (cmd.toLowerCase() !== "/menu") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const locale = language(m.from.language_code || "vi"), c = labels[locale];
    const reply = (text: string) =>
      ctx.reply(text, {
        protect_content: true,
        link_preview_options: { is_disabled: true },
      });
    if (extra.length || !/^(VINREG|REENTRY-)[A-Z0-9]{8}$/.test(ref)) {
      await reply("/menu VINREG12345678\n/menu REENTRY-12345678");
      return;
    }
    const ids: string[] = [];
    let lines: string[];
    try {
      const r = await request("/rest/v1/rpc/assistant_fnb_menu", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: club,
          p_bot: bot.botInfo.id,
          p_chat: m.chat.id,
          p_reference: ref,
          p_sent: m.date,
        }),
      });
      if (!r.ok) throw Error();
      const v = await r.json();
      if (
        !v || ![v.tableNumber, v.seatNumber].every((n) =>
          Number.isSafeInteger(n) && n > 0
        ) || !Array.isArray(v.items)
      ) {
        throw Error();
      }
      lines = [c[0] + " " + v.tableNumber + " · " + c[1] + " " + v.seatNumber];
      for (const item of v.items) {
        if (
          typeof item.name !== "string" || !item.name.trim() ||
          item.name.length > 200 || /[\r\n]/.test(item.name) ||
          !Number.isSafeInteger(item.price) || item.price < 0
        ) {
          throw Error();
        }
        ids.push(item.id);
        lines.push(
          item.name + " · " + item.price.toLocaleString("en-US") + " VND",
        );
      }
    } catch {
      if (enabled()) await reply(c[2]);
      return;
    }
    if (!enabled()) return;
    if (!ids.length) {
      await reply(noItems[locale]);
      return;
    }
    if (!orders()) {
      while (lines.length && enabled()) {
        await reply(lines.splice(0, 15).join("\n"));
      }
      return;
    }
    if (ids.some((id) => !uuid.test(id)) || new Set(ids).size !== ids.length) {
      await reply(c[2]);
      return;
    }
    const header = lines.shift()!;
    const words = food[locale];
    while (ids.length && enabled() && orders()) {
      const page = ids.splice(0, 12);
      const rows = page.map((id, i) => buttons(id, 0, i + 1));
      rows.push([{ text: words[0], callback_data: "food_q:" + ref }]);
      await ctx.reply(
        [header, ...lines.splice(0, 12).map((s, i) => (i + 1) + ". " + s)].join(
          "\n",
        ),
        {
          protect_content: true,
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: rows },
        },
      );
    }
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    if (!q.data.startsWith("food_")) return next();
    if (
      !enabled() || !orders() || !m || m.forward_origin || m.chat.type !== "private" ||
      m.chat.id !== q.from.id || q.from.is_bot !== false ||
      m.from?.id !== bot.botInfo.id || !Number.isSafeInteger(m.message_id) ||
      m.message_id < 1
    ) return;
    const rows = m.reply_markup?.inline_keyboard;
    if (
      !rows?.flat().some((b) =>
        "callback_data" in b && b.callback_data === q.data
      )
    ) return;
    const locale = language(q.from.language_code || "vi"),
      w = food[locale],
      c = labels[locale];
    const [op, id] = q.data.split(":");
    const selected = new Map<string, number>();
    const edited = rows.slice(0, -1).map((row, i) => {
      const b = row[0];
      if (!b || !("callback_data" in b)) throw Error("menu row");
      const [, key, n] = b.callback_data.split(":");
      if (!uuid.test(key) || !/^\d{1,2}$/.test(n)) throw Error("menu data");
      let qty = Number(n);
      if (id === key) {
        qty = Math.min(
          99,
          Math.max(
            0,
            qty + (op === "food_plus" ? 1 : op === "food_minus" ? -1 : 0),
          ),
        );
      }
      if (qty) selected.set(key, qty);
      return buttons(key, qty, i + 1);
    });
    if (op === "food_q" && !selected.size) {
      await ctx.answerCallbackQuery({ text: w[0] + " · +" });
      return;
    }
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (!enabled() || !orders()) return;
    if (op === "food_plus" || op === "food_minus") {
      await ctx.editMessageReplyMarkup({
        reply_markup: { inline_keyboard: [...edited, rows[rows.length - 1]] },
      });
      return;
    }
    const rpc = async (action: string, args: object) => {
      const r = await request("/rest/v1/rpc/assistant_fnb_" + action, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: club,
          p_bot: bot.botInfo.id,
          p_chat: m.chat.id,
          ...args,
        }),
      });
      if (!r.ok) throw Error("food unavailable");
      return r.json();
    };
    if (op === "food_q") {
      const v = await rpc("quote", {
        p_reference: id,
        p_request: m.message_id,
        p_sent: m.date,
        p_lines: Array.from(
          selected,
          ([menu_item_id, qty]) => ({ menu_item_id, qty }),
        ),
      }).catch(() => null);
      if (!enabled() || !orders()) return;
      const lines: string[] = [];
      let total = 0;
      if (
        v && uuid.test(v.id) && v.method === "cash" && v.currency === "VND" &&
        Date.parse(v.expires) > Date.now() && Array.isArray(v.lines) &&
        [v.tableNumber, v.seatNumber].every((n) =>
          Number.isSafeInteger(n) && n > 0
        )
      ) {
        for (const line of v.lines) {
          if (
            !line || !selected.has(line.menu_item_id) ||
            selected.get(line.menu_item_id) !== line.qty ||
            typeof line.name !== "string" || !line.name.trim() ||
            line.name.length > 200 || /[\r\n]/.test(line.name) ||
            !Number.isSafeInteger(line.price) || line.price < 0
          ) {
            lines.length = 0;
            break;
          }
          selected.delete(line.menu_item_id);
          total += line.price * line.qty;
          lines.push(
            line.qty + " × " + line.name + " · " +
              line.price.toLocaleString("en-US") + " VND",
          );
        }
      }
      if (
        !lines.length || selected.size || !Number.isSafeInteger(total) ||
        total !== v.total
      ) {
        await ctx.reply(w[2], { protect_content: true });
        return;
      }
      const text = [
        c[0] + " " + v.tableNumber + " · " + c[1] + " " + v.seatNumber,
        ...lines,
        "Σ " + total.toLocaleString("en-US") + " VND",
        "⏳ " + new Date(v.expires).toISOString(),
        "/food " + v.id,
      ].join("\n");
      const data = await foodButton(v.id, m.message_id, text);
      if (!enabled() || !orders()) return;
      await ctx.editMessageText(text, {
        reply_markup: {
          inline_keyboard: [[{ text: w[1], callback_data: data }]],
        },
      });
    } else if (op === "food_ok" && uuid.test(id)) {
      const matches = m.text?.endsWith("\n/food " + id) &&
        q.data === await foodButton(id, m.message_id, m.text);
      if (!enabled() || !orders()) return;
      if (!matches) {
        await ctx.reply(w[2], { protect_content: true });
        return;
      }
      const v = await rpc("confirm", { p_quote: id }).catch(() => null);
      if (!enabled() || !orders()) return;
      if (
        v?.status === "BUNDLED" && typeof v.id === "string" && uuid.test(v.id)
      ) {
        await ctx.reply("/bundle " + v.id, { protect_content: true });
        return;
      }
      // Confirmation only identifies the original cash order. A replay can
      // arrive after payment, cancellation or a seat move. Read the current
      // receipt even if the write response was lost. Never retry the write.
      let current;
      try {
        current = await rpc("status", { p_quote: id });
      } catch {
        if (enabled() && orders()) {
          await ctx.reply(mealRecovery[locale], {
            protect_content: true, disable_notification: true, reply_markup: mealButton(locale, id),
          });
        }
        return;
      }
      if (!enabled() || !orders()) return;
      if (v === null && current && Object.keys(current).length === 1 &&
        (current.status === "quoted" || current.status === "quote_expired" || current.status === "quote_cancelled")) {
        await ctx.reply(foodStatus(current, locale), { protect_content: true, disable_notification: true });
        return;
      }
      if (
        !isFoodReceipt(current) ||
        !m.text?.includes("\nΣ " + current.total.toLocaleString("en-US") + " VND\n") ||
        (v !== null && (v.quote !== id || v.order !== current.order ||
          v.method !== "cash" || v.total !== current.total))
      ) {
        await ctx.reply(current ? w[2] + "\n/food " + id : w[2], { protect_content: true });
        return;
      }
      const lookup = "/food " + id;
      await editBookingReceipt(ctx, foodStatus(current, locale) + "\n" + lookup, lookup,
        () => enabled() && orders());
    }
  });
}
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function buttons(id: string, n: number, i: number) {
  return [{ text: "−", callback_data: "food_minus:" + id + ":" + n }, {
    text: "#" + i + " × " + n + "  +",
    callback_data: "food_plus:" + id + ":" + n,
  }];
}
const food = {
  vi: [
    "Xem giá",
    "Xác nhận đặt · Tiền mặt",
    "Chưa xác minh được. Hỏi nhân viên trước khi đặt lại.",
  ],
  en: [
    "Get quote",
    "Confirm · Cash",
    "Unverified. Ask staff before reordering.",
  ],
  ja: [
    "見積もり",
    "現金で注文",
    "再注文前にスタッフへ確認してください。",
  ],
  ko: [
    "견적",
    "현금 주문 확정",
    "재주문 전 직원에게 확인하세요.",
  ],
  th: [
    "ดูราคา",
    "ยืนยันเงินสด",
    "สอบถามพนักงานก่อนสั่งซ้ำ",
  ],
  "zh-CN": [
    "查看报价",
    "确认现金订单",
    "重新下单前请向员工核实。",
  ],
};
const states = {
  vi: [
    "Đang chờ thanh toán",
    "Đã thanh toán",
    "Đã giao",
    "Đã hủy",
    "Đơn hết hạn",
    "Báo giá chưa đặt",
    "Báo giá hết hạn",
    "Liên hệ nhân viên để xác minh vị trí.",
  ],
  en: [
    "Payment pending",
    "Paid",
    "Delivered",
    "Cancelled",
    "Order expired",
    "Quote only",
    "Quote expired",
    "Check location with staff.",
  ],
  ja: [
    "支払待ち",
    "支払済み",
    "配達済み",
    "キャンセル済み",
    "注文期限切れ",
    "見積のみ",
    "見積期限切れ",
    "受取場所をスタッフに確認してください。",
  ],
  ko: [
    "결제 대기",
    "결제 완료",
    "전달 완료",
    "취소",
    "주문 만료",
    "견적만 생성",
    "견적 만료",
    "직원에게 위치를 확인하세요.",
  ],
  th: [
    "รอชำระ",
    "ชำระแล้ว",
    "ส่งแล้ว",
    "ยกเลิก",
    "คำสั่งซื้อหมดอายุ",
    "ใบเสนอราคาเท่านั้น",
    "ใบเสนอราคาหมดอายุ",
    "ยืนยันตำแหน่งกับพนักงาน",
  ],
  "zh-CN": [
    "待付款",
    "已付款",
    "已送达",
    "已取消",
    "订单已过期",
    "仅报价",
    "报价已过期",
    "请向员工核实位置。",
  ],
};
export function isFoodReceipt(value: unknown): value is Record<string, unknown> & {
  order: string; total: number; status: string;
} {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.order === "string" && uuid.test(row.order) &&
    typeof row.status === "string" &&
    ["pending", "paid", "shipped", "cancelled", "expired"].includes(row.status) &&
    typeof row.total === "number" && Number.isSafeInteger(row.total) && row.total >= 0;
}
export function foodStatus(
  v: Record<string, unknown> | null,
  code: keyof typeof states,
) {
  if (v?.status === "quote_cancelled") {
    if (Object.keys(v).length !== 1) return food[code][2];
    return {
      vi: "Đã hủy báo giá. Chưa tạo đơn món.",
      en: "Quote cancelled. No food order placed.",
      ja: "見積もりを取り消しました。料理の注文はありません。",
      ko: "견적이 취소되었습니다. 음식 주문이 접수되지 않았습니다.",
      th: "ยกเลิกใบเสนอราคาแล้ว ยังไม่ได้สั่งอาหาร",
      "zh-CN": "报价已取消，未下餐饮订单。",
    }[code];
  }
  const i = [
    "pending",
    "paid",
    "shipped",
    "cancelled",
    "expired",
    "quoted",
    "quote_expired",
  ].indexOf(String(v?.status));
  if (!v || i < 0 || typeof v.status !== "string") return food[code][2];
  const s = states[code];
  if (i >= 5) return Object.keys(v).length === 1 ? s[i] + "\n" + checkMenu[code] : food[code][2];
  if (!isFoodReceipt(v)) return food[code][2];
  const lines = [s[i], v.order, v.total.toLocaleString("en-US") + " VND"];
  const c = labels[code];
  if (i < 2) {
    lines.push(
      v.destination === "current" &&
        [v.tableNumber, v.seatNumber].every((x) =>
          typeof x === "number" && Number.isSafeInteger(x) && x > 0
        )
        ? c[0] + " " + v.tableNumber + " · " + c[1] + " " + v.seatNumber
        : s[7],
    );
  }
  return lines.join("\n");
}

// Detect stale or edited displays within Telegram's callback limit. This is
// not authorization. The RPC independently checks the linked quote and seat.
export async function foodButton(id: string, message: number, text: string) {
  const input = new TextEncoder().encode(message + "\n" + text);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  const tag = Array.from(digest.slice(0, 9), b => b.toString(16).padStart(2, "0")).join("");
  return "food_ok:" + id + ":" + tag;
}
