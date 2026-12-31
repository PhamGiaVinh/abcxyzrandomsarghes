import { createCustomerRuntime } from "./customerRuntime.ts";
import { Bot } from "grammy";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated only");
const bot = new Bot("fixture", {
  botInfo: {
    id: 12,
    is_bot: true,
    first_name: "Fixture",
    username: "fixture_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  },
});
let rows: { callback_data: string; copy_text?: { text: string } }[][] = [];
let text = "", active = true, stopAfterAck = false, lateEdits = 0;
bot.api.config.use((_prev, method, payload) => {
  const p = JSON.parse(JSON.stringify(payload));
  if (!active && method === "editMessageText") lateEdits++;
  if (Deno.args[0] === "--lost-edit" && method === "editMessageText") {
    return Promise.resolve({ok:false, error_code:400, description:"Bad Request: message to edit not found"}) as never;
  }
  if (stopAfterAck && method === "answerCallbackQuery") active = false;
  if (p.reply_markup) rows = p.reply_markup.inline_keyboard;
  if (method === "sendMessage" && !p.protect_content) {
    throw Error("unprotected reply");
  }
  if (p.text) text = p.text;
  return Promise.resolve({ ok: true, result: true }) as never;
});
const app = createCustomerRuntime({
  bot,
  token,
  origin: "http://127.0.0.1:56484",
  clubId: "92000000-0000-4000-8000-000000000001",
  secret: "fixture",
  enabled: () => true,
  journeyEnabled: () => active,
});
const from = { id: 81, is_bot: false }, chat = { type: "private", id: 81 };
async function send(update_id: number, data: object) {
  const res = await app.webhook(
    new Request("http://localhost", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({ update_id, ...data }),
    }),
  );
  if (!res.ok) throw Error("update failed " + update_id);
}
const date = Math.floor(Date.now() / 1000);
const message = { from, chat, date, message_id: 9, text: "/book" };
if (Deno.args[0] === "--recent") {
  await send(40, {message:{...message,message_id:40,text:"/journeys"}});
  const command = rows.flat().find(b => b.copy_text?.text === "/journey " + Deno.args[1]);
  if (!command?.copy_text) throw Error("missing journey command");
  await send(41, {message:{...message,message_id:41,text:command.copy_text.text}});
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] === "--lost-edit") {
  const callback = JSON.parse(Deno.args[1]);
  const id = callback.callback_query.data.slice(6);
  await send(38, callback);
  if (text !== "/journey " + id) throw Error("missing private recovery command");
  await send(39, {message:{ ...message, message_id:39, text }});
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] === "--partial-replay") {
  const callback = JSON.parse(Deno.args[1]);
  await send(Number(Deno.args[2]), callback);
  if (!text.includes("Twin · Đã đặt") || !text.includes("Airport · Hết chỗ. Dùng /book") ||
      !text.includes("1,001 VND") || text.includes("/arrival ")) throw Error("partial receipt");
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] !== "--withdraw") await send(1, { message });

function click(i: number) {
  return {
    callback_query: {
      from,
      id: "fixture",
      data: rows[i][0].callback_data,
      message: {
        ...message, text,
        message_id: 10,
        from: { id: 12, is_bot: true },
        reply_markup: { inline_keyboard: rows },
      },
    },
  };
}
if (Deno.args[0] === "--withdraw") {
  const ride = Deno.args[1];
  await send(21, {
    message: {
      ...message,
      message_id: 19,
      text: "/arrival " + ride + " clear",
    },
  });
  const remove = click(0);
  remove.callback_query.message.message_id = 20;
  remove.callback_query.message.text = text;
  if (!remove.callback_query.data.startsWith("uneta:")) {
    throw Error("missing withdrawal consent");
  }
  const altered = {
    ...remove.callback_query,
    message: { ...remove.callback_query.message, text: "different ride" },
  };
  await send(22, { callback_query: altered });
  if (!text.includes("Gỡ thông tin chuyến bay")) throw Error("changed consent");
  stopAfterAck = true;
  await send(23, remove);
  if (active || lateEdits || !text.includes("Đã gỡ thông tin chuyến bay")) {
    throw Error("withdrawal shutdown");
  }
  active = true;
  stopAfterAck = false;
  text = "";
  await Promise.all([send(24, remove), send(25, remove)]);
  if (!text.includes("Đã gỡ thông tin chuyến bay")) {
    throw Error("withdrawal failed");
  }
  Deno.exit(0);
}
if (rows.length !== 4) throw Error("missing inventory");
if (Deno.args[0] === "--partial-quote") {
  for (let i = 0; i < 4; i++) {
    const choice = click(i);
    choice.callback_query.message.message_id = 31;
    await send(31 + i, choice);
  }
  const buttons = [click(0), click(1)];
  for (const button of buttons) button.callback_query.message.message_id = 31;
  if (!text.includes("1,081 VND")) throw Error("partial quote");
  console.log(JSON.stringify(buttons));
  Deno.exit(0);
}
for (let i = 0; i < 4; i++) await send(i + 2, click(i));
const stale = click(0), cancel = click(1);
const cancelledId = cancel.callback_query.data.slice(6);
if (
  cancel.callback_query.data !== "jb_no:" + stale.callback_query.data.slice(6)
) throw Error("cancel target");
const wrongCancel = structuredClone(cancel);
wrongCancel.callback_query.message.text += " changed";
await send(99, wrongCancel);
if (text !== "/journey " + cancelledId) throw Error("changed cancellation accepted");
await send(6, cancel);
if (!text.includes("Đã hủy báo giá")) throw Error("cancel receipt");
const cancelledText = text;
await send(7, stale);
if (text !== cancelledText) throw Error("stale confirm");
await send(8, {
  message: { ...message, message_id: 12, text: "/journey " + cancelledId },
});
if (!text.includes("Đã hủy báo giá")) throw Error("cancel lookup");
await send(9, { message: { ...message, message_id: 13 } });
for (let i = 0; i < 4; i++) {
  const next = click(i);
  next.callback_query.message.message_id = 14;
  await send(10 + i, next);
}
const action = click(0);
action.callback_query.message.message_id = 14;
const id = action.callback_query.data.slice(6);
if (
  !action.callback_query.data.startsWith("jb_ok:") ||
  !text.includes("1,081 VND") || !text.includes(id)
) throw Error("invalid quote");
const changed = structuredClone(action);
changed.callback_query.message.text = text.replace("1,081 VND", "1,080 VND");
await send(100, changed);
if (text !== "/journey " + id) throw Error("changed quote accepted");
// Recover in a new message without the original keyboard, then race both copies.
const original = action.callback_query.message.text;
await send(98, { message: { ...message, message_id: 101, text: "/journey" } });
if (!text || text.includes(id) || text.includes("VND")) throw Error("missing journey ID");

rows = [];
await send(101, { message: { ...message, message_id: 102, text: "/journey " + id } });
if (text !== original || rows[0]?.[0]?.callback_data !== "jb_ok:" + id ||
    rows[1]?.[0]?.callback_data !== "jb_no:" + id) throw Error("lost pending quote");
const resumed = click(0);
resumed.callback_query.message.message_id = 103;
await Promise.all([send(104, resumed), send(15, action)]);
const confirmed = text;
if (
  !confirmed.includes("Twin") || !confirmed.includes("Airport") ||
  !confirmed.includes("1,081 VND")
) throw Error("invalid receipt");
text = "";
await send(16, {
  message: { ...message, message_id: 15, text: "/journey " + id },
});
if (text !== confirmed.split("\n/journey ")[0]) throw Error("status mismatch");
const ride = /\/arrival ([a-f0-9-]{36})/.exec(text)?.[1];
if (!ride) throw Error("ride missing");
const arrival = "/arrival " + ride + " VN123 ";
for (const invalid of ["2030-02-30T12:30Z", "2030-01-02T10:00"]) {
  await send(17, {
    message: { ...message, message_id: 16, text: arrival + invalid },
  });
  if (!text.includes("YYYY-MM-DD")) throw Error("bad date");
}
const eta = new Date(Date.now() + 26 * 3600000).toISOString().slice(0, 16) +
  "Z";
await send(18, {
  message: { ...message, message_id: 17, text: arrival + eta },
});
if (
  !text.includes("VN123") || !text.includes("Airport") ||
  !text.includes("liên hệ CLB")
) throw Error("arrival preview");
const consent = click(0);
consent.callback_query.message.text = text;
consent.callback_query.message.message_id = 18;
if (!consent.callback_query.data.startsWith("eta:")) throw Error("consent");
await Promise.all([send(19, consent), send(20, consent)]);
if (!text.includes("Đã lưu giờ đến")) throw Error("arrival receipt");
console.log(id);
