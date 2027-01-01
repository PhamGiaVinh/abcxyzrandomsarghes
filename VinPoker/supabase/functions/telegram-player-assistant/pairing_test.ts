import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("private pairing bypasses inbox", async () => {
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
  const token = crypto.randomUUID(), proof = crypto.randomUUID();
  const sent: string[] = [];
  let calls = 0, masked = 0;
  bot.api.config.use((_prev, method, payload) => {
    if (
      method !== "sendMessage" || !("text" in payload) ||
      !("chat_id" in payload) || payload.chat_id !== 2 ||
      !("protect_content" in payload) || !payload.protect_content
    ) throw Error("unsafe");
    sent.push(String(payload.text));
    return Promise.resolve({ ok: true, result: { message_id: 4 } }) as never;
  });
  const handle = createServerWebhook(
    { bot, clubId: "A", secret: "fixture", pairEnabled: () => true },
    (path, init) => {
      if (
        path.endsWith("assistant_route_inbound") &&
        JSON.parse(String(init.body)).p_text === "code [***]"
      ) {
        masked++;
        return Promise.resolve(Response.json(true));
      }
      calls++;
      const b = JSON.parse(String(init.body));
      if (
        path !== "/rest/v1/rpc/assistant_pair" || b.p_chat !== 2 ||
        b.p_bot !== 12 || b.p_token !== token || b.p_club !== "A"
      ) throw Error("scope");
      return Promise.resolve(Response.json(calls === 1 ? proof : null));
    },
  );
  const command = "/start vp_" + token;
  for (
    const [i, text] of [
      command,
      "code " + proof,
      command,
      "/start vp_bad",
      command,
    ].entries()
  ) {
    const res = await handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({
          update_id: i,
          message: {
            chat: { type: i === 4 ? "group" : "private", id: 2 },
            from: { id: 2, is_bot: false },
            text,
          },
        }),
      }),
    );
    if (!res.ok) throw Error("route");
  }
  if (
    masked !== 1 || calls !== 2 || sent.length !== 1 ||
    !sent[0].includes(proof) ||
    sent[0].includes(token)
  ) throw Error("proof delivery");
});
