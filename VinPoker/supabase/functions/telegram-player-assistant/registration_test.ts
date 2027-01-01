import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
import { clubTime as registrationTime } from "./clubTime.ts";

Deno.test("registration clock distinguishes repeated local times and falls back to explicit UTC", () => {
  const first = Date.parse("2026-11-01T05:30:00Z");
  const later = first + 3600000;
  if (registrationTime(first, "America/New_York") !== "2026-11-01 01:30:00 GMT-04:00" ||
    registrationTime(later, "America/New_York") !== "2026-11-01 01:30:00 GMT-05:00" ||
    registrationTime(first, "Asia/Kathmandu") !== "2026-11-01 11:15:00 GMT+05:45") throw Error("wrong offset");
  for (const zone of [undefined, null, "", "Invalid/Club", "UTC"]) {
    if (registrationTime(first, zone) !== "2026-11-01 05:30:00 UTC") throw Error("worker timezone used");
  }
});

for (const modeName of ["register", "reentry"] as const) {
  Deno.test(
    modeName +
      " registration gates quote and retries the same confirmation after lost receipt",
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
      const tour = crypto.randomUUID(),
        id = crypto.randomUUID(),
        secret = "fixture";
      const from = { id: 81, is_bot: false, language_code: "vi" },
        chat = { type: "private", id: 81 };
      const msg = {
        from,
        chat,
        message_id: 9,
        date: 123,
        text: "/" + modeName + " " + tour,
      };
      const button =
        (modeName === "register" ? "vp_confirm:" : "vp_reconfirm:") + id;
      const message = {
        ...msg,
        from: { id: 12, is_bot: true },
        message_id: 10,
        reply_markup: {
          inline_keyboard: [[{ callback_data: button, text: "ok" }]],
        },
      };
      const cb = { id: "query", data: button, from, message };
      let enabled = false,
        mode = "lost",
        now = Date.parse("2030-01-01T00:59:59Z");
      const seen: string[] = [], edits: string[] = [], calls: string[] = [];
      let editError = "", metrics = false;
      const receipts: Record<string,unknown>[] = [];
      bot.api.config.use((_prev, method, payload) => {
        if (method === "answerCallbackQuery" && mode === "revoke-on-ack") {
          mode = "revoked";
        }
        if (method === "answerCallbackQuery" && mode === "stop-on-ack") {
          enabled = false;
        }
        if (method === "answerCallbackQuery" && mode === "delay") now += 1000;
        if (method === "sendMessage") seen.push(JSON.stringify(payload));
        if (method === "editMessageText" && editError) {
          return Promise.resolve({ ok: false, error_code: 400, description: "Bad Request: " + editError }) as never;
        }
        if (method === "editMessageText") edits.push(JSON.stringify(payload));
        const result = method === "sendMessage" && mode !== "read-no-receipt"
          ? { chat, message_id: 912 } : true;
        return Promise.resolve({ ok: true, result }) as never;
      });
      const handle = createServerWebhook({
        bot,
        secret,
        clubId: "A",
        now: () => now,
        lookupMetricsEnabled: () => metrics,
        remindersEnabled: () => true,
        reminderEnrollmentEnabled: () => mode === "success",
        ticketEnabled: () => mode.startsWith("read-") || mode === "success" || mode === "cancelled",
        registrationEnabled: () => enabled && modeName === "register",
        reentryEnabled: () => enabled && modeName === "reentry",
      }, (path, init) => {
        const b = JSON.parse(String(init.body));
        if (b.p_club !== "A" || b.p_bot !== 12 || b.p_chat !== 81) {
          throw Error("scope");
        }
        if (path.endsWith("/assistant_lookup_accepted")) {
          receipts.push(b);
          throw Error("metrics offline");
        }
        calls.push(path);
        if (mode === "stop-on-quote") enabled = false;
        if (
          path.endsWith(modeName + "_quote") && b.p_tour === tour &&
          b.p_request === (mode === "delay" ? 2 ** 32 + 11 : 9) &&
          b.p_sent === 123
        ) {
          return Promise.resolve(
            Response.json({
              id,
              name: "Main",
              start: 1893456000,
              zone: "America/New_York",
              expires: "2030-01-01T01:00:00Z",
              total: mode === "waiver" ? "1000000" : "1100000",
              buyIn: "1000000",
              rake: mode === "waiver" ? "0" : "100000",
              fee: "0",
            }),
          );
        }
        if (path.endsWith("/assistant_quote_ticket")) {
          if (b.p_quote !== id || b.p_reentry !== (modeName === "reentry")) throw Error("wrong recovery");
          if (mode === "read-stop" || mode === "read-lost-stop") enabled = false;
          if (mode === "read-lost-network" || mode === "read-lost-network-stop") {
            if (mode === "read-lost-network-stop") enabled=false;
            throw Error("receipt offline");
          }
          if (mode === "read-lost-empty") return Promise.resolve(Response.json({state:"unrecorded"}));
          if (mode === "read-lost-wrong") return Promise.resolve(Response.json({
            reference:modeName === "register" ? "REENTRY-12345678" : "VINREG12345678",
            ticket:{registration:"pending",reentry:modeName !== "reentry"},
          }));
          if (mode === "read-empty") return Promise.resolve(Response.json({state:"unrecorded"}));
          if (mode === "read-unlinked") return Promise.resolve(Response.json(null));
          if (mode === "read-down") throw Error("unavailable");
          if (mode === "read-denied") return Promise.resolve(new Response(null,{status:403}));
          return Promise.resolve(Response.json({
            reference: modeName === "register" ? "VINREG12345678" : "REENTRY-12345678",
            ticket: {
              registration: "pending", payment: "paid_waiting_seat", collection: "matched",
              remaining: "0", received: "1100000", seat: "waiting",
              reentry: modeName === "reentry",
            },
          }));
        }
        if (!path.endsWith(modeName + "_confirm") || b.p_quote !== id) {
          throw Error("wrong quote");
        }
        if (mode === "stop-on-confirm") enabled = false;
        if (mode === "lost" || mode.startsWith("read-lost")) throw Error("disconnected");
        return Promise.resolve(
          Response.json(
            mode === "expired" || mode === "revoked" ? null : {
              reference: modeName === "register"
                ? "VINREG12345678"
                : "REENTRY-12345678",
              total: "1100000",
              status: mode.startsWith("cancelled") ? "cancelled" : "pending",
            },
          ),
        );
      });
      const send = (data: object) =>
        handle(
          new Request("http://localhost", {
            method: "POST",
            headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
            body: JSON.stringify({ update_id: 11, ...data }),
          }),
        );
      await send({ message: msg });
      enabled = true;
      await send({ message: { ...msg, chat: { ...chat, type: "group" } } });
      await send({ callback_query: { ...cb, from: { ...from, id: 82 } } });
      await send({
        callback_query: {
          ...cb,
          data: (modeName === "register" ? "vp_confirm:" : "vp_reconfirm:") +
            crypto.randomUUID(),
        },
      });
      if (calls.length) throw Error("unauthorized");
      await send({ message: msg });
      if (
        !seen.at(-1)?.includes(button) || !seen.at(-1)?.includes("Main") ||
        !seen.at(-1)?.includes("protect_content") ||
        !seen.at(-1)?.includes("2029-12-31 19:00:00 GMT-05:00") ||
        !seen.at(-1)?.includes("2029-12-31 20:00:00 GMT-05:00")
      ) throw Error("preview");
      function usePreview(payload: string) {
        const offer = JSON.parse(payload);
        message.text = offer.text;
        message.reply_markup = offer.reply_markup;
        cb.data = message.reply_markup.inline_keyboard[0][0].callback_data;
        if (cb.data.length > 64) throw Error("oversized callback");
      }
      usePreview(seen.at(-1)!);
      const shown = message.text;
      for (const changed of [shown.replace("Main", "Side"), shown.replace("1,100,000", "1,000,000"), ""]) {
        message.text = changed;
        await send({ callback_query: cb });
        if (calls.length !== 1 || edits.length) throw Error("changed quote confirmed");
      }
      message.text = shown;
      if ((await send({ callback_query: cb })).status !== 503 || edits.length) {
        throw Error("lost receipt");
      }
      mode = "success";
      await send({ callback_query: cb });
      if (
        !edits.at(-1)?.includes(
          modeName === "register" ? "VINREG12345678" : "REENTRY-12345678",
        )
      ) throw Error("receipt");
      function assertActions(reply: {reply_markup?: {inline_keyboard:{callback_data:string}[][]}}) {
        const buttons = reply.reply_markup?.inline_keyboard.flat();
        const prefixes = modeName==="register" ? ["vp_check:", "vp_qbill:"] : ["vp_recheck:", "vp_rebill:"];
        if (buttons?.length!==2 || buttons.some(({callback_data:d}, i)=>!d.startsWith(prefixes[i]) || d.length>64))
          throw Error("expected only seat and payment on confirmed receipt");
      }
      assertActions(JSON.parse(edits.at(-1)!));
      if (!edits.at(-1)?.includes("/ticket ")) throw Error("missing lookup");
      if (edits.at(-1)?.includes("/remind30 ") !== (modeName === "register")) throw Error("reminder offer");
      mode = "ticket-off";
      await send({ callback_query: cb });
      const offline = edits.at(-1) ?? "";
      if (
        JSON.parse(offline).reply_markup.inline_keyboard.length || offline.includes("/remind30") || offline.includes("/ticket") || !offline.includes("12345678") ||
        !offline.includes("thu ngân")
      ) throw Error("offline lookup");
      mode = "expired";
      await send({ callback_query: cb });
      if (edits.at(-1)?.includes("12345678")) throw Error("expired");
      enabled = false;
      await send({ callback_query: cb });
      if (Number(calls.length) !== 5) throw Error("disabled");
      enabled = true;
      mode = "revoke-on-ack";
      await send({ callback_query: cb });
      if (
        mode.toString() !== "revoked" || !edits.at(-1)?.includes("báo giá mới")
      ) {
        throw Error(
          "stale receipt after revocation during Telegram acknowledgement",
        );
      }
      const previousEdits = edits.length, previousCalls = calls.length;
      mode = "stop-on-ack";
      await send({ callback_query: cb });
      if (calls.length !== previousCalls || edits.length !== previousEdits) {
        throw Error("disabled while acknowledging");
      }
      enabled = true;
      mode = "stop-on-confirm";
      await send({ callback_query: cb });
      if (
        calls.length !== previousCalls + 1 || edits.length !== previousEdits
      ) {
        throw Error("receipt after disable during commit");
      }
      enabled = true;
      for (mode of ["read-lost-ok","read-lost-empty","read-lost-wrong","read-lost-stop"]) {
        enabled = true;
        const count = edits.length, start = calls.length, replies = seen.length;
        const response = await send({callback_query:cb});
        if (calls.slice(start).map(p=>p.split("assistant_")[1]).join() !== modeName+"_confirm,quote_ticket" ||
          receipts.length) throw Error("confirmation recovery requests");
        if (mode==="read-lost-empty" || mode==="read-lost-wrong") {
          const notice=JSON.parse(seen.at(-1)!);
          if (!response.ok || seen.length!==replies+1 || edits.length!==count || !notice.protect_content ||
            !notice.disable_notification || notice.reply_markup || notice.text.includes("12345678") ||
            !notice.text.includes("thu ngân") || notice.text.includes("Chưa thấy đăng ký")!==(mode==="read-lost-empty")) {
            throw Error("uncertain confirmation must not invite webhook replay");
          }
          continue;
        }
        if (seen.length!==replies) throw Error("unexpected reply");
        if (mode === "read-lost-ok") {
          const reply = JSON.parse(edits.at(-1)!);
          assertActions(reply);
          if (!response.ok || edits.length!==count+1 ||
              !reply.text.includes("Không cần thanh toán thêm") ||
              !reply.text.endsWith("/ticket "+(modeName==="register"?"VINREG12345678":"REENTRY-12345678"))) {
            throw Error("missing recovered status");
          }
        } else if (edits.length!==count || !response.ok) {
          throw Error("unverified receipt");
        }
      }
      enabled = true;
      const warnings = new Set<string>();
      for (const language_code of ["vi","en","ja","ko","zh-CN","th"]) {
        mode="read-lost-network";
        const count=edits.length,start=calls.length,replies=seen.length;
        const response=await send({callback_query:{...cb,from:{...from,language_code}}});
        if (!response.ok || edits.length!==count || seen.length!==replies+1 ||
            calls.slice(start).map(p=>p.split("assistant_")[1]).join()!==modeName+"_confirm,quote_ticket") {
          throw Error("no read-only fallback after loss of both responses");
        }
        const hint=JSON.parse(seen.at(-1)!);
        const buttons=hint.reply_markup.inline_keyboard.flat();
        if (!hint.protect_content || !hint.disable_notification || buttons.length!==1 ||
            !buttons[0].callback_data.startsWith((modeName==="register"?"vp_check:":"vp_recheck:")+id+":") ||
            buttons[0].callback_data.length>64 || /12345678|\/ticket|VND|Main/.test(hint.text) ||
            (language_code==="vi" && !hint.text.includes("Không đăng ký hoặc thanh toán lại"))) throw Error("unsafe recovery hint");
        warnings.add(hint.text);
        await send({callback_query:{...cb,data:buttons[0].callback_data,from:{...from,language_code},
          message:{...message,text:hint.text,reply_markup:hint.reply_markup}}});
        const retry=JSON.parse(seen.at(-1)!);
        if (retry.text!==hint.text || !retry.protect_content || !retry.disable_notification ||
          JSON.stringify(retry.reply_markup)!==JSON.stringify(hint.reply_markup) ||
          !calls.at(-1)?.endsWith("_quote_ticket")) throw Error("missing retry after repeated outage");
        mode="read-ok";
        await send({callback_query:{...cb,data:buttons[0].callback_data,from:{...from,language_code},
          message:{...message,text:hint.text,reply_markup:hint.reply_markup}}});
        const restored=JSON.parse(seen.at(-1)!);
        const actions=restored.reply_markup?.inline_keyboard?.flat();
        if(actions?.length!==2 || actions.some((b:{callback_data:string})=>b.callback_data.length>64) ||
          actions[0].callback_data===actions[1].callback_data || restored.text.includes("VND")) throw Error("missing separate status actions");
        if(calls.length!==start+4 || !calls.at(-1)?.endsWith("_quote_ticket") ||
            !seen.at(-1)?.includes("/ticket ") || edits.length!==count || receipts.length) throw Error("recovery wrote again");
        const tapStatus=(i:number,patch:object={})=>send({callback_query:{...cb,data:actions[i].callback_data,
          from:{...from,language_code},message:{...message,text:restored.text,has_protected_content:true,
            reply_markup:restored.reply_markup,...patch}}});
        await tapStatus(1);
        const paid=JSON.parse(seen.at(-1)!);
        if (!paid.protect_content || !paid.disable_notification || !paid.text.includes("1,100,000 VND") ||
          !paid.text.endsWith(restored.text)) throw Error("amount not from current receipt");
        await tapStatus(0);
        if(JSON.parse(seen.at(-1)!).text!==restored.text) throw Error("seat read included payment details");
        await tapStatus(1,{text:restored.text+" changed"});
        await tapStatus(1,{forward_origin:{}});
        if (calls.length!==start+6 || calls.slice(start+4).some(p=>!p.endsWith("_quote_ticket")) ||
          seen.length!==replies+5 || edits.length!==count || receipts.length) throw Error("unexpected status write");
      }
      if(warnings.size!==6)throw Error("untranslated fallback");
      mode="read-lost-network-stop";
      const prior=seen.length;
      await send({callback_query:cb});
      if(enabled || seen.length!==prior) throw Error("fallback after stop");
      enabled=true;
      mode = "waiver";
      await send({ message: msg });
      const waived = seen.at(-1);
      if (
        !waived?.includes("Phí CLB · 0 VND") ||
        !waived.includes("Tổng · 1,000,000 VND") || !waived.includes(button)
      ) throw Error("waiver preview");
      usePreview(waived);
      mode = "expired";
      await send({ callback_query: cb });
      if (
        !edits.at(-1)?.includes("báo giá mới") ||
        edits.at(-1)?.includes("/ticket")
      ) throw Error("stale fee");
      for (const state of ["cancelled", "cancelled-off"]) {
        mode = state;
        for (const language_code of ["vi","en","ja","ko","zh-CN","th"]) {
          const count = edits.length;
          await send({ callback_query: { ...cb, from: { ...from, language_code } } });
          const result = JSON.parse(edits.at(-1)!);
          const ref = modeName === "register" ? "VINREG12345678" : "REENTRY-12345678";
          if (state==="cancelled") assertActions(result);
          if (edits.length !== count + 1 || !result.text.includes(ref) ||
            result.text.includes("/ticket ") !== (state === "cancelled") ||
            (state==="cancelled-off" && result.reply_markup.inline_keyboard.length !== 0) ||
            (language_code === "vi" && (!result.text.includes("đã bị hủy") ||
              !result.text.includes("Không chuyển thêm tiền") || result.text.includes("báo giá mới") ||
              result.text.includes("Đã hoàn tiền")))) throw Error("stale confirmation " + language_code);
        }
      }
      mode = "read-ok";
      await send({ message: msg });
      usePreview(seen.at(-1)!);
      const data = message.reply_markup.inline_keyboard[1]?.[0]?.callback_data;
      if (!data || data.length > 64 || data === cb.data) throw Error("missing read-only button");
      const start = calls.length, beforeRead = edits.length, answers = new Set<string>();
      for (const language_code of ["vi","en","ja","ko","zh-CN","th"]) {
        await send({ callback_query: { ...cb, data, from: { ...from, language_code } } });
        const result = JSON.parse(seen.at(-1)!);
        if (!result.protect_content || !result.text.includes("/ticket ") ||
            language_code === "vi" && !result.text.includes("Không cần thanh toán thêm")) {
          throw Error("missing read-only receipt " + language_code);
        }
        answers.add(result.text);
      }
      if (answers.size !== 6 || edits.length !== beforeRead || calls.length !== start + 6 ||
          calls.slice(start).some(p => !p.endsWith("/assistant_quote_ticket"))) throw Error("read triggered write");
      if (receipts.length) throw Error("disabled metrics");
      metrics = true;
      const sentBeforeMetric = seen.length;
      if (!(await send({ callback_query: { ...cb, data } })).ok ||
          seen.length !== sentBeforeMetric + 1 || Number(receipts.length) !== 1 ||
          receipts[0].p_kind !== "ticket" || receipts[0].p_sent !== Math.floor(now/1000) ||
          receipts[0].p_update !== 11 || receipts[0].p_message !== 912) throw Error("missing button lookup metric");
      for (mode of ["read-empty", "read-unlinked", "read-down", "read-denied", "read-no-receipt"]) {
        await send({ callback_query: { ...cb, data } });
        if (mode!=="read-no-receipt" && !!JSON.parse(seen.at(-1)!).reply_markup!==(mode==="read-down"))
          throw Error("wrong retry scope");
      }
      if (Number(receipts.length) !== 1) throw Error("counted missing ticket or delivery");
      mode = "read-ok";
      const reads = calls.length;
      await send({ callback_query: { ...cb, data, message: { ...message, forward_origin: {} } } });
      await send({ callback_query: { ...cb, data, message: { ...message, text: "changed" } } });
      mode = "ticket-off";
      await send({ callback_query: { ...cb, data } });
      if (calls.length !== reads) throw Error("unchecked recovery");
      mode = "read-down";
      await send({ callback_query: { ...cb, data } });
      if (seen.at(-1)?.includes("12345678") || !seen.at(-1)?.includes("thu ngân")) throw Error("uncertain receipt");
      const sentBeforeStop = seen.length;
      mode = "read-stop";
      await send({ callback_query: { ...cb, data } });
      if (seen.length !== sentBeforeStop || enabled) throw Error("read after shutdown");
      enabled = true;
      for (const state of ["read-ok", "read-unlinked", "read-down", "ticket-off", "read-stop"]) {
        mode = state;
        editError = state === "read-ok" ? "message to edit not found" : "message can't be edited";
        const start = calls.length, count = seen.length;
        const res = await send({ callback_query: cb });
        const operations = calls.slice(start).map(path => path.split("assistant_")[1]);
        const expected = modeName + "_confirm" + (state === "ticket-off" ? "" : ",quote_ticket");
        if (!res.ok || operations.join() !== expected) throw Error("deleted quote recovery");
        if (state === "read-stop") {
          if (enabled || seen.length !== count) throw Error("sent after shutdown");
          enabled = true;
        } else {
          const reply = JSON.parse(seen.at(-1)!);
          const ref = modeName === "register" ? "VINREG12345678" : "REENTRY-12345678";
          if (state === "read-ok") assertActions(reply);
          if (seen.length !== count + 1 || !reply.protect_content || !reply.disable_notification ||
            (state === "read-ok" ? reply.text !== "/ticket " + ref : reply.reply_markup ||
              reply.text.includes("12345678") || !reply.text.includes("thu ngân"))) throw Error("unsafe recovery");
        }
      }
      mode = "read-ok";
      if (Number(receipts.length) !== 1) throw Error("counted a recovery hint as a ticket");
      const beforeNoEdit = seen.length;
      editError = "message is not modified";
      if (!(await send({ callback_query: cb })).ok || seen.length !== beforeNoEdit) throw Error("duplicate reply");
      editError = "unexpected error";
      if ((await send({ callback_query: cb })).status !== 503 || seen.length !== beforeNoEdit) throw Error("hidden error");
      editError = "";
      mode = "delay";
      const pick = (modeName === "register" ? "vp_pick:" : "vp_repick:") + tour;
      const before = seen.length;
      await send({
        callback_query: {
          ...cb,
          data: pick,
          message: {
            ...message,
            reply_markup: {
              inline_keyboard: [[{ callback_data: pick, text: "Main" }]],
            },
          },
        },
      });
      if (
        seen.length !== before + 1 || seen.at(-1)?.includes(button) ||
        !seen.at(-1)?.includes("báo giá mới")
      ) throw Error("expired during acknowledgement");
      mode = "expired";
      for (const delay of [1000, 2000]) {
        now = Date.parse("2030-01-01T00:59:59Z") + delay;
        const count = seen.length;
        await send({ message: msg });
        if (
          seen.length !== count + 1 || seen.at(-1)?.includes(button) ||
          !seen.at(-1)?.includes("báo giá mới")
        ) throw Error("expired quote actionable");
      }
      mode = "stop-on-quote";
      now = Date.parse("2030-01-01T00:59:59Z");
      const sent = seen.length;
      await send({ message: msg });
      if (enabled || seen.length !== sent) throw Error("preview after stop");
    },
  );
}
Deno.test("selection is private and cannot confirm before a quote", async () => {
  const bot = new Bot("test", {
    botInfo: {
      id: 12,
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
  const id = crypto.randomUUID(), sent: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (method === "sendMessage") sent.push(JSON.stringify(payload));
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  const handle = createServerWebhook({
    bot,
    secret: "test",
    clubId: "A",
    registrationEnabled: () => true,
  }, (path) => {
    if (!path.endsWith("register_options")) throw Error("unexpected write");
    return Promise.resolve(
      Response.json([{ id, name: "Main", start: 1893456000, zone: "Asia/Ho_Chi_Minh" }]),
    );
  });
  const r = await handle(
    new Request("http://localhost", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "test" },
      body: JSON.stringify({
        update_id: 1,
        message: {
          message_id: 1,
          date: 123,
          from: { id: 81, is_bot: false },
          chat: { id: 81, type: "private" },
          text: "/register",
        },
      }),
    }),
  );
  if (
    !r.ok || !sent[0]?.includes("vp_pick:" + id) || !sent[0]?.includes("2030-01-01 07:00:00 GMT+07:00") ||
    sent[0]?.includes("vp_confirm")
  ) throw Error("menu");
});
