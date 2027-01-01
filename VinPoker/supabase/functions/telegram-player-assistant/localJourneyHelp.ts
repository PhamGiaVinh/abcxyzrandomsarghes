import { createCustomerRuntime } from "./customerRuntime.ts";
import { Bot } from "grammy";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated only");
const bot = new Bot("fixture", {
  botInfo: {
    id: 112,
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
let text = "", seq = 500;
let active = true, stopAfterAck = false, lateEdits = 0;
bot.api.config.use((_prev, method, payload) => {
  if (!active && method === "editMessageText") lateEdits++;
  if (stopAfterAck && method === "answerCallbackQuery") active = false;
  const p = JSON.parse(JSON.stringify(payload));
  if (p.reply_markup) rows = p.reply_markup.inline_keyboard;
  if (
    method === "sendMessage" && (p.chat_id !== 81 || p.protect_content !== true)
  ) {
    throw Error("wrong chat or unprotected content");
  }
  if (p.text) text = p.text;
  return Promise.resolve({
    ok: true,
    result: method === "sendMessage"
      ? { message_id: seq++, chat: { type: "private", id: 81 } }
      : true,
  }) as never;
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
const [id, ticket, ride, room] = Deno.args;
const p_club = "92000000-0000-4000-8000-000000000001";
if (!ticket) {
  const message = { from, chat, date, message_id: 101, text: "/journey " + id };
  await send(2101, { message });
  if (!text.includes("/triphelp " + id)) throw Error("missing help");
  if (!text.includes("/tripkeep " + id)) throw Error("missing keep option");
  await send(2110, {
    message: { ...message, message_id: 103, text: "/tripkeep " + id },
  });
  const keep = {
    callback_query: {
      from,
      id: "keep",
      data: rows[0][0].callback_data,
      message: {
        chat,
        date,
        message_id: 501,
        text,
        from: { id: 112, is_bot: true },
        reply_markup: { inline_keyboard: rows },
      },
    },
  };
  await Promise.all([send(2111, keep), send(2112, keep)]);
  if (!text.includes("ghi nh\u1eadn")) throw Error("keep not acknowledged");
  await send(2113, {
    message: { ...message, message_id: 102, text: "/triphelp " + id },
  });
  const action = {
    callback_query: {
      from,
      id: "fixture",
      data: rows[0][0].callback_data,
      message: {
        chat,
        date,
        message_id: 502,
        text,
        from: { id: 112, is_bot: true },
        reply_markup: { inline_keyboard: rows },
      },
    },
  };
  stopAfterAck = true;
  await send(2114, action);
  if (active || lateEdits || !text.includes("Đã chuyển")) throw Error("shutdown after handoff");
  stopAfterAck = false;
  active = true;
  text = "";
  await Promise.all([send(2115, action), send(2116, action)]);
  if (!text.includes("Đã chuyển") || !text.includes(id)) throw Error("handoff replay");
  if (
    await app.dispatchOne() !== "accepted" ||
    await app.dispatchOne() !== "empty"
  ) throw Error("ack");
} else {
  async function rpc(name: string, args: object = {}) {
    const r = await fetch("http://127.0.0.1:56484/rpc/assistant_" + name, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + Deno.env.get("FIXTURE_PLAYER"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_club, ...args }),
    });
    if (!r.ok) throw Error(name + " " + r.status);
    return r.status === 204 ? null : await r.json();
  }
  if (!(await rpc("inbox")).some((x: { id: string }) => x.id === ticket)) {
    throw Error("missing ticket");
  }
  const p_case = ticket;
  await rpc("case_action", { p_case, p_action: "take" });
  const m = await rpc("case_messages", { p_case });
  if (
    !room || !ride || m.length !== 1 || !m[0].text.includes(id) ||
    !m[0].text.includes(ride) || m[0].text.includes(room)
  ) throw Error("order scope");
  const reply = "Checking airport pickup";
  await rpc("staff_send", {
    p_case,
    p_request: crypto.randomUUID(),
    p_text: reply,
  });
  if (
    await app.dispatchStaffOne() !== "accepted" || !text.includes(reply) ||
    await app.dispatchStaffOne() !== "empty"
  ) throw Error("staff reply");
}
