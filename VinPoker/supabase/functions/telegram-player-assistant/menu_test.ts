import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("menu requires private player, enabled channel and verified seat", async () => {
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
  let enabled = false, calls = 0;
  const replies: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    const p = JSON.parse(JSON.stringify(payload));
    if (method !== "sendMessage" || !p.protect_content) {
      throw Error("unexpected");
    }
    replies.push(p.text);
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  const handle = createServerWebhook({
    bot,
    clubId: "a",
    secret: "fixture",
    menuEnabled: () => enabled,
  }, (path, init) => {
    const p = JSON.parse(String(init.body));
    if (
      path !== "/rest/v1/rpc/assistant_fnb_menu" ||
      p.p_reference !== "VINREG12345678" || p.p_chat !== 81 || p.p_bot !== 12 ||
      p.p_club !== "a" || p.p_sent !== date
    ) throw Error("scope");
    calls++;
    return Promise.resolve(
      Response.json(
        calls === 1
          ? {
            tableNumber: 7,
            seatNumber: 4,
            items: [{ name: "Tea", price: 20000 }],
            internal: "fixture",
          }
          : null,
      ),
    );
  });
  async function send(update_id: number, type = "private") {
    await handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({
          update_id,
          message: {
            from,
            chat: { ...chat, type },
            date,
            message_id: update_id,
            text: "/menu VINREG12345678",
          },
        }),
      }),
    );
  }
  await send(1);
  enabled = true;
  await send(2, "group");
  await send(3);
  await send(4);
  if (
    calls !== 2 || replies.length !== 2 ||
    replies[0] !== "Bàn 7 · Ghế 4\nTea · 20,000 VND" ||
    replies[1].includes("Tea")
  ) throw Error("menu");
});
