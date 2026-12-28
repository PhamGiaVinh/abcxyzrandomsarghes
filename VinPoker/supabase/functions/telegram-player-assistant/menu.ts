import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";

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
export function bindMenu(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  orders: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message, [cmd, ref, ...extra] = m.text.trim().split(/\s+/);
    if (cmd.toLowerCase() !== "/menu") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin ||
      !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0
    ) return;
    const c = labels[language(m.from.language_code || "vi")];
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
        ) || !Array.isArray(v.items) || !v.items.length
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
      await reply(c[2]);
      return;
    }
    if (!orders()) {
      while (lines.length) await reply(lines.splice(0, 15).join("\n"));
      return;
    }
    if (ids.some((id) => !uuid.test(id)) || new Set(ids).size !== ids.length) {
      await reply(c[2]);
      return;
    }
    const header = lines.shift()!;
    const words = food[language(m.from.language_code || "vi")];
    while (ids.length) {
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
      !enabled() || !orders() || !m || m.chat.type !== "private" ||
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
      await ctx.editMessageText(
        [
          c[0] + " " + v.tableNumber + " · " + c[1] + " " + v.seatNumber,
          ...lines,
          "Σ " + total.toLocaleString("en-US") + " VND",
          "⏳ " + new Date(v.expires).toISOString(),
        ].join("\n"),
        {
          reply_markup: {
            inline_keyboard: [[{
              text: w[1],
              callback_data: "food_ok:" + v.id,
            }]],
          },
        },
      );
    } else if (op === "food_ok" && uuid.test(id)) {
      const v = await rpc("confirm", { p_quote: id }).catch(() => null);
      if (
        !v || v.quote !== id || !uuid.test(v.order) || v.method !== "cash" ||
        !Number.isSafeInteger(v.total) || v.total < 0
      ) {
        await ctx.reply(w[2], { protect_content: true });
        return;
      }
      await ctx.editMessageText(
        w[3] + " " + v.order + "\n" + v.total.toLocaleString("en-US") + " VND",
        { reply_markup: { inline_keyboard: [] } },
      );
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
    "Đã tạo đơn tiền mặt, chưa xác minh thanh toán",
  ],
  en: [
    "Get quote",
    "Confirm · Cash",
    "Unverified. Ask staff before reordering.",
    "Cash order created, payment unverified",
  ],
  ja: [
    "見積もり",
    "現金で注文",
    "再注文前にスタッフへ確認してください。",
    "現金注文・支払い未確認",
  ],
  ko: [
    "견적",
    "현금 주문 확정",
    "재주문 전 직원에게 확인하세요.",
    "현금 주문 생성, 결제 미확인",
  ],
  th: [
    "ดูราคา",
    "ยืนยันเงินสด",
    "สอบถามพนักงานก่อนสั่งซ้ำ",
    "สร้างคำสั่งซื้อเงินสด ยังไม่ยืนยันการชำระเงิน",
  ],
  "zh-CN": [
    "查看报价",
    "确认现金订单",
    "重新下单前请向员工核实。",
    "现金订单已创建，付款未核实",
  ],
};
