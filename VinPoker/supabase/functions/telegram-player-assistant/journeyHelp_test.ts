import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("private trip support needs the original explicit consent and server acknowledgement", async () => {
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
  const from = { id: 81, is_bot: false, language_code: "vi" },
    chat = { type: "private", id: 81 },
    date = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  let enabled = true, stop = "", offer = 1;
  const sent: string[] = [];
  let update = 0, calls = 0, text = "", accepted = false;
  let markup = { inline_keyboard: [] as { callback_data: string }[][] };
  bot.api.config.use((_prev, _method, payload) => {
    const p = JSON.parse(JSON.stringify(payload));
    sent.push(_method);
    if (stop === _method) enabled = false;
    if (p.text) text = p.text;
    if (p.reply_markup) markup = p.reply_markup;
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  const handle = createServerWebhook({
    bot,
    clubId: "a",
    secret: "fixture",
    journeyEnabled: () => enabled,
  }, (path, init) => {
    if (stop === "rpc") enabled = false;
    if (path.endsWith("assistant_keep_preview")) return Promise.resolve(Response.json("available"));
    if (path.endsWith("assistant_keep_journey")) return Promise.resolve(Response.json(true));
    const p = JSON.parse(String(init.body));
    if (
      path !== "/rest/v1/rpc/assistant_request_journey_help" ||
      p.p_chat !== 81 || p.p_bot !== 12 || p.p_club !== "a" ||
      p.p_offer !== offer || p.p_update !== update || p.p_journey !== id ||
      p.p_message !== 10 || p.p_sent !== date
    ) throw Error("scope");
    calls++;
    return Promise.resolve(Response.json(accepted));
  });
  const send = (data: object) =>
    handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({ update_id: ++update, ...data }),
      }),
    );
  const message = { date, chat, from, message_id: 1, text: "/triphelp " + id };
  await send({ message });
  if (!text.includes("giữ nguyên") || calls) throw Error("missing prompt");
  const cb = {
    id: "q",
    from,
    data: markup.inline_keyboard[0][0].callback_data,
    message: {
      ...message,
      text,
      from: { id: 12, is_bot: true },
      message_id: 10,
      reply_markup: markup,
    },
  };
  await send({
    callback_query: { ...cb, message: { ...cb.message, text: "changed" } },
  });
  await send({ callback_query: { ...cb, from: { ...from, id: 82 } } });
  if (calls) throw Error("foreign consent");
  await send({ callback_query: cb });
  if (!text.includes("Chưa xác minh")) throw Error("false success");
  accepted = true;
  await send({ callback_query: cb });
  if (Number(calls) !== 2 || !text.includes("Đã chuyển")) {
    throw Error("receipt");
  }
  for (const keep of [false, true]) {
    enabled = true;
    stop = "";
    await send({ message: {...message, text: (keep ? "/tripkeep " : "/triphelp ") + id} });
    offer = update;
    const action = {...cb, data: markup.inline_keyboard[0][0].callback_data,
      message: {...cb.message, text, reply_markup: markup}};
    for (stop of ["rpc", "answerCallbackQuery"]) {
      enabled = true;
      sent.length = 0;
      const response = await send({ callback_query: action });
      if (!response.ok || enabled || sent.join() !== (stop === "rpc" ? "" : stop)) {
        throw Error("sent after disable " + stop + " " + sent.join());
      }
    }
  }
  enabled = true;
  stop = "rpc";
  sent.length = 0;
  await send({ message: {...message, text: "/tripkeep " + id} });
  if (enabled || sent.length) throw Error("keep preview sent after disable");
});
