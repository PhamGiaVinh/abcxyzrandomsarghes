import { clubTime, type ServiceZone } from "./clubTime.ts";
import type { Bot } from "grammy";
import { language } from "./publicKnowledge.ts";

const copy = {
  vi: [
    "Chia sẻ với CLB",
    "Đã lưu giờ đến. Lịch xe giữ nguyên.",
    "Kiểm tra lại mã đơn xe và giờ đến.",
    "Giờ đến từ giờ xe chạy trở đi. Hãy liên hệ CLB.",
  ],
  en: [
    "Share with club",
    "Arrival saved. Pickup unchanged.",
    "Check ride ID and arrival time.",
    "Arrival at or after pickup. Contact the club.",
  ],
  ja: [
    "クラブに共有",
    "到着予定を保存しました。送迎時刻は変更されません。",
    "送迎番号と到着時刻を確認してください。",
    "到着は送迎時刻以降です。クラブにご連絡ください。",
  ],
  ko: [
    "클럽과 공유",
    "도착 예정 시간을 저장했습니다. 픽업 시간은 그대로입니다.",
    "차량 예약 번호와 도착 시간을 확인하세요.",
    "도착 시간이 픽업 시간과 같거나 늦습니다. 클럽에 문의하세요.",
  ],
  th: [
    "แชร์กับคลับ",
    "บันทึกเวลาถึงแล้ว เวลารถรับไม่เปลี่ยน",
    "ตรวจสอบรหัสรถและเวลาถึง",
    "ถึงพร้อมหรือหลังเวลารถรับ โปรดติดต่อคลับ",
  ],
  "zh-CN": [
    "分享给俱乐部",
    "到达时间已保存，接送时间不变。",
    "请检查接送订单号和到达时间。",
    "到达时间等于或晚于接送时间，请联系俱乐部。",
  ],
};
const withdrawal = {
  vi: [
    "Gỡ thông tin chuyến bay khỏi lịch đón? Đơn xe vẫn giữ nguyên.",
    "Ngừng chia sẻ",
    "Đã gỡ thông tin chuyến bay. Đơn xe vẫn giữ nguyên.",
  ],
  en: [
    "Remove flight details from the pickup list? Your ride stays booked.",
    "Stop sharing",
    "Flight details removed. Your ride stays booked.",
  ],
  ja: [
    "送迎リストからフライト情報を削除しますか？送迎予約は維持されます。",
    "共有を停止",
    "フライト情報を削除しました。送迎予約は維持されます。",
  ],
  ko: [
    "픽업 목록에서 항공편 정보를 삭제할까요? 차량 예약은 유지됩니다.",
    "공유 중지",
    "항공편 정보를 삭제했습니다. 차량 예약은 유지됩니다.",
  ],
  th: [
    "ลบข้อมูลเที่ยวบินออกจากรายการรับผู้โดยสารหรือไม่ การจองรถยังคงเดิม",
    "หยุดแชร์",
    "ลบข้อมูลเที่ยวบินแล้ว การจองรถยังคงเดิม",
  ],
  "zh-CN": [
    "从接送名单中移除航班信息？车辆预订将保留。",
    "停止分享",
    "航班信息已移除，车辆预订已保留。",
  ],
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
// Display consistency only. The server checks the linked draft, current ride and latest request.
async function arrivalButton(id: string, text: string) {
  const prefix = "eta:" + id;
  const input = new TextEncoder().encode(prefix + "\n" + text);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return prefix + ":" + btoa(String.fromCharCode(...digest.slice(0, 10))).replace(/=+$/, "");
}
function validDate(s: string) {
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(Z|[+-]\d\d:\d\d)$/.test(s) ||
    !Number.isFinite(Date.parse(s))
  ) return false;
  const local = s.slice(0, 16);
  return new Date(local + "Z").toISOString().slice(0, 16) === local;
}
export function bindArrival(
  bot: Bot,
  club: string,
  enabled: () => boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
  serviceZone?: ServiceZone,
) {
  async function rpc(op: string, chat: number, args: object) {
    if (!enabled()) return null;
    try {
      const r = await request("/rest/v1/rpc/assistant_arrival_" + op, {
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
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  }
  bot.on("message:text", async (ctx, next) => {
    const m = ctx.message;
    const [cmd, id, raw, eta, ...rest] = m.text.trim().split(/\s+/);
    if (cmd.toLowerCase() !== "/arrival") return next();
    if (
      !enabled() || m.chat.type !== "private" || m.from.id !== m.chat.id ||
      m.from.is_bot !== false || m.forward_origin
    ) return;
    const c = copy[language(m.from.language_code || "vi")],
      flight = raw?.toUpperCase();
    if (uuid.test(id) && flight === "CLEAR" && !eta && !rest.length) {
      const w = withdrawal[language(m.from.language_code || "vi")];
      await ctx.reply(w[0] + "\n" + id, {
        protect_content: true,
        reply_markup: {
          inline_keyboard: [[{
            text: w[1],
            callback_data: "uneta:" + m.message_id + ":" + id,
          }]],
        },
      });
      return;
    }
    const valid = uuid.test(id) &&
      /^(?=[A-Z0-9]{0,1}[A-Z])[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(flight) &&
      validDate(eta) && !rest.length;
    const zone = valid ? await serviceZone?.(m.chat.id) : undefined;
    const v = valid
      ? await rpc("preview", m.chat.id, {
        p_ride: id,
        p_request: m.message_id,
        p_sent: m.date,
        p_flight: flight,
        p_eta: eta,
      })
      : null;
    if (!enabled()) return;
    if (
      !v || !uuid.test(v.id) || v.ride !== id || v.flight !== flight ||
      Date.parse(v.eta) !== Date.parse(eta) ||
      !Number.isFinite(Date.parse(v.pickup)) || typeof v.route !== "string" ||
      /[\r\n]/.test(v.route)
    ) {
      await ctx.reply(
        valid ? c[2] : c[2] + "\n/arrival " + (uuid.test(id) ? id : "<ID>") +
          " VN123 YYYY-MM-DDTHH:mm+07:00" +
          (uuid.test(id) ? "\n/arrival " + id + " clear" : ""),
        { protect_content: true },
      );
      return;
    }
    const late = Date.parse(eta) >= Date.parse(v.pickup);
    const text = [
      "✈ " + flight + " · " + eta,
      "🚐 " + v.route + " · " + clubTime(Date.parse(v.pickup), zone, "iso"),
      id,
      ...(late ? [c[3]] : []),
    ].join("\n");
    const data = await arrivalButton(v.id, text);
    if (!enabled()) return;
    await ctx.reply(text, {
      protect_content: true,
      reply_markup: { inline_keyboard: [[{ text: c[0], callback_data: data }]] },
    });
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const q = ctx.callbackQuery, m = q.message;
    const remove = q.data.startsWith("uneta:");
    if (!remove && !q.data.startsWith("eta:")) return next();
    const [requestId, id, ...extra] = remove
      ? q.data.slice(6).split(":")
      : ["", q.data.slice(4).split(":")[0]];
    if (
      extra.length ||
      remove &&
        (!/^[1-9]\d{0,15}$/.test(requestId) ||
          !Number.isSafeInteger(Number(requestId)))
    ) return;
    if (
      !enabled() || !uuid.test(id) || !m || m.forward_origin || m.chat.type !== "private" ||
      m.chat.id !== q.from.id || q.from.is_bot !== false ||
      m.from?.id !== bot.botInfo.id ||
      !m.reply_markup?.inline_keyboard.flat().some((b) =>
        "callback_data" in b && b.callback_data === q.data
      )
    ) return;
    const c = copy[language(q.from.language_code || "vi")];
    if (remove) {
      if (!Object.values(withdrawal).some((w) => m.text === w[0] + "\n" + id)) {
        return;
      }
      const ok = await rpc("withdraw", m.chat.id, {
        p_ride: id,
        p_request: Number(requestId),
        p_sent: m.date,
      }) === true;
      const w = withdrawal[language(q.from.language_code || "vi")];
      if (!enabled()) return;
      await ctx.answerCallbackQuery({ text: ok ? w[2] : c[2], show_alert: !ok })
        .catch(() => undefined);
      if (ok && enabled()) {
        await ctx.editMessageText(w[2] + "\n" + id, {
          reply_markup: { inline_keyboard: [] },
        }).catch(() => undefined);
      }
      return;
    }
    if (!m.text || q.data !== await arrivalButton(id, m.text)) {
      if (enabled()) await ctx.answerCallbackQuery({ text: c[2], show_alert: true }).catch(() => undefined);
      return;
    }
    if (!enabled()) return;
    const ok = await rpc("confirm", m.chat.id, { p_id: id }) === true;
    if (!enabled()) return;
    await ctx.answerCallbackQuery({ text: ok ? c[1] : c[2], show_alert: !ok })
      .catch(() => undefined);
    if (ok && enabled()) {
      const ride = m.text?.split("\n")[2];
      await ctx.editMessageText(
        m.text + "\n" + c[1] +
          (ride && uuid.test(ride) ? "\n/arrival " + ride + " clear" : ""),
        {
          reply_markup: { inline_keyboard: [] },
        },
      ).catch(() => undefined);
    }
  });
}
