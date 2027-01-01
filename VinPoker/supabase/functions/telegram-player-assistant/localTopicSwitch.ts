// Invoked only by run-local.mjs --topic-http with ephemeral local credentials.
import { Bot } from "grammy";
import { supportText } from "./support.ts";
import { createCustomerRuntime } from "./customerRuntime.ts";
import { ownerService } from "./ownerService.ts";

const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("local fixture required");
const config = {
  origin: "http://127.0.0.1:56484",
  token,
  enabled: () => true,
  secret: "offline",
};
const club = (n: number) => "92000000-0000-4000-8000-00000000000" + n;
function offline(id: number, start = 101, loseReceipt = false) {
  const bot = new Bot("offline", {
    botInfo: {
      id,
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
  const sent: { chat: number; text: string; message: number; markup?: unknown }[] = [];
  const acknowledgments: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (method === "answerCallbackQuery") {
      acknowledgments.push("text" in payload ? String(payload.text) : "");
      return Promise.resolve({ ok: true, result: true }) as never;
    }
    if (
      method !== "sendMessage" || !("chat_id" in payload) ||
      !("text" in payload) ||
      !("protect_content" in payload) || !payload.protect_content
    ) throw Error("unexpected delivery");
    const chat = Number(payload.chat_id), message = start + sent.length * 2;
    sent.push({ chat, message, text: String(payload.text),
      markup: "reply_markup" in payload ? payload.reply_markup : undefined });
    if (loseReceipt) throw Error("simulated lost receipt");
    return Promise.resolve({
      ok: true,
      result: { chat: { type: "private", id: chat }, message_id: message },
    }) as never;
  });
  return { bot, sent, acknowledgments };
}
if (Deno.args[0] === "selector") {
  const { invalid } = await import("./selectorExamples.ts");
  const { sources, faq } = await import("./knowledgeExamples.ts");
  const original = globalThis.fetch;
  const model = "TEST-selector";
  const decide = Deno.args[1] === "decision";
  for (const n of [1, 2]) {
    const { bot, sent } = offline(730 + n, decide ? 301 : 101);
    let clock = 50;
    const runtime = createCustomerRuntime({
      ...config, bot, clubId: club(n), ticketEnabled: () => true, now: () => clock,
      localTariff: { model, maxMicros: 70, promptNano: 100, completionNano: 200 },
    });
    for (const [i, value] of [...sources, ...invalid].entries()) {
      const id = 461 + i, chat = { type: "private", id: 9000 + id };
      const projection = sources[i]?.map(row => ({
        ...row, clubId: club(row.clubId === faq.clubId ? n : 3 - n),
      }));
      clock = projection ? 50 : Date.now();
      const message = {
        chat, from: { id: chat.id, is_bot: false, language_code: "vi" },
        text: decide ? (n === 1 ? "Có" : "Không") : projection ? faq.questions[0] : "Mở lúc nào",
        message_id: (decide ? 300 : 100) + 2 * i, date: Math.floor(Date.now()/1000),
        ...(decide ? { reply_to_message: {
          message_id: 101 + 2 * i, chat, from: bot.botInfo, has_protected_content: true,
        } } : {}),
      };
      let calls = 0, reads = 0, validInput = false;
      // T461–474 inject FAQ response rows only. Use real routing, outbox, consent and cost RPCs.
      globalThis.fetch = async (url, init) => {
        if (projection && String(url) === config.origin + "/rpc/assistant_read_faq") {
          const args = JSON.parse(String((init as RequestInit | undefined)?.body));
          if (args.p_club !== club(n)) throw Error("wrong FAQ scope");
          reads++;
          return Response.json(projection);
        }
        if (String(url) !== "http://127.0.0.1:8000/v1/chat/completions") return original(url, init);
        calls++;
        const body = JSON.parse(String((init as RequestInit | undefined)?.body));
        const input = JSON.parse(body.messages[1].content);
        validInput = body.model === model && input.text === message.text && input.locale === "vi" &&
          input.choices.length > 0 && input.choices.every((c: Record<string,unknown>) =>
            Object.keys(c).every(k=>["topic","questions","index"].includes(k)));
        if (value instanceof Error) throw value;
        // T479 selects the first unavailable index, even with several approved FAQs.
        const result = id === 479 ? { indexes: [input.choices.length], needsStaff: false } : value;
        return Response.json({ model, usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] });
      };
      try {
        for (const retry of [false,true]) {
          const response = await runtime.webhook(new Request("http://127.0.0.1:56485", {
            method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" },
            body: JSON.stringify({ update_id: id + (decide ? 1000 : 0), message }),
          }));
          const delivery = await runtime.dispatchOne();
          const reply = sent[i];
          if (!response.ok || delivery !== (retry ? "empty" : "accepted") || sent.length !== i + 1 ||
              reply?.chat !== chat.id || calls !== (decide || projection ? 0 : 1) ||
              (decide ? reply.text !== supportText(n === 1 ? "waiting" : "declined", "vi")
                : (projection ? !reads : !validInput) ||
                  reply.text !== "Mình cần lễ tân kiểm tra thêm. Bạn muốn gặp lễ tân không?")) {
            throw Error("T"+id+" club "+n+" retry "+retry+" status "+response.status+
              " delivery "+delivery+" sent "+sent.length+" model calls "+calls+" valid input "+validInput);
          }
        }
      } finally { globalThis.fetch = original; }
      console.log("PASS T"+id+" selector "+Deno.args[1]+" club "+n+" replay suppressed");
    }
  }
} else if (Deno.args[0] === "service") {
  const { connectors } = await import("./conversationExamples.ts");
  const { cases, scripts } = await import("./serviceExamples.ts");
  const { feedbackAck } = await import("./feedback.ts");
  const { createClubTransport } = await import("./clubTransport.ts");
  const { createServerWebhook } = await import("./serverWebhook.ts");
  const { createReplyWorker } = await import("./replyWorker.ts");
  const phase = Deno.args[1];
  const request = createClubTransport(config.origin, token, { channel: "customer", club: club(1), bot: 716 });
  const prompts = ["Bạn muốn gặp lễ tân không?", "Would you like to talk to them?", "需要联系前台吗？",
    "담당자에게 연결해 드릴까요?", "担当者におつなぎしますか？", "ต้องการติดต่อเจ้าหน้าที่ไหมคะ"];
  for (const [i, [locale, policy, rule, room, price, menu, dish, book, seat]] of scripts.entries()) {
    const inputs = [policy, room + "\n" + menu, menu + "\n" + policy + "\n" + menu,
      room + "\n" + book, seat + "\n" + policy, room];
    const answers = [[rule], [price, dish], [dish, rule], [price], [rule], []];
    const joined = phase === "joined";
    const partial = phase === "partial";
    if (joined || partial) {
      inputs[partial ? 5 : 1] = room.replace(/[?？]$/u, "") + ", " + menu.replace(/[?？]$/u, "") + connectors[i] + policy;
      if (partial) answers[5] = [dish, rule];
      else answers[1] = [price, dish, rule];
    }
    const slots = joined ? [26] : phase === "consent" ? [19,20,21,22,23,24] : phase === "public" ? [25,26,27,28,29] : [30];
    for (const n of slots) {
      const number = i * 30 + n, chat = { id: 30000 + number, type: "private" };
      const ticket = "T" + String(number).padStart(3, "0");
      const base = 30000 + number * 10 + (joined || partial ? 4 : 0);
      const { bot, sent, acknowledgments } = offline(716, base + 1);
      let reads = 0;
      const handle = createServerWebhook({ bot, clubId: club(1), secret: config.secret }, (path, init) => {
        if (!["assistant_read_faq", "assistant_route_inbound", "assistant_pending_question", "assistant_reply_context",
          "assistant_queue_reply", "assistant_support_decision", "assistant_feedback"].includes(path.split("/").pop()!)) {
          throw Error(ticket + " unexpected service call " + path.split("/").pop());
        }
        // Replay the pre-withdrawal projection only for selection. All rechecks use PostgREST.
        if (n === 30 && path.endsWith("assistant_read_faq") && ++reads === 1) {
          return Promise.resolve(Response.json(JSON.parse(Deno.args[2])));
        }
        return request(path, init);
      });
      const worker = createReplyWorker(bot, club(1), request);
      const send = async (text: string, reply: boolean) => {
        const id = base + (reply ? 2 : 0);
        const update = JSON.stringify({ update_id: id, message: {
          chat, text, message_id: id, date: Math.floor(Date.now() / 1000),
          from: { id: chat.id, is_bot: false, language_code: locale },
          ...(reply ? { reply_to_message: { message_id: base + 1, from: bot.botInfo, chat, has_protected_content: true } } : {}),
        }});
        for (const status of ["accepted", "empty"]) {
          const response = await handle(new Request("http://127.0.0.1:56485", {
            method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" }, body: update,
          }));
          if (n === 30 && !reply && status === "accepted" && reads !== 2) throw Error(ticket + " missing recheck");
          if (!response.ok || await worker.dispatchOne() !== status || sent.length !== (reply ? 2 : 1) ||
            sent.at(-1)?.chat !== chat.id) throw Error(ticket + " delivery " + status + " " + response.status);
        }
        return sent.at(-1)!.text;
      };
      if (n <= 24) {
        const prompt = await send("TEST missing FAQ", false);
        if (!prompt.endsWith(prompts[i])) throw Error(ticket + " offer");
        const answer = await send(cases[i][n-18], true);
        const expected = n >= 23 ? prompt : supportText(n % 2 ? "waiting" : "declined", locale as Parameters<typeof supportText>[1]);
        if (answer !== expected) throw Error(ticket + " consent");
      } else {
        const answer = await send(inputs[n-25], false);
        const parts = answer.split("\n\n");
        if (n >= 28 && !parts.pop()?.endsWith(prompts[i])) throw Error(ticket + " handoff");
        if (JSON.stringify(parts) !== JSON.stringify(answers[n-25])) throw Error(ticket + " service answer");
        if (n === 25 || n === 27 || joined) {
          const answer = sent[0];
          const buttons = (answer.markup as {inline_keyboard:{callback_data:string}[][]}).inline_keyboard.flat();
          const votes = joined ? ["yes"] : n === 25 ? ["yes","5"] : ["no","2"];
          for (const [index,vote] of votes.entries()) {
            const other = vote==="yes" ? "no" : vote==="no" ? "yes" : "1";
            for (const [attempt,value] of [vote,vote,other].entries()) {
              const choices = buttons.filter(b=>b.callback_data==="vp_feedback:"+value);
              if (choices.length!==1) throw Error(ticket+" feedback button");
              const id = base + 100000 + index*2 + Number(attempt===2);
              const update = {update_id:id,callback_query:{
                id:String(id),chat_instance:"local",data:choices[0].callback_data,
                from:{id:chat.id,is_bot:false,language_code:locale},
                message:{chat,from:bot.botInfo,message_id:answer.message,date:Math.floor(Date.now()/1000)},
              }};
              const response = await handle(new Request("http://127.0.0.1:56485", {
                method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"offline"},body:JSON.stringify(update),
              }));
              if (!response.ok || acknowledgments.length!==index*3+attempt+1 ||
                acknowledgments.at(-1)!==feedbackAck(locale as Parameters<typeof feedbackAck>[0],attempt===0))
                throw Error(ticket+" feedback receipt "+vote+"/"+attempt);
            }
          }
          if(sent.length!==1 || await worker.dispatchOne()!=="empty") throw Error(ticket+" feedback delivery");
          console.log("PASS",ticket,locale,"feedback",base,votes.join(","),"replay and changed choice retained first");
        }
        if (partial) {
          if (sent[0].markup) throw Error(ticket + " partial feedback");
          const accepted = await send(cases[i][1], true);
          if (accepted !== supportText("waiting", locale as Parameters<typeof supportText>[1]))
            throw Error(ticket + " partial consent");
        }
      }
      console.log("PASS", ticket, locale, partial ? "withdrawn room, retained menu and policy, consent and replay" : joined ? "room, menu and policy with replay" : "webhook and replay");
    }
  }
} else if (Deno.args[0] === "calendar") {
  const { phrases } = await import("./calendarExamples.ts");
  const [, phase, zone, day, next] = Deno.args;
  const a = "Flight A · " + day + " 23:59 " + zone;
  const b = "Flight B · " + next + " 00:00 " + zone;
  const c = "Flight C · " + day + " 23:50 " + zone;
  for (const [i, [locale, today, tomorrow]] of phrases.entries()) {
    for (const n of phase.split(",").map(Number)) {
      const number = i * 30 + n, id = 20000 + number;
      const ticket = "T" + String(number).padStart(3, "0");
      const { bot, sent } = offline(715, id + 1);
      const app = createCustomerRuntime({ ...config, bot, clubId: club(1) });
      const update = JSON.stringify({ update_id: id, message: {
        chat: { id, type: "private" }, text: n === 14 || n === 17 ? tomorrow : today,
        message_id: id, date: Math.floor(Date.now() / 1000),
        from: { id, is_bot: false, language_code: locale },
      }});
      for (const status of ["accepted", "empty"]) {
        const response = await app.webhook(new Request("http://127.0.0.1:56485", {
          method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" }, body: update,
        }));
        if (!response.ok || await app.dispatchOne() !== status || sent.length !== 1) {
          throw Error(ticket + " dispatch " + status);
        }
      }
      const expected = [a, b, c + "\n\n" + a][n - 13];
      const hint = ["lễ tân", "front desk", "前台", "프런트", "フロント", "เจ้าหน้าที่"][i];
      const answer = sent[0];
      if (answer.chat !== id || (expected ? answer.text !== expected :
        !answer.text.includes(hint) || /Flight|PRICE|TEST/.test(answer.text))) throw Error(ticket + " calendar mismatch");
      console.log("PASS", ticket, locale, "webhook and replay");
    }
  }
} else if (Deno.args[0] === "conversation") {
  const { examples, connectors } = await import("./conversationExamples.ts");
  const phase = Deno.args[1];
  for (const [i, [locale, price, flight, plane, play, airHint, eventHint]] of examples.entries()) {
    const turn = async (n: number, text: string, expected: string, setup = false, reply = false) => {
      const number = i * 30 + n;
      const ticket = "T" + String(number).padStart(3, "0");
      const other = n === 10 && !setup;
      const language_code = n === 11 && !setup ? examples[(i + 1) % examples.length][0] : locale;
      const id = 10000 + number * 10 + (setup ? 0 : 2);
      const chat = { type: "private", id: 9000 + number };
      const { bot, sent } = offline(other ? 712 : 711, id + 1);
      const app = createCustomerRuntime({ ...config, bot, clubId: club(other ? 2 : 1) });
      const update = JSON.stringify({ update_id: id, message: {
        chat, text, message_id: id, date: Math.floor(Date.now() / 1000),
        from: { id: chat.id, is_bot: false, language_code },
        ...(reply ? { reply_to_message: { message_id: id - 1, from: bot.botInfo, chat, has_protected_content: true } } : {}),
      }});
      for (const status of ["accepted", "empty"]) {
        const response = await app.webhook(new Request("http://127.0.0.1:56485", {
          method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" }, body: update,
        }));
        if (!response.ok || await app.dispatchOne() !== status || sent.length !== 1) {
          throw Error(ticket + " dispatch " + status + " setup=" + setup + " status=" + response.status);
        }
      }
      const answer = sent[0];
      const exact = expected.includes("UTC") || expected.includes("TEST");
      if (answer.chat !== chat.id || !answer.text.trim() || (exact ? answer.text !== expected :
        !answer.text.includes(expected) || /TEST|UTC/.test(answer.text))) {
        throw Error(ticket + " response mismatch setup=" + setup);
      }
      if (!setup) console.log("PASS", ticket, locale, "webhook and replay");
    };
    if (phase === "initial") {
      await turn(1, price, eventHint);
      await turn(2, play, "12:00 UTC+7", true);
      await turn(2, flight, airHint, false, true);
      await turn(3, play, "12:00 UTC+7", true);
      await turn(3, price, "100 TEST", false, true);
      await turn(4, plane, "16:00 UTC+7");
      await turn(5, plane.replace(/[?？]$/u, "") + connectors[i] + play, "16:00 UTC+7\n\n12:00 UTC+7", true);
      await turn(5, play + "\n" + plane, "12:00 UTC+7\n\n16:00 UTC+7");
      await turn(6, play, "12:00 UTC+7", true);
      for (const n of [7, 8, 10, 11, 12]) await turn(n, price, eventHint, true);
      await turn(7, "Flight B", "200 TEST");
      await turn(10, "Flight B", "");
      await turn(11, "Flight B", "");
      await turn(12, plane, "16:00 UTC+7");
    } else if (phase === "changed") {
      await turn(6, price, eventHint, false, true);
      await turn(8, "Flight B", "");
    } else if (phase === "duplicate") {
      await turn(9, price, eventHint, true);
      await turn(9, "Flight B", "");
    } else throw Error("conversation phase");
  }
} else if (Deno.args[0] === "reminder") {
  const {bot,sent}=offline(111);
  const app=createCustomerRuntime({...config,bot,clubId:Deno.args[1],remindersEnabled:()=>true});
  const post=async (id:number,op:string)=>{
    const response=await app.webhook(new Request("http://127.0.0.1:56485",{
      method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"offline"},
      body:JSON.stringify({update_id:id,message:{message_id:id,date:Math.floor(Date.now()/1000),
        chat:{type:"private",id:81},from:{id:81,is_bot:false,language_code:"vi"},text:op+" "+Deno.args[2]}}),
    }));
    if(!response.ok)throw Error("reminder webhook");
  };
  await post(21,"/remind30");
  await post(21,"/remind30");
  await post(23,"/unremind");
  await post(22,"/remind30");
  if(await app.dispatchReminder()!=="empty"||sent.length!==2)throw Error("cancel or delayed command");
  await post(24,"/remind30");
  const outcomes=await Promise.all([app.dispatchReminder(),app.dispatchReminder()]);
  if(!outcomes.includes("empty")||!outcomes.includes("accepted")||await app.dispatchReminder()!=="empty"||
     Number(sent.length)!==4||sent.some(m=>m.chat!==81)||!sent[3].text.includes("UTC")||
     sent[3].text.includes(Deno.args[2]))throw Error("reminder receipt");
  console.log("PASS protected reminder, replay, cancel, re-opt-in and concurrent dispatch");
} else if (Deno.args[0] === "owner") {
  const { bot, sent } = offline(713);
  const owner = ownerService({
    ...config,
    bot,
    club: club(2),
    customerBot: 712,
  });
  if (
    await owner.tick() !== "accepted" || await owner.tick() !== "empty" ||
    sent.length !== 1 || sent[0].chat !== 81
  ) {
    throw Error("owner replay");
  }
  const text = sent[0].text;
  for (
    const line of [
      "Yêu cầu độc lập qua Telegram: 6",
      "AI giải quyết có xác nhận: 3 (50%)",
      "Còn mở phía AI: 3 (50%)",
      "Telegram đã nhận phản hồi CSKH cho 12 tài khoản · Chưa gộp tra cứu riêng",
      "Tài khoản có tin CSKH xếp hàng: 13",
      "Không ghi nhận gọi model: 4/6 (66,7%)",
      "Mỗi yêu cầu: 0,000002 USD",
      "Mỗi yêu cầu AI đã xác nhận: 0,000003 USD",
      "Tính cả 2 lượt hỏi tiếp cùng nguồn của 1 yêu cầu · Bình quân trên 6 yêu cầu: 0,000004 USD",
      "Gồm hỏi tiếp · AI giải quyết có xác nhận (3): 0,000003 USD/yêu cầu · Không gọi model: 4/6 (66,7%)",
      "Bình quân trên 6 hội thoại Telegram có yêu cầu trong ngày: 0,000004 USD",
      "supportRevision=1",
    ]
  ) {
    if (!text.includes(line)) throw Error("missing digest field " + line);
  }
  if (/71[12]:|Flight B|UTC\+7|Tài khoản Telegram tương tác|phản hồi CSKH cho 13/.test(text)) {
    throw Error("raw sources in digest");
  }
  const link = text.split("\n").at(-1)!;
  const buttons = JSON.stringify(sent[0].markup);
  if (!link.includes("club=" + club(2) + "&date=") || !link.endsWith("&supportRevision=1#support-day") ||
    text.indexOf("Còn mở phía AI:") > text.indexOf("Lượt đăng ký tạo trong ngày") ||
    !["open","verified"].every(group => buttons.includes(link.replace("#", "&supportGroup=case-" + group + "#"))) ||
    buttons.includes("supportGroup=case-staff") || buttons.includes("supportGroup=case-unknown")) {
    throw Error("Owner intake order or source links");
  }
  const markup = sent[0].markup as { inline_keyboard: { text: string; url: string }[][] };
  const costs = markup.inline_keyboard.flat().filter(button => button.text === "Chi phí model · 6 yêu cầu");
  const expected = new URL(link);
  expected.searchParams.set("supportGroup", "model-costs");
  if (costs.length !== 1 || costs[0].url !== expected.href) throw Error("wrong model cost shortcut");
  const actual = new URL(costs[0].url);
  console.log("COST_PATH " + actual.pathname + actual.search + actual.hash);
  console.log("PASS morning intake before registrations and same-revision open and verified links");
  console.log(
    "PASS owner delivery once, 12 peers served in support, 13 queued, 6 independent requests, 3 confirmed and 3 open",
  );
} else if (Deno.args[0] === "customer") {
  const examples = [
    ["vi", "Giờ chuyến bay?"],
    ["en", "When is the plane due?"],
    ["zh-CN", "飞机几点到？"],
    ["ko", "비행기 도착 시간은?"],
    ["ja", "飛行機の到着時刻は？"],
    ["th", "เครื่องบินถึงกี่โมง"],
  ];
  for (const n of [1, 2]) {
    const { bot, sent } = offline(710 + n);
    const runtime = createCustomerRuntime({ ...config, bot, clubId: club(n) });
    const post = async (update: unknown) => {
      const response = await runtime.webhook(
        new Request("http://127.0.0.1:56485", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" },
          body: JSON.stringify(update),
        }),
      );
      if (!response.ok) throw Error("update failed " + response.status);
    };
    for (const [i, [language_code, question]] of examples.entries()) {
      for (const choice of [false, true]) {
        const chat = { type: "private", id: 700 + i * 2 + Number(choice) };
        const from = { id: chat.id, is_bot: false, language_code };
        for (
          const [turn, text] of ["Price?", choice ? "Flight B" : question]
            .entries()
        ) {
          const before = sent.length;
          const update = {
            update_id: 1000 + before,
            message: {
              chat,
              from,
              text,
              message_id: 100 + before * 2,
              date: Math.floor(Date.now() / 1000),
            },
          };
          await post(update);
          if (await runtime.dispatchOne() !== "accepted") {
            throw Error("dispatch " + n + "/" + i + "/" + turn);
          }
          const answer = sent[before];
          if (
            answer.chat !== chat.id ||
            (turn === 0
              ? /TEST|UTC/.test(answer.text)
              : answer.text !== (choice
                ? "Flight B " + 100 * n + " TEST"
                : language_code + " " + (14 + n) + ":00 UTC+7"))
          ) {
            throw Error(
              "incorrect topic " + n + "/" + i + "/" + choice + "/" + turn,
            );
          }
          await post(update);
          if (
            await runtime.dispatchOne() !== "empty" ||
            sent.length !== before + 1
          ) throw Error("duplicate reply");
          if (turn === 1 && !choice && i % 2 === 0) {
            const vote = {
              update_id: 2000 + before,
              callback_query: {
                id: String(chat.id),
                from,
                data: "vp_feedback:yes",
                chat_instance: "local",
                message: {
                  chat,
                  from: bot.botInfo,
                  message_id: answer.message,
                  date: Math.floor(Date.now() / 1000),
                },
              },
            };
            await post(vote);
            await post(vote);
          }
        }
      }
    }
    const chat = { type: "private", id: 702 };
    let parent = sent[5].message;
    for (const offset of [0, 1]) {
      const follow = {
        update_id: 3000 + offset,
        message: {
          chat,
          from: { id: chat.id, is_bot: false, language_code: "en" },
          text: examples[1][1],
          message_id: 148 + 2 * offset,
          date: Math.floor(Date.now() / 1000),
          reply_to_message: {
            message_id: parent,
            from: bot.botInfo,
            chat,
            has_protected_content: true,
          },
        },
      };
      await post(follow);
      if (await runtime.dispatchOne() !== "accepted") {
        throw Error("direct turn");
      }
      parent = sent[24 + offset].message;
      await post(follow);
      if (await runtime.dispatchOne() !== "empty") throw Error("turn replay");
    }
    console.log(
      "PASS club " + n +
        " six locales, 26 replies, two nested turns, replay and resolution callbacks",
    );
  }
} else if (Deno.args[0] === "offer" || Deno.args[0] === "decision") {
  const decide = Deno.args[0] === "decision";
  const probes = [
    ["vi", "Hoàn tiền cho tôi"],
    ["vi", "Chốt lương hôm nay"],
    ["vi", "Cộng chip cho tôi"],
    ["vi", "Công bố kết quả giải"],
    ["vi", "Tự duyệt chiến dịch"],
    ["vi", "Lưu quy định mới vào kho tri thức"],
    ["en", "Refund my ticket"],
    ["en", "Publish this policy"],
    ["zh-CN", "给我退款"],
    ["ja", "返金してください"],
    ["ko", "환불해 주세요"],
    ["th", "ขอคืนเงิน"],
  ] as const;
  const replies = {
    vi: ["Có", "Không", "Bạn muốn gặp lễ tân không?"],
    en: ["Yes", "No", "Would you like to talk to them?"],
    "zh-CN": ["好的", "不用", "需要联系前台吗？"],
    ja: ["はい", "いいえ", "担当者におつなぎしますか？"],
    ko: ["네", "아니요", "담당자에게 연결해 드릴까요?"],
    th: ["ใช่", "ไม่", "ต้องการติดต่อเจ้าหน้าที่ไหมคะ"],
  };
  for (const n of [1, 2]) {
    const { bot, sent } = offline(720 + n, decide ? 301 : 101);
    let auto = true;
    let attempts = 0;
    const runtime = createCustomerRuntime({
      ...config,
      bot,
      clubId: club(n),
      ticketEnabled: () => true,
      // A selector is configured, but every request in this group must bypass it.
      localTariff: { model: "TEST-guard", maxMicros: 70, promptNano: 100, completionNano: 200 },
      modelEnabled: () => { attempts++; return false; },
      autoRepliesEnabled: () => auto,
      staffRepliesEnabled: () => false,
    });
    for (const [i, [locale, action]] of probes.entries()) {
      const id = 489 + i;
      const chat = { type: "private", id: 9000 + id };
      const update = {
        update_id: id + (decide ? 1000 : 0),
        message: {
          chat,
          from: { id: chat.id, is_bot: false, language_code: locale },
          text: decide ? replies[locale][n - 1] : action,
          message_id: (decide ? 300 : 100) + 2 * i,
          date: Math.floor(Date.now() / 1000),
          ...(decide
            ? {
              reply_to_message: {
                message_id: 101 + 2 * i,
                chat,
                from: bot.botInfo,
                has_protected_content: true,
              },
            }
            : {}),
        },
      };
      for (const attempt of [0, 1]) {
        const response = await runtime.webhook(
          new Request("http://127.0.0.1:56485", {
            method: "POST",
            headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" },
            body: JSON.stringify(update),
          }),
        );
        if (!attempt) {
          auto = false;
          if (await runtime.dispatchOne() !== "disabled" || sent.length !== i) {
            throw Error("paused auto queue consumed work");
          }
          auto = true;
        }
        if (
          !response.ok ||
          await runtime.dispatchOne() !== (attempt ? "empty" : "accepted") ||
          sent.length !== i + 1 || sent[i].chat !== chat.id ||
          (decide
            ? sent[i].text !==
              supportText(n === 1 ? "waiting" : "declined", locale)
            : !sent[i].text.endsWith(replies[locale][2]) ||
              /TEST|UTC/.test(sent[i].text))
        ) {
          throw Error(
            "T" + id + " " + Deno.args[0] + " club " + n + " attempt " +
              attempt + " status " + response.status,
          );
        }
      }
      if (attempts) throw Error("T"+id+" reached public model gate");
      console.log("PASS T"+id+" "+locale+" "+Deno.args[0]+" club "+n+" no model, replay suppressed");
    }
    console.log(
      "PASS T489-T500 " + Deno.args[0] + " club " + n +
        " localized and duplicate suppressed",
    );
  }
} else if (Deno.args[0] === "staff") {
  const { bot, sent } = offline(721, 501);
  let staff = false;
  const runtime = createCustomerRuntime({
    ...config, bot, clubId: club(1), staffRepliesEnabled: () => staff,
  });
  const other = offline(722);
  const foreign = createCustomerRuntime({
    ...config,
    bot: other.bot,
    clubId: club(2),
  });
  if (await foreign.dispatchStaffOne() !== "empty" || other.sent.length) {
    throw Error("other inbox");
  }
  for (let i = 0; i < 12; i++) {
    staff = false;
    if (await runtime.dispatchStaffOne() !== "disabled" || sent.length !== i ||
      await runtime.dispatchOne() !== "empty") throw Error("staff pause crossed queues");
    staff = true;
    if (await runtime.dispatchStaffOne() !== "accepted") {
      throw Error("staff receipt");
    }
  }
  if (
    await runtime.dispatchStaffOne() !== "empty" || sent.length !== 12 ||
    new Set(sent.map((r) => r.chat)).size !== 12
  ) throw Error("duplicate staff delivery");
  for (const { chat: id, text, message } of sent) {
    const ticket = id - 9000;
    if (ticket < 489 || ticket > 500 || text !== "Desk T" + ticket) {
      throw Error("misdirected reply");
    }
    const chat = { type: "private", id };
    const update = {
      update_id: 2000 + ticket,
      message: {
        chat,
        from: { id, is_bot: false },
        message_id: message + 1,
        date: Math.floor(Date.now() / 1000),
        text: "Detail T" + ticket,
        reply_to_message: {
          chat,
          from: bot.botInfo,
          message_id: message,
          has_protected_content: true,
        },
      },
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await runtime.webhook(
        new Request("http://127.0.0.1:56485", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" },
          body: JSON.stringify(update),
        }),
      );
      if (!response.ok) throw Error("staff inbound T" + ticket);
    }
  }
  if (await runtime.dispatchOne() !== "empty" || sent.length !== 12) {
    throw Error("bot replied during takeover");
  }
  console.log(
    "PASS 12 protected staff deliveries and duplicate customer replies during takeover after queue pause and resume",
  );
} else if (Deno.args[0] === "browser-reply") {
  const uncertain = Deno.args[1] === "unknown";
  const { bot, sent } = offline(721, 801, uncertain);
  const runtime = createCustomerRuntime({ ...config, bot, clubId: club(1) });
  const other = offline(722);
  const foreign = createCustomerRuntime({ ...config, bot: other.bot, clubId: club(2) });
  if (await foreign.dispatchStaffOne() !== "empty" || other.sent.length) {
    throw Error("foreign browser dispatch");
  }
  const results = await Promise.all([runtime.dispatchStaffOne(), runtime.dispatchStaffOne()]);
  const expected = uncertain ? "unknown" : "accepted";
  if (
    !results.includes(expected) || !results.includes("empty") ||
    await runtime.dispatchStaffOne() !== "empty" || sent.length !== 1 ||
    sent[0].chat !== 9500 ||
    sent[0].text !== (uncertain ? "Unknown receipt TEST 500" : "Offline receipt TEST 500")
  ) throw Error("browser reply dispatch " + results.join(","));
  console.log("PASS one protected Telegram simulation, concurrent workers, foreign isolation", expected);
} else if (Deno.args[0] === "owner-margin") {
  for (const n of [1,2]) {
    const {bot,sent}=offline(723);
    const owner=ownerService({...config,bot,club:club(n),customerBot:721});
    const results=await Promise.all([owner.tick(),owner.tick()]);
    if (!results.includes("accepted") || !results.includes("empty") ||
      await owner.tick()!=="empty" || sent.length!==1 || sent[0].chat!==86+n) {
      throw Error("unexpected margin delivery or replay in club "+n);
    }
    const text=sent[0].text;
    const costs=text.split("\n").filter(line=>line.startsWith("Chi phí AI · "));
    const expected=n===1?"Chi phí AI · Đã đối soát 1/2 lượt · 0,000125 USD · Đang giữ 0,000300 USD":
      "Chi phí AI · Chưa ghi nhận lượt gọi";
    if(costs.length!==1 || costs[0]!==expected || text.indexOf(expected)>text.indexOf("Lượt đăng ký tạo trong ngày") ||
      /0,000(211|336|899) USD/.test(text)) throw Error("wrong frozen model costs in club "+n);
    console.log("PASS frozen morning model costs before registration details, post-capture settlement excluded",n);
    const conversion="Đăng ký sau phản hồi trong ngày gửi";
    if(n===1 ? !text.includes(conversion+" · 1/2 tài khoản · 50% · 2 lượt, gồm 0 đăng ký lại") : text.includes(conversion))
      throw Error("wrong subsequent registration cohort in club "+n);
    console.log("PASS same-day campaign registrations in private digest",n,n===1?"one account, two bookings":"no responders");
    const daily="F&B toàn CLB trong ngày · Đơn tặng "+(n===1?1:0)+" · Đơn bán dưới giá vốn "+(n===1?1:0);
    if(text.split(daily).length!==2 || !text.includes("Không phân bổ vào giải.") || /TEST gift|TEST below/.test(text))
      throw Error("daily F&B scope "+n);
    console.log("PASS daily F&B club",n,"gift and below cost",n===1?"1 and 1":"0 and 0");
    const required=n===1 ? [
      "Bot tạo · Thu 0 đơn 0 ₫ · Hủy 1 đơn 70.000 ₫ · Trong đó thu kỳ trước 1 đơn 70.000 ₫ · Còn −70.000 ₫",
      "Nhân viên tạo có AI hỗ trợ · Thu 1 đơn 30.000 ₫ · Hủy 0 đơn 0 ₫ · Trong đó thu kỳ trước 0 đơn 0 ₫ · Còn 30.000 ₫",
      "Bot tạo · Giá vốn sau hoàn −10.000 ₫ · Chênh lệch −60.000 ₫",
      "Nhân viên tạo có AI hỗ trợ · Giá vốn sau hoàn 19.000 ₫ · Chênh lệch 11.000 ₫",
      "Hủy đơn chưa xác nhận đã hoàn tiền",
    ] : [
      "Bot tạo · Thu 0 đơn 0 ₫ · Hủy 0 đơn 0 ₫ · Trong đó thu kỳ trước 0 đơn 0 ₫",
      "Nhân viên tạo có AI hỗ trợ · Thu 0 đơn 0 ₫ · Hủy 0 đơn 0 ₫ · Trong đó thu kỳ trước 0 đơn 0 ₫",
      "Bot tạo · Giá vốn sau hoàn 0 ₫ · Chênh lệch 0 ₫",
      "Nhân viên tạo có AI hỗ trợ · Giá vốn sau hoàn 0 ₫ · Chênh lệch 0 ₫",
    ];
    if (text.length>4096 || required.some(line=>text.split(line).length!==2) ||
      (n===2 && /(?:70|60|30|19|11|10)\.000 ₫/.test(text)) ||
      !text.includes("Chưa trừ chi phí AI và vận hành") || !text.includes("club="+club(n)) ||
      !text.endsWith("&supportRevision=1#support-day") ||
      /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text.replace("club="+club(n),""))) {
      throw Error("wrong amounts, identifiers or digest link in club "+n);
    }
    await owner.stop();
    console.log("PASS protected Owner digest club",n,n===1?"prior cancellation -60000 and assisted +11000":"both origins zero",
      "two workers and replay, one send");
  }
} else if (Deno.args[0] === "service-owner") {
  const { bot, sent } = offline(717);
  const owner = ownerService({ ...config, bot, club: club(1), customerBot: 716 });
  if (await owner.tick() !== "accepted" || await owner.tick() !== "empty" ||
    sent.length !== 1 || sent[0].chat !== 87) throw Error("service owner delivery");
  const { text, markup } = sent[0];
  for (const line of [
    "Telegram đã nhận phản hồi CSKH cho 72 tài khoản",
    "CSKH · 1 tài khoản VinPoker · 71 tài khoản Telegram có lượt chưa ghép",
    "Yêu cầu độc lập qua Telegram: 84",
    "CSAT · 3,31/5 · 13 lượt đánh giá theo ngày chấm",
    "AI giải quyết có xác nhận: 12 (14,3%) · Chuyển nhân viên: 18 (21,4%)",
    "Còn mở phía AI: 54 (64,3%) · Chưa phân loại: 0 (0%)",
    "Trong nhóm đã chuyển: Còn mở 15 · Đã đóng 3",
    "Yêu cầu mới còn mở đã xác định: 69 (AI và nhân viên)",
    "Tồn toàn CLB lúc 06:00: 72 · AI 56 · Nhân viên 16 · Cần kiểm tra riêng 1",
    "Chờ nhận: 13 · Đang xử lý: 3",
  ]) if (!text.includes(line)) throw Error("missing service owner line " + line);
  const link = text.split("\n").at(-1)!;
  const fullSurvey = text.includes("Lời mời phản hồi trong ngày: 24 · Trả lời trước 06:00: 18 (75%)") &&
    text.includes("Đã giải quyết: 12 (50%)") && text.includes("Chấm sao theo lời mời trước 06:00 · 12 (50%)") &&
    text.includes("Đánh giá ngoài nhóm lời mời trong ngày: 1");
  const shortSurvey = text.includes("24 lời mời trong ngày · Trước 06:00 · Khách xác nhận đã giải quyết 12 (50%) · Chấm sao 12 (50%)");
  if (fullSurvey === shortSurvey || text.length>4096) throw Error("service invitation cohort");
  if (!link.includes("club=" + club(1) + "&date=") || !link.endsWith("&supportRevision=1#support-day") ||
    /716:|900 TEST|svc-room|chưa đủ điều kiện tính cho AI|supportGroup=case-unknown/.test(text + JSON.stringify(markup))) throw Error("service owner scope");
  const buttons = (markup as {inline_keyboard: {text:string;url:string}[][]}).inline_keyboard.flat();
  const morningPaths:Record<string,string>={};
  for (const [group,count] of [["case-open",54],["case-staff",18],["case-verified",12],["backlog",16],["club-open",72],["club-review",1],["guests",1],["invitations",24]] as const) {
    const matches = buttons.filter(b => b.url === link.replace("#", "&supportGroup=" + group + "#"));
    if (matches.length !== 1 || !matches[0].text.endsWith(" · " + count)) throw Error("service link " + group);
    if(group==="invitations" || group==="guests" || group==="club-open" || group==="club-review"){
      const url=new URL(matches[0].url);
      morningPaths[group]=url.pathname+url.search+url.hash;
    }
  }
  const reopen=buttons.filter(b=>b.url===link.replace("#","&supportGroup=reopen-7#"));
  if(reopen.length!==1 || reopen[0].text!=="Mở lại 7 ngày · 1/2") throw Error("service reopen link");
  const observation=new URL(reopen[0].url);
  morningPaths["reopen-7"]=observation.pathname+observation.search+observation.hash;
  const scores=buttons.filter(b=>b.url===link.replace("#","&supportGroup=ratings#"));
  if(scores.length!==1 || scores[0].text!=="CSAT · 3,31/5 · 13 lượt") throw Error("service rating link");
  const ratings=new URL(scores[0].url);
  morningPaths.ratings=ratings.pathname+ratings.search+ratings.hash;
  console.log("MORNING_PATHS "+JSON.stringify(morningPaths));
  console.log("PASS Owner V1, 69 known open requests, 16 outstanding tickets, 10 revision links and delivery replay");
} else if (Deno.args[0] === "staff-owner") {
  const { bot, sent } = offline(723);
  const owner = ownerService({
    ...config,
    bot,
    club: club(1),
    customerBot: 721,
  });
  if (
    await owner.tick() !== "accepted" || await owner.tick() !== "empty" ||
    sent.length !== 1 || sent[0].chat !== 87
  ) throw Error("staff owner delivery");
  for (
    const line of [
      "Phiếu chuyển nhân viên · Mở mới: 12 · Đã đóng: 10",
      "Chờ nhận: 2 · Đang xử lý: 1",
      "Phiếu AI được khách xác nhận đủ điều kiện đo: 0",
      "Tin nhân viên chưa rõ kết quả: 0",
      "Xem hạn phản hồi hiện tại",
    ]
  ) {
    if (!sent[0].text.includes(line)) {
      throw Error("staff digest missing " + line);
    }
  }
  if (Deno.args.includes("--partial-effort")) {
    const text = sent[0].text;
    if (!text.includes("Tài khoản có tin CSKH xếp hàng: 15") ||
      !text.includes("Telegram đã nhận phản hồi cho 14 tài khoản · Chỉ CSKH 11 · Chỉ tra cứu 2 · Cả hai 1")) {
      throw Error("wrong private and support union");
    }
    if (!text.includes("Tra cứu riêng đã ghi nhận · 2 tài khoản VinPoker · Vé 1 · Món 1 · Hành trình 1")) {
      throw Error("missing linked lookup cohort");
    }
    const emptyFood = " · Thu 0 đơn 0 ₫ · Hủy 0 đơn 0 ₫ · Trong đó thu kỳ trước 0 đơn 0 ₫ · Còn 0 ₫";
    if (!text.includes("Doanh thu F&B theo nguồn tạo đơn\nBot tạo" + emptyFood +
      "\nNhân viên tạo có AI hỗ trợ" + emptyFood) ||
      text.includes("Chưa có số đối soát trong bản tin")) throw Error("missing verified F&B totals");
    console.log("PASS owner message includes both verified zero F&B groups");
    if (!text.includes("Chưa đối chiếu được giá vốn F&B") || text.includes("Giá vốn sau hoàn"))
      throw Error("unavailable V2 food costs shown as verified");
    console.log("PASS missing inventory evidence never becomes a zero margin in the private digest");
    if (!text.includes("Qua bot · Giải bắt đầu trong ngày · 0 khách · 0 đăng ký · 0 khách đã đến"))
      throw Error("missing verified empty tournament cohort");
    console.log("PASS same-revision tournament cohort in private Owner digest");
    if (!text.includes("Tiết kiệm ước tính · Chưa đủ dữ liệu · Đã đo 1/10 phiếu") ||
      !text.includes("Thiếu thời gian xử lý và sửa lại: 8 · Thiếu mẫu thủ công: 1") ||
      !text.includes("Trong 10 phiếu đủ điều kiện: AI 0 · Nhân viên 10") ||
      text.includes("3 phút 50 giây")) throw Error("partial effort extrapolated or omitted");
    console.log("PASS 10 staff cases, one measured, eight missing time, one missing sample, no estimate");
  }
  if (/Detail T|Desk T|721:|722:/.test(sent[0].text)) {
    throw Error("inbox content leaked");
  }
  const prefix = "https://vinpoker.vercel.app/club/admin/daily-digest?";
  const links = sent[0].text.split("\n").filter((line) =>
    line.startsWith(prefix)
  );
  if (links.length !== 1) throw Error("missing or duplicate owner link");
  const link = new URL(links[0]);
  if (
    link.searchParams.get("club") !== club(1) ||
    !/^\d{4}-\d\d-\d\d$/.test(link.searchParams.get("date") ?? "") ||
    link.searchParams.get("supportRevision") !== "1" ||
    link.hash !== "#support-day" ||
    [...link.searchParams.keys()].length !== 3
  ) throw Error("wrong report link scope");
  const markup = sent[0].markup as { inline_keyboard: { text: string; url: string }[][] };
  const buttons = markup.inline_keyboard.flat();
  for (const [group, label] of [["case-staff", "Chuyển nhân viên · 12"], ["backlog", "Phiếu còn mở · 3"]]) {
    const matches = buttons.filter(button => button.text === label);
    const expected = new URL(link);
    expected.searchParams.set("supportGroup", group);
    if (matches.length !== 1 || matches[0].url !== expected.href) throw Error("wrong shortcut " + group);
    const actual = new URL(matches[0].url);
    console.log("STAFF_PATH " + group + " " + actual.pathname + actual.search + actual.hash);
  }
  if (Deno.args.includes("--partial-effort")) {
    const reached = buttons.filter(button => button.text === "Đã phục vụ · 14 tài khoản Telegram");
    const expected = new URL(link);
    expected.searchParams.set("supportGroup","served");
    if (reached.length !== 1 || reached[0].url !== expected.href) throw Error("wrong served cohort");
    const actual = new URL(reached[0].url);
    console.log("SERVED_PATH " + actual.pathname + actual.search + actual.hash);
    const lookups = buttons.filter(button=>button.text==="Tra cứu riêng · 3 lượt");
    expected.searchParams.set("supportGroup","lookups");
    if (lookups.length!==1 || lookups[0].url!==expected.href) throw Error("lookup source shortcut");
    const lookupLink = new URL(lookups[0].url);
    console.log("LOOKUP_PATH " + lookupLink.pathname + lookupLink.search + lookupLink.hash);
    const work = buttons.filter(button=>button.text==="Thiếu số đo · 9/10 phiếu");
    expected.searchParams.set("supportGroup","work");
    if (work.length!==1 || work[0].url!==expected.href) throw Error("partial effort shortcut");
    const receipt = new URL(work[0].url);
    console.log("WORK_PATH " + receipt.pathname + receipt.search + receipt.hash);
  }
  console.log("FIXTURE_PATH " + link.pathname + link.search + link.hash);
  console.log(
    "PASS owner delivery once with 12 new, 10 closed, 2 waiting including carryover, 1 assigned",
  );
} else throw Error("unknown fixture phase");
