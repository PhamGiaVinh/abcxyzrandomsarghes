import { foodButton } from "./menu.ts";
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

      const shown = "Bàn 7 · Ghế 4\n2 × Tea · 20,000 VND\nΣ 40,000 VND\n/food " + quote;
      const data = await foodButton(quote, 10, shown);
      if (data.length > 64) throw Error("button limit");
      const click = (update_id: number, text = shown) =>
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
                  message_id: 10, text,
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
        for (const [i, changed] of [
          shown.replace("Ghế 4", "Ghế 5"), shown.replace("40,000", "30,000"),
          shown.replace("2 ×", "1 ×"), "",
        ].entries()) {
          if (!(await click(4 + i, changed)).ok || requests || delivered) {
            throw Error("changed offer reached confirmation");
          }
        }
        if (
          !(await click(3)).ok || Number(requests) !== 1 || !delivered
        ) throw Error("recovery");
      } finally {
        globalThis.fetch = original;
      }
    },
  );
}
