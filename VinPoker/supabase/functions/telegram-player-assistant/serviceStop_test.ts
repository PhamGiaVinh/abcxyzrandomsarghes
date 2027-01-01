import { Bot } from "grammy";
import { createServerWebhook } from "./serverWebhook.ts";

for (const mode of ["arrival", "withdraw", "cancel"]) {
  for (const stop of ["preview", "verify", "write", "ack", "none"]) {
    if (stop === "preview" && mode === "withdraw") continue;
    if (stop === "verify" && mode !== "cancel") continue;
    Deno.test(mode + " journey switch during " + stop, async () => {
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
      let active = true, stage = "preview", writes = 0;
      const methods: string[] = [];
      let prompt: {
        text: string;
        reply_markup: { inline_keyboard: { callback_data: string }[][] };
      } | undefined;
      bot.api.config.use((_prev, method, payload) => {
        methods.push(method);
        if (method === "sendMessage") {
          prompt = JSON.parse(JSON.stringify(payload));
        }
        if (method === "answerCallbackQuery" && stop === "ack") active = false;
        return Promise.resolve({ ok: true, result: true }) as never;
      });
      const id = crypto.randomUUID(), journey = crypto.randomUUID();
      const handle = createServerWebhook({
        bot,
        clubId: "A",
        secret: "fixture",
        serviceZone: async () => "Asia/Ho_Chi_Minh",
        journeyEnabled: () => active,
      }, (path, init) => {
        const p = JSON.parse(String(init.body));
        const write = p.p_submit || path.endsWith("_confirm") ||
          path.endsWith("_withdraw");
        if (write) writes++;
        if (stop === (write ? "write" : stage)) active = false;
        if (mode === "cancel") {
          return Promise.resolve(Response.json({
            id,
            journey,
            kind: "room",
            label: "Twin",
            price: 1000,
            units: 2,
            start: 1900000000,
            state: write ? "REQUESTED" : "PREVIEW",
          }));
        }
        return Promise.resolve(Response.json(
          write ? true : {
            id: journey,
            ride: id,
            flight: p.p_flight,
            eta: p.p_eta,
            route: "Airport",
            pickup: "2030-01-03T00:00Z",
          },
        ));
      });
      const from = { id: 81, is_bot: false, language_code: "vi" };
      const message = {
        from,
        chat: { id: 81, type: "private" },
        date: Math.floor(Date.now() / 1000),
        message_id: 10,
        text: mode === "cancel" ? "/cancelservice " + id : "/arrival " + id +
          (mode === "withdraw" ? " clear" : " VN123 2030-01-02T12:30Z"),
      };
      async function send(update_id: number, data: object) {
        const response = await handle(
          new Request("http://localhost", {
            method: "POST",
            headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
            body: JSON.stringify({ update_id, ...data }),
          }),
        );
        if (!response.ok) throw Error("webhook failed");
      }
      await send(1, { message });
      if (stop === "preview") {
        if (active || methods.length || writes) throw Error("late preview");
        return;
      }
      if (mode !== "withdraw" && !JSON.stringify(prompt).includes("GMT+07:00")) throw Error("wrong service time");
      if (!prompt || methods.join() !== "sendMessage") {
        throw Error("missing consent");
      }
      if (stop === "none") {
        const data = prompt.reply_markup.inline_keyboard[0][0].callback_data;
        if (data.length>64) throw Error("oversized callback");
        const shown = {...message,...prompt,message_id:11,from:bot.botInfo};
        await send(31,{callback_query:{from,id:"forward",data,message:{...shown,forward_origin:{}}}});
        if (writes) throw Error("forwarded consent");
        if (mode === "arrival") {
          for (const [i,text] of [
            prompt.text.replace("VN123","VN456"),prompt.text.replace("12:30","13:00"),
            prompt.text.replace("Airport","Hotel"),prompt.text.replace(id,crypto.randomUUID()),"",
          ].entries()) {
            await send(40+i,{callback_query:{from,id:"changed"+i,data,message:{...shown,text}}});
            if (writes || methods.includes("editMessageText")) throw Error("changed arrival confirmed");
          }
        }
      }
      stage = "verify";
      methods.length = 0;
      await send(2, {
        callback_query: {
          from,
          id: "q",
          data: prompt.reply_markup.inline_keyboard[0][0].callback_data,
          message: { ...message, ...prompt, message_id: 11, from: bot.botInfo },
        },
      });
      const expected = stop === "none"
        ? "answerCallbackQuery,editMessageText"
        : stop === "ack"
        ? "answerCallbackQuery"
        : "";
      if (
        methods.join() !== expected || active !== (stop === "none") ||
        writes !== (stop === "verify" ? 0 : 1)
      ) {
        throw Error(
          "unexpected sends or writes " + methods.join() + " " + writes,
        );
      }
    });
  }
}
