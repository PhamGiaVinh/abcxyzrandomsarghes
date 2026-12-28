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
let rows: { callback_data: string }[][] = [];
let text = "";
bot.api.config.use((_prev, method, payload) => {
  const p = JSON.parse(JSON.stringify(payload));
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
  journeyEnabled: () => true,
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
await send(1, { message });
if (rows.length !== 4) throw Error("missing inventory");
function click(i: number) {
  return {
    callback_query: {
      from,
      id: "fixture",
      data: rows[i][0].callback_data,
      message: {
        ...message,
        message_id: 10,
        from: { id: 12, is_bot: true },
        reply_markup: { inline_keyboard: rows },
      },
    },
  };
}
for (let i = 0; i < 4; i++) await send(i + 2, click(i));
const action = click(0);
const id = action.callback_query.data.slice(6);
if (
  !action.callback_query.data.startsWith("jb_ok:") ||
  !text.includes("1,081 VND") || !text.includes(id)
) throw Error("invalid quote");
await Promise.all([send(6, action), send(7, action)]);
const confirmed = text;
if (
  !confirmed.includes("Twin") || !confirmed.includes("Airport") ||
  !confirmed.includes("1,081 VND")
) throw Error("invalid receipt");
text = "";
await send(8, {
  message: { ...message, message_id: 11, text: "/journey " + id },
});
if (text !== confirmed.split("\n/journey ")[0]) throw Error("status mismatch");
console.log(id);
