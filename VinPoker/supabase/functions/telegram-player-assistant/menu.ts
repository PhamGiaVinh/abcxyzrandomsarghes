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
        lines.push(
          item.name + " · " + item.price.toLocaleString("en-US") + " VND",
        );
      }
    } catch {
      await reply(c[2]);
      return;
    }
    while (lines.length) await reply(lines.splice(0, 15).join("\n"));
  });
}
