import { Bot } from "grammy";
import { createCustomerRuntime } from "./customerRuntime.ts";

for (const scope of ["bot", "menu", "food"]) {
  Deno.test(
    "stop " + scope + " while acknowledging a food confirmation",
    async () => {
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
      let off = "",
        stop = true,
        requests = 0,
        acknowledgments = 0,
        delivered = false;
      const quote = crypto.randomUUID(), order = crypto.randomUUID();
      bot.api.config.use((_prev, method, payload) => {
        if (method === "answerCallbackQuery") {
          acknowledgments++;
          if (stop) off = scope;
        }
        if (JSON.stringify(payload).includes(order)) delivered = true;
        return Promise.resolve({ ok: true, result: true }) as never;
      });
      const app = createCustomerRuntime({
        bot,
        clubId: "a",
        secret: "fixture",
        token: "fixture",
        origin: "http://127.0.0.1:56484",
        enabled: () => off !== "bot",
        menuEnabled: () => off !== "menu",
        foodOrdersEnabled: () => off !== "food",
      });
      const original = globalThis.fetch;
      globalThis.fetch = (url, init) => {
        requests++;
        if (
          !String(url).endsWith("/rpc/assistant_fnb_confirm") ||
          JSON.parse(String((init as { body?: string })?.body)).p_quote !==
            quote
        ) throw Error("unexpected RPC");
        return Promise.resolve(
          Response.json({ order, quote, method: "cash", total: 40000 }),
        );
      };
      const data = "food_ok:" + quote;
      const click = (update_id: number) =>
        app.webhook(
          new Request("http://localhost", {
            method: "POST",
            headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
            body: JSON.stringify({
              update_id,
              callback_query: {
                id: String(update_id),
                from: { id: 81, is_bot: false, language_code: "vi" },
                data,
                message: {
                  message_id: 10,
                  from: { id: 12, is_bot: true },
                  chat: { id: 81, type: "private" },
                  date: Math.floor(Date.now() / 1000),
                  reply_markup: {
                    inline_keyboard: [[{ callback_data: data }]],
                  },
                },
              },
            }),
          }),
        );
      try {
        const first = await click(1);
        if (
          acknowledgments !== 1 || requests || delivered || first.status !== 204
        ) {
          throw Error(
            "confirmation crossed disabled " + scope + ", RPCs " + requests,
          );
        }
        if (
          (await click(2)).status !== (scope === "bot" ? 503 : 204) || requests
        ) {
          throw Error("accepted while stopped");
        }
        stop = false;
        off = "";
        if (
          !(await click(3)).ok || Number(requests) !== 1 || !delivered
        ) throw Error("recovery");
      } finally {
        globalThis.fetch = original;
      }
    },
  );
}
