import { Bot } from "grammy";
import { createCustomerRuntime } from "./customerRuntime.ts";

// Only invoked by tests/assistant/run-local.mjs --http. No Telegram network.
const origin = "http://127.0.0.1:56484";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated fixture required");

const sent: string[] = [];
for (const [i, expected] of ["12:00 UTC", "16:00 UTC"].entries()) {
  const clubId = "92000000-0000-4000-8000-00000000000" + (i + 1);
  const bot = new Bot("offline", {
    botInfo: {
      id: 220 + i,
      is_bot: true,
      first_name: "Test",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  bot.api.config.use((_prev, method, payload) => {
    if (
      method !== "sendMessage" || !("text" in payload) ||
      typeof payload.text !== "string"
    ) throw Error("unexpected API");
    sent.push(payload.text);
    return Promise.resolve({
      ok: true,
      result: { chat: { id: 77 }, message_id: 21 + i },
    }) as never;
  });
  let enabled = false;
  const worker = createCustomerRuntime({
    bot,
    clubId,
    secret: "offline",
    origin,
    token,
    enabled: () => enabled,
  });
  const endpoint = "http://127.0.0.1:56485/";
  const server = Deno.serve({
    hostname: "127.0.0.1",
    port: 56485,
    onListen: () => {},
  }, worker.webhook);
  try {
    const webhook = (req: Request) => fetch(req);
    const update = () => {
      return new Request(endpoint, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" },
        body: JSON.stringify({
          update_id: 1,
          message: {
            chat: { id: 77, type: "private" },
            from: { id: 77, is_bot: false, language_code: "vi" },
            text: "Start?",
          },
        }),
      });
    };
    if (
      (await webhook(update())).status !== 503 ||
      await worker.dispatchOne() !== "disabled"
    ) throw Error("disabled");
    enabled = true;
    const invalid = update();
    invalid.headers.delete("X-Telegram-Bot-Api-Secret-Token");
    if ((await webhook(invalid)).status !== 403) throw Error("secret");
    const responses = await Promise.all([webhook(update()), webhook(update())]);
    if (responses.some((r) => r.status !== 204)) throw Error("webhook failed");
    enabled = false;
    if (await worker.dispatchOne() !== "disabled" || sent.length !== i) {
      throw Error("pending delivery while disabled");
    }
    enabled = true;
    const results = await Promise.all([
      worker.dispatchOne(),
      worker.dispatchOne(),
    ]);
    if (
      results.sort().join() !== "accepted,empty" || sent.length !== i + 1 ||
      sent[i] !== expected
    ) throw Error("dispatch failed " + results.join());
    if (
      !(await webhook(update())).ok || await worker.dispatchOne() !== "empty"
    ) {
      throw Error("retry");
    }
  } finally {
    await server.shutdown();
  }
}
console.log(
  "PASS HTTP two club schedules, duplicate webhook, concurrent workers and replay",
);
