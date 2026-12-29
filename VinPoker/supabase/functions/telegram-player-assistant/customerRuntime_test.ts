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
      let confirmations = 0;
      let off = "",
        stop = true,
        requests = 0,
        acknowledgments = 0,
        delivered = false;
      let assigned = false;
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
        if (String(url).endsWith("/rpc/assistant_direct_begin")) {
          const body = JSON.parse(String((init as { body?: string })?.body));
          if (body.p_club !== "a" || body.p_chat !== 81 || body.p_bot !== 12) throw Error("wrong scope");
          return Promise.resolve(Response.json(assigned ? null : quote));
        }
        if (String(url).endsWith("/rpc/assistant_direct_end")) return Promise.resolve(Response.json(true));
        requests++;
        if (String(url).endsWith("/rpc/assistant_fnb_status") &&
            JSON.parse(String((init as { body?: string })?.body)).p_quote === quote) {
          return Promise.resolve(Response.json({ order, total: 40000, status: "pending", destination: "review" }));
        }
        confirmations++;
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
        assigned = true;
        if (!(await click(11)).ok || requests || delivered) throw Error("confirmation during takeover");
        assigned = false;
        for (const [i, changed] of [
          shown.replace("Ghế 4", "Ghế 5"), shown.replace("40,000", "30,000"),
          shown.replace("2 ×", "1 ×"), "",
        ].entries()) {
          if (!(await click(4 + i, changed)).ok || requests || delivered) {
            throw Error("changed offer reached confirmation");
          }
        }
        if (
          !(await click(3)).ok || Number(requests) !== 2 || confirmations !== 1 || !delivered
        ) throw Error("recovery");
      } finally {
        globalThis.fetch = original;
      }
    },
  );
}

Deno.test("assigned chat still records withdrawal privately, resumes after return and fails closed on outage", async () => {
  const bot = new Bot("offline", { botInfo: {
    id: 111, is_bot: true, first_name: "Test", username: "fixture_bot",
    can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
    can_connect_to_business: false, has_main_web_app: false,
  } });
  const sent: string[] = [];
  bot.api.config.use((_prev, method) => {
    sent.push(method);
    return Promise.resolve({ok:true,result:true}) as never;
  });
  const app = createCustomerRuntime({
    bot,clubId:"a",secret:"fixture",token:"fixture",origin:"http://127.0.0.1:56484",
    enabled:()=>true,remindersEnabled:()=>true,
  });
  const token = crypto.randomUUID(), original = globalThis.fetch;
  let assigned = true, outage = false;
  const calls: string[] = [];
  globalThis.fetch = (url, init) => {
    const op = String(url).split("assistant_").pop()!;
    calls.push(op);
    const body = JSON.parse(String((init as RequestInit).body));
    if (op === "reminder_set") return Promise.resolve(Response.json(body.p_enabled ? "on" : "off"));
    if (body.p_reference || body.p_text) throw Error("command leaked");
    if (op === "direct_begin") return Promise.resolve(outage ? new Response(null,{status:503}) :
      Response.json(assigned ? null : token));
    if (op === "direct_end" && body.p_token === token) return Promise.resolve(Response.json(true));
    throw Error("unexpected RPC");
  };
  const send = (id:number, cmd:string) => app.webhook(new Request("http://localhost", {
    method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"fixture"},
    body:JSON.stringify({update_id:id,message:{message_id:id,date:1710000000,
      from:{id:81,is_bot:false},chat:{id:81,type:"private"},text:cmd+" VINREG12345678"}}),
  }));
  try {
    if (!(await send(1,"/unremind")).ok || !(await send(2,"/remind30")).ok ||
      sent.length || calls.join()!=="reminder_set,direct_begin,direct_begin") throw Error("assigned consent");
    assigned = false;
    if (!(await send(3,"/remind30")).ok || sent.join()!=="sendMessage" ||
      calls.slice(-3).join()!=="direct_begin,reminder_set,direct_end") throw Error("resume");
    outage = true;
    if ((await send(4,"/remind30")).status!==503 || sent.join()!=="sendMessage" ||
      calls.at(-1)!=="direct_begin") throw Error("guard outage");
  } finally { globalThis.fetch = original; }
});

Deno.test("stop after saving feedback suppresses acknowledgement", async () => {
  const bot = new Bot("test", {
    botInfo: {
      id: 117,
      is_bot: true,
      first_name: "Bot",
      username: "test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  let calls = 0, acks = 0;
  bot.api.config.use((_prev, method) => {
    if (method === "answerCallbackQuery") acks++;
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  let enabled = true;
  const app = createCustomerRuntime({
    bot,
    clubId: "a",
    secret: "test",
    token: "fixture",
    origin: "http://127.0.0.1:56484",
    enabled: () => enabled,
  });
  const original = globalThis.fetch;
  globalThis.fetch = (url) => {
      if (String(url).endsWith("/rpc/assistant_direct_begin")) return Promise.resolve(Response.json(crypto.randomUUID()));
      if (String(url).endsWith("/rpc/assistant_direct_end")) return Promise.resolve(Response.json(true));
      if (!String(url).endsWith("/rpc/assistant_feedback")) throw Error("RPC");
    calls++;
    enabled = calls === 1;
    return Promise.resolve(Response.json(true));
  };
  try {
    for (const [i, id] of [77, 77].entries()) {
      const r = await app.webhook(
        new Request("http://localhost", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "test" },
          body: JSON.stringify({
            update_id: i,
            callback_query: {
              id: "q",
              data: "vp_feedback:yes",
              from: { id, is_bot: false },
              message: {
                message_id: 99,
                date: 123,
                from: { id: 117 },
                chat: { type: "private", id: 77 },
              },
            },
          }),
        }),
      );
      if (!r.ok) throw Error("callback");
    }
  } finally {
    globalThis.fetch = original;
  }
  if (calls !== 2 || acks !== 1) throw Error("invalid vote count");
});
