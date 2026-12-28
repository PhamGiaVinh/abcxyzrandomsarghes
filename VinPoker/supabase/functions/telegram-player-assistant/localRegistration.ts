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
let markup: any, shown = "";
const refs: string[] = [];
bot.api.config.use((_prev, method, payload) => {
  if (method === "sendMessage" && "reply_markup" in payload) {
    markup = payload.reply_markup;
    if ("text" in payload) shown = String(payload.text);
  }
  if (method === "editMessageText" && "text" in payload) {
    refs.push(String(payload.text).match(/VINREG[A-F0-9]{8}/)?.[0] ?? "");
  }
  return Promise.resolve({ ok: true, result: true }) as never;
});
const app = createCustomerRuntime({
  bot,
  token,
  origin: "http://127.0.0.1:56484",
  clubId: "92000000-0000-4000-8000-000000000002",
  secret: "fixture",
  enabled: () => true,
  registrationEnabled: () => true,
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
await send(1, {
  message: {
    from,
    chat,
    date: Math.floor(Date.now() / 1000),
    message_id: 1,
    text: "/register",
  },
});
const pick = markup?.inline_keyboard[0][0].callback_data;
if (pick !== "vp_pick:" + Deno.args[0] || markup.inline_keyboard.length !== 1) {
  throw Error("incorrect tournament list");
}
await send(4, {
  callback_query: {
    id: "pick",
    data: pick,
    from,
    message: {
      chat,
      message_id: 2,
      date: Math.floor(Date.now() / 1000),
      from: { id: 12, is_bot: true },
      reply_markup: markup,
    },
  },
});
const data = markup?.inline_keyboard[0][0].callback_data;
if (!data?.startsWith("vp_confirm:")) throw Error("missing preview");
await Promise.all(
  [2, 3].map((i) =>
    send(i, {
      callback_query: {
        id: String(i),
        from,
        data,
        message: {
          chat,
          message_id: 3, text: shown,
          date: 123,
          from: { id: 12, is_bot: true },
          reply_markup: markup,
        },
      },
    })
  ),
);
if (refs.length !== 2 || !refs[0] || refs[0] !== refs[1]) {
  throw Error("different receipts");
}
console.log(refs[0]);
