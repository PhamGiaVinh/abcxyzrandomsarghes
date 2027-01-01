import { containsTicketMaterial, paymentButtons, ticketPayment } from "./ticket.ts";

Deno.test("ticket payment only states amounts and waivers with explicit collection evidence", () => {
  const confirmed = { registration: "confirmed", payment: "confirmed", collection: "matched",
    received: "1100000", remaining: null, seat: "current", seatNumber: 6, tableNumber: 8 };
  for (const received of [null, "0"]) {
    const result = ticketPayment("vi", { ...confirmed, received, collection: "no_charge" });
    if (!result.startsWith("Không thu phí.") || !result.includes("Ghế 6")) throw Error("waiver");
  }
  for (const patch of [{ collection: "no_charge" }, { collection: "review" }, { received: "0" },
    { received: null }, { remaining: "10" }, { received: "-10" }, { collection: undefined }]) {
    const result = ticketPayment("vi", { ...confirmed, ...patch });
    if (!result.includes("thu ngân") || /Đã nhận|Không thu phí/.test(result)) throw Error("collection mismatch");
  }
  const result = ticketPayment("vi", { ...confirmed, refund: "paid", collection: "refunded", payment: "refunded" });
  if (result !== "Đã hoàn tiền.") throw Error("stale paid amount");
});

Deno.test("payment buttons exclude unavailable and conflicting receipt identifiers", () => {
  const receipt = "/ticket VINREG12345678\n/food " + crypto.randomUUID();
  if (paymentButtons(receipt, "vi", false, false) ||
    paymentButtons(receipt + "\n/ticket REENTRY-12345678\n/food " + crypto.randomUUID(), "vi", true, true) ||
    paymentButtons(receipt, "vi", true, false)?.inline_keyboard[0].length !== 1 ||
    paymentButtons(receipt, "vi", false, true)?.inline_keyboard[0].length !== 1) throw Error("payment scope");
});

const personalSeats = [
  "Cho mình hỏi mình ngồi ghế số mấy ạ?", "Which seat am I in?",
  "请问我坐哪一桌？", "제 좌석 번호는 몇 번인가요?", "私の席は何番ですか？", "ผมนั่งโต๊ะไหนครับ",
];

for (const [index, locale] of ["vi","en","zh-CN","ko","ja","th"].entries()) {
  Deno.test("repeat ticket lookup follows a move without replaying registration " + locale, async () => {
    const bot = new Bot("fixture", {botInfo:{id:12,is_bot:true,first_name:"Fixture",username:"fixture_bot",
      can_join_groups:false,can_read_all_group_messages:false,supports_inline_queries:false,
      can_connect_to_business:false,has_main_web_app:false}});
    const now = 1800000000, chat = {id:81,type:"private"}, from = {id:81,is_bot:false,language_code:locale};
    const ref = index % 2 ? "REENTRY-12345678" : "VINREG12345678";
    let live = true, linked = true, waiting = true, reads = 0, metrics = 0, update = 0;
    const replies: {text:string;reply_markup?:{inline_keyboard:{text:string;callback_data:string}[][]}}[] = [];
    bot.api.config.use((_prev,method,payload) => {
      if (method === "answerCallbackQuery") return Promise.resolve({ok:true,result:true}) as never;
      if (method !== "sendMessage" || !("protect_content" in payload) || !payload.protect_content ||
        !("disable_notification" in payload) || !payload.disable_notification || !("chat_id" in payload) || payload.chat_id !== 81) throw Error("private delivery");
      replies.push(JSON.parse(JSON.stringify(payload)));
      return Promise.resolve({ok:true,result:{chat,message_id:100+update}}) as never;
    });
    const handle=createServerWebhook({bot,clubId:"A",secret:"fixture",ticketEnabled:()=>live,
      now:()=>now*1000,lookupMetricsEnabled:()=>true},(path,init)=>{
      const b=JSON.parse(String(init.body));
      if (path.endsWith("assistant_lookup_accepted")) {
        if (b.p_kind!=="ticket" || b.p_update!==update || b.p_message!==100+update) throw Error("receipt");
        metrics++;
        return Promise.resolve(Response.json(true));
      }
      if (!path.endsWith("assistant_ticket") || b.p_reference!==ref || b.p_chat!==81 ||
        b.p_club!=="A" || b.p_bot!==12 || b.p_sent!==now) throw Error("unexpected operation");
      reads++;
      return Promise.resolve(Response.json(!linked ? null : waiting ?
        {registration:"pending",payment:"paid_waiting_seat",collection:"matched",received:"1000000",remaining:"0",seat:"waiting"} :
        {registration:"confirmed",payment:"confirmed",collection:"matched",received:"1000000",remaining:null,
          seat:"current",tableNumber:13,seatNumber:reads-1}));
    });
    const send=async (data:object)=>{
      const res=await handle(new Request("http://localhost",{method:"POST",
        headers:{"X-Telegram-Bot-Api-Secret-Token":"fixture"},body:JSON.stringify({update_id:++update,...data})}));
      if (!res.ok) throw Error("update");
    };
    const message={chat,from,date:now,message_id:200};
    await send({message:{...message,text:"/ticket "+ref}});
    const parent=(i:number)=>({...replies[i],chat,from:bot.botInfo,message_id:101+i,date:now,has_protected_content:true});
    const buttons=parent(0).reply_markup?.inline_keyboard.flat();
    if (!buttons || buttons.length!==2 || buttons.some(b=>b.callback_data.length>64 || b.text.includes(ref))) throw Error("missing actions");
    const tap=(i:number,patch:object={})=>send({callback_query:{id:"check",from,
      message:{...parent(0),...patch},data:buttons[i].callback_data}});
    const question = ["Đã thanh toán chưa?", "Have I paid?", "我付款了吗？", "결제가 완료됐나요?",
      "支払いは完了していますか？", "ชำระเงินแล้วหรือยัง"][index];
    await tap(1);
    await send({message:{...message,text:question + " " + ref}});
    await send({message:{...message,text:question,reply_to_message:parent(0)}});
    if (replies[0].text.includes("VND") || replies.length !== 4 || Number(metrics) !== 4 ||
      !replies[1].text.endsWith("\n" + replies[0].text) ||
      replies[1].text.split("1,000,000 VND").length !== 2 ||
      replies[2].text !== replies[1].text || replies[3].text !== replies[1].text) throw Error("paid waiting amount");
    waiting = false;
    await tap(0);
    await tap(1);
    await send({message:{...message,text:personalSeats[index],reply_to_message:parent(5)}});
    if (!replies[4].text.includes("13") || !replies[4].text.includes("4") || replies[4].text.includes("VND") ||
      !replies[5].text.includes("1,000,000 VND") || !replies[5].text.includes("5") ||
      !replies[6].text.includes("6") || replies[6].text.includes("VND") || metrics!==7) throw Error("stale result");
    await tap(0,{date:now-121});
    if (Number(replies.length)!==8 || /13|VND|VINREG|REENTRY/.test(replies[7].text) || reads!==7) throw Error("old action");
    for (const patch of [{has_protected_content:false},{chat:{...chat,id:82}},{from:{...bot.botInfo,id:13}},
      {forward_origin:{type:"user"}},{reply_markup:{inline_keyboard:[[buttons[0],buttons[0]]]}}]) await tap(0,patch);
    live=false;
    await tap(1);
    live=true;
    linked=false;
    await tap(0);
    if (Number(reads)!==8 || Number(replies.length)!==9 || replies[8].reply_markup ||
      /13|VND/.test(replies[8].text) || metrics!==7) throw Error("scope or receipt");
  });
}

Deno.test("public reentry questions remain eligible for support", () => {
  for (const question of ["Reentry 2 times?", "Reentry 2026", "Re-entry fees?"]) {
    if (containsTicketMaterial(question)) throw Error("public question blocked");
  }
});

import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("private ticket uses server evidence only", async () => {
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
  const sent: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (
      method !== "sendMessage" || !("text" in payload) ||
      !("protect_content" in payload) || !payload.protect_content
    ) throw Error("privacy");
    sent.push(String(payload.text));
    return Promise.resolve({ ok: true, result: { message_id: 1 } }) as never;
  });
  let failure = "";
  let collection: Record<string, unknown> = {collection:"matched", received:"1100000", remaining:null};
  let calls = 0;
  const handle = createServerWebhook(
    { bot, clubId: "A", secret: "local", ticketEnabled: () => true },
    (path, init) => {
      const b = JSON.parse(String(init.body));
      if (path.endsWith("assistant_route_inbound")) {
        if (b.p_text !== "Tôi ngồi bàn nào?" || JSON.stringify(b).includes("VINREG")) {
          throw Error("unexpected ticket context in support routing");
        }
        return Promise.resolve(Response.json(false));
      }
      if (
        !path.endsWith("assistant_ticket") || b.p_club !== "A" ||
        b.p_bot !== 12 || b.p_chat !== 81 ||
        b.p_reference !==
          (calls === 1 ? "REENTRY-12345678" : "VINREG12345678") ||
        b.p_sent !== 123
      ) throw Error("scope");
      if (failure === "timeout") {
        if (!init.signal) return Promise.resolve(Response.json(null));
        return new Promise<Response>((_, reject) => {
          init.signal!.addEventListener("abort", () => reject(Error("timeout")), { once: true });
        });
      }
      if (failure === "offline") throw Error("transport unavailable");
      if (failure === "unavailable") return Promise.resolve(new Response(null, { status: 503 }));
      if (failure === "invalid") return Promise.resolve(new Response("{"));
      calls++;
      return Promise.resolve(Response.json(
        calls === 1
          ? {
            registration: "pending",
            payment: "paid_waiting_seat",
            collection: "matched", received: "1000000", remaining: "0",
            seat: "waiting",
            seatNumber: 8,
            tableNumber: 9,
          }
          : calls === 2 || calls > 3
          ? {
            registration: "confirmed",
            payment: "confirmed",
            ...collection,
            seat: "current",
            seatNumber: 8,
            tableNumber: 9,
          }
          : null,
      ));
    },
  );
  for (
    const [i, text] of [
      "/ticket vinreg12345678",
      "REENTRY-12345678",
      "/ticket VINREG12345678",
      "/ticket ???",
      "Tôi ngồi bàn nào, ghế nào? vinreg12345678",
      "VINREG12345678 đã thanh toán chưa?",
      "Where is my seat? VINREG12345678",
      "VINREG12345678我的座位在哪里？",
      "VINREG12345678の座席はどこですか？",
      "VINREG12345678 제 좌석은 어디인가요?",
      "ที่นั่งของฉันอยู่ที่ไหน VINREG12345678",
      "Hủy vé VINREG12345678",
      "VINREG12345678 VINREG87654321",
      "Where is my seat? VINREG123456789",
      "Please refund VINREG12345678",
    ].entries()
  ) {
    const res = await handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
        body: JSON.stringify({
          update_id: i,
          message: {
            chat: { id: 81, type: "private" },
            from: { id: 81, is_bot: false, language_code: ({ 6: "en", 7: "zh-CN", 8: "ja", 9: "ko", 10: "th" } as Record<number, string>)[i] ?? "vi" },
            text,
            date: 123,
          },
        }),
      }),
    );
    if (!res.ok) throw Error("routing");
  }
  if (
    calls !== 10 || sent.length !== 15 || !sent[0].includes("đủ") ||
    sent[0].includes("8") || !sent[1].includes("9") || !sent[1].includes("8") ||
    sent[2].includes("8") || sent.slice(4, 11).some((s) => !s.includes("8") || !s.includes("9")) ||
    sent.slice(11).some((s) => s.includes("Ghế 8"))
  ) throw Error("unsafe answer");

  const receipt = {
    message_id: 10, chat: { id: 81, type: "private" },
    from: { id: 12, is_bot: true }, has_protected_content: true,
    text: "Đã đăng ký · VINREG12345678\n/ticket VINREG12345678",
  };
  const ask = async (parent?: object, text = "Tôi ngồi bàn nào?", locale = "vi") => {
    const n = sent.length;
    const res = await handle(new Request("http://localhost", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
      body: JSON.stringify({
        update_id: 100 + n,
        message: {
          message_id: 100 + n, chat: receipt.chat, date: 123,
          from: { id: 81, is_bot: false, language_code: locale },
          text, reply_to_message: parent,
        },
      }),
    }));
    if (!res.ok || sent.length !== n + 1) throw Error("missing ticket guidance");
    return sent[n];
  };
  for (const parent of [
    undefined, { ...receipt, chat: { id: 82, type: "private" } },
    { ...receipt, from: { id: 42, is_bot: true } },
    { ...receipt, forward_origin: { type: "user" } },
    { ...receipt, has_protected_content: false },
    { ...receipt, message_id: 9999 },
    { ...receipt, text: receipt.text + "\n/ticket REENTRY-12345678" },
    { ...receipt, text: receipt.text + "\nREENTRY-123" },
    { ...receipt, text: "VINREG12345678" },
  ]) {
    if (await ask(parent) !== ticketText("vi", undefined)) throw Error("ambiguous ticket");
  }
  for (const malformed of [
    "Tôi ngồi bàn nào? VINREG12345", "REENTRY-1234", "vinreg 12345678",
    "VINREG12 345678", "REENTRY–1234567", "ＶＩＮＲＥＧ１２３４",
    "VIN\u200bREG12345678", "VINREG12345678Check my seat",
  ]) {
    if (await ask(receipt, malformed) !== ticketText("vi", undefined)) {
      throw Error("malformed code should not fall back to the parent ticket");
    }
  }
  if (Number(calls) !== 10) throw Error("unexpected lookup");
  for (const question of ["Tôi ngồi bàn nào?", "Have I paid?", "我的座位在哪里？",
    "座席はどこですか？", "제 좌석은 어디인가요?", "ที่นั่งของฉันอยู่ที่ไหน"]) {
    if (!(await ask(receipt, question)).includes("Ghế 8")) throw Error(question);
  }
  for (const question of ["Tôi ngồi bàn mấy?", "Which table am I at?", "我在哪一桌？",
    "제 테이블은 몇 번인가요?", "私のテーブルは何番ですか？", "ฉันนั่งโต๊ะไหน", ...personalSeats]) {
    if (!(await ask(receipt, question)).includes("Ghế 8")) throw Error(question);
  }
  if (Number(calls) !== 22 + personalSeats.length) throw Error("receipt lookup count");
  const refundQueries = [
    ["vi", "Cho mình hỏi đã hoàn tiền chưa ạ?", "Chưa xác minh được trạng thái hoàn tiền"],
    ["en", "Has my refund been processed?", "Refund status unverified"],
    ["zh-CN", "请问我退款了吗？", "尚未核实退款状态"],
    ["ja", "返金は完了していますか？", "返金状況を確認できません"],
    ["ko", "환불이 완료됐나요?", "환불 상태를 확인할 수 없습니다"],
    ["th", "คืนเงินแล้วหรือยังครับ", "ยังยืนยันสถานะการคืนเงินไม่ได้"],
  ];
  for (const [locale,question,notice] of refundQueries) {
    for (const direct of [false,true]) {
      const response = direct ? await ask(undefined, question+" VINREG12345678",locale)
        : await ask(receipt,question,locale);
      if (!response.includes(notice) || /[89]/.test(response)) throw Error("refund scope " + locale);
    }
  }
  if (Number(calls) !== 34 + personalSeats.length) throw Error("refund lookup count");
  for (const [locale, question] of [
    ["vi", "Đã thanh toán chưa?"], ["en", "Is my payment confirmed?"],
    ["zh-CN", "查询付款状态"], ["ja", "支払いは完了していますか？"],
    ["ko", "결제가 완료됐나요?"], ["th", "ชำระเงินแล้วหรือยัง"],
  ]) {
    for (const reply of [true, false]) {
      const text = reply ? await ask(receipt, question, locale)
        : await ask(undefined, question + " VINREG12345678", locale);
      if (!text.includes("1,100,000 VND") || !text.includes("8") || !text.includes("9")) {
        throw Error("missing verified collection " + locale);
      }
    }
  }
  if ((await ask(receipt)).includes("VND")) throw Error("seat question disclosed payment");
  collection = {collection:"no_charge", received:"0", remaining:null};
  if (!(await ask(receipt, "Kiem tra thanh toan")).includes("Không thu phí.")) throw Error("waiver");
  collection = {};
  if (!(await ask(receipt, "Have I paid?", "en")).includes("Do not pay again")) throw Error("missing proof");
  failure = "offline";
  for (const locale of ["en", "zh-CN", "ja", "ko", "th"] as const) {
    if (await ask(receipt, "Which seat am I in?", locale) !== ticketUnavailable[locale]) {
      throw Error("wrong outage locale " + locale);
    }
  }
  for (failure of ["timeout", "unavailable", "invalid"]) {
    const answer = await ask(receipt);
    if (answer !== ticketUnavailable.vi) throw Error("stale seat during ticket outage");
  }
  failure = "";
  if (!(await ask(receipt)).includes("Ghế 8")) throw Error("lookup did not recover");
});
import { ticketReference, ticketText, ticketUnavailable } from "./ticket.ts";
Deno.test("six locales distinguish review, refunds, prior entries and current seats", () => {
  for (const locale of ["vi", "en", "ja", "ko", "th", "zh-CN"] as const) {
    const row = {
      registration: "confirmed",
      payment: "confirmed",
      seat: "current",
      tableNumber: 427,
      seatNumber: 6,
    };
    const labels = new Set<string>();
    for (
      const override of [
        { payment: "refunded", collection: "refunded", refund: "paid" },
        { registration: "cancelled" },
        { seat: "review" },
        {
          registration: "pending",
          seat: "waiting",
          payment: "paid_waiting_seat",
          collection: "matched", received: "1000000", remaining: "0",
        },
        { registration: "pending", payment: "partial", seat: "unverified" },
        { registration: "pending", payment: "unverified", seat: "unverified" },
      ]
    ) {
      const label = ticketText(locale, { ...row, ...override });
      if (!label || label.includes("427")) throw Error(locale);
      labels.add(label);
    }
    if (labels.size !== 6 || !ticketText(locale, row).includes("427")) {
      throw Error(locale);
    }
  }
});

Deno.test("collection and seat evidence remain independent in six languages", () => {
  for (const locale of ["vi", "en", "ja", "ko", "th", "zh-CN"] as const) {
    const current = {
      registration: "confirmed",
      payment: "confirmed",
      seat: "current",
      tableNumber: 427,
      seatNumber: 6,
    };
    const review = ticketText(locale, {
      registration: "pending",
      payment: "paid_review",
    });
    for (const collection of ["unverified", "partial", "review"]) {
      const text = ticketText(locale, {
        ...current,
        collection,
        payment: "paid_review",
      });
      if (!text.includes("427") || !text.includes(review)) throw Error(locale);
      const pending = ticketText(locale, {
        registration: "pending",
        payment: "paid_waiting_seat",
        seat: "waiting",
        collection,
      });
      if (pending !== review) throw Error("contradictory collection " + locale);
    }
    for (const collection of ["matched", "no_charge"]) {
      if (
        ticketText(locale, { ...current, collection }) !==
          ticketText(locale, current)
      ) throw Error(locale);
    }
  }
});

Deno.test("T182 partial receipt displays only complete server amounts in six locales", () => {
  const row = {
    registration: "pending",
    payment: "partial",
    collection: "partial",
    seat: "unverified",
    received: "400000",
    remaining: "600000",
  };
  for (const locale of ["vi", "en", "zh-CN", "ja", "ko", "th"] as const) {
    const text = ticketText(locale, row);
    if (!text.includes("400,000 VND") || !text.includes("600,000 VND")) {
      throw Error(locale);
    }
    for (
      const patch of [
        { refund: "pending" },
        { collection: "review" },
        { registration: "confirmed" },
        { seat: "review" },
        { seat: "current" },
        { received: null },
        { remaining: "0" },
        { received: "-1" },
        { remaining: "1e6" },
        { received: "400000.5" },
        { remaining: 600000 },
        { collection: undefined },
        { payment: "refunded" },
        {
          payment: "paid_waiting_seat",
          collection: "matched",
          seat: "waiting",
        },
      ]
    ) {
      if (ticketText(locale, { ...row, ...patch }).includes("VND")) {
        throw Error("stale or invalid balance");
      }
    }
  }
});

Deno.test("status requests accept one re-entry reference without authorizing mutations", () => {
  for (const text of [
    "Em da thanh toan chua? reentry-abcd1234",
    "Check my payment status for REENTRY-ABCD1234",
    "查询报名状态：REENTRY-ABCD1234",
    "REENTRY-ABCD1234の支払いは完了していますか？",
    "결제가 완료됐나요? REENTRY-ABCD1234",
    "ตรวจสอบการลงทะเบียน REENTRY-ABCD1234",
  ]) {
    if (ticketReference(text) !== "REENTRY-ABCD1234") throw Error(text);
  }
  for (const text of [
    "Cancel my seat REENTRY-ABCD1234",
    "Check my seat VINREG12345678 REENTRY-ABCD1234",
    "Đăng ký lại VINREG12345678",
    "Hoàn tiền REENTRY-ABCD1234",
    "Kiểm tra vé VINREG12345678 rồi hủy",
    "Where is my seat? VINREG12345678X",
  ]) {
    if (ticketReference(text)) throw Error(text);
  }
});

Deno.test("T184 waiting requires settled Cashier evidence in every locale", () => {
  const waiting = {
    registration: "pending", payment: "paid_waiting_seat", seat: "waiting",
    collection: "matched", received: "1000000", remaining: "0",
  };
  for (const locale of ["vi", "en", "zh-CN", "ja", "ko", "th"] as const) {
    const review = ticketText(locale, { ...waiting, collection: "review" });
    if (ticketText(locale, waiting) === review) throw Error("valid receipt rejected");
    if (!ticketPayment(locale, { ...waiting, received: "9007199254740993" })
      .includes("9,007,199,254,740,993 VND")) throw Error("rounded amount " + locale);
    for (const patch of [
      { remaining: "600000" }, { remaining: null }, { remaining: 0 },
      { received: "0" }, { received: undefined }, { received: "-1" },
      { collection: undefined }, { seat: "current" },
    ]) {
      if (ticketText(locale, { ...waiting, ...patch }) !== review ||
          ticketPayment(locale, { ...waiting, ...patch }) !== review) {
        throw Error("unverified full payment " + locale);
      }
    }
  }
});

Deno.test("personal seat questions bind only an explicit single registration", () => {
  for (const question of personalSeats) {
    const text = question + " VINREG12345678";
    if (ticketReference(text) !== "VINREG12345678" ||
      ticketReference(text + " REENTRY-ABCD1234") || ticketReference(text + " cancel")) {
      throw Error(question);
    }
  }
});

Deno.test("T183/T216 never present a cancelled re-entry or Floor clearance as a completed refund", () => {
  const stale = { registration: "cancelled", reentry: true, payment: "paid_review",
    collection: "unverified", refund: null, seat: "review", tableNumber: 427,
    seatNumber: 9, received: "400000", remaining: "600000" };
  for (const locale of ["vi", "en", "zh-CN", "ja", "ko", "th"] as const) {
    const label = (patch: Record<string, unknown>) => ticketText(locale, { ...stale, ...patch });
    const review = label({registration:"pending"});
    const paid = label({payment:"refunded",collection:"refunded",refund:"paid"});
    const stages = [label({}), label({reentry:false}), review,
      label({registration:"pending",refund:"requested",collection:"review"}),
      label({registration:"pending",refund:"floor_cleared",collection:"review"}), paid];
    if (new Set(stages).size !== stages.length || stages.some(s => !s || /427|VND/.test(s))) {
      throw Error("independent cancellation and refund states " + locale);
    }
    for (const patch of [
      {refund:"requested",payment:"refunded",collection:"refunded"},
      {refund:"floor_cleared",payment:"refunded",collection:"refunded"},
      {refund:"paid",payment:"paid_review",collection:"review"},
      {refund:"paid",payment:"refunded",collection:"partial"},
      {refund:"paid",payment:"confirmed",collection:"matched",registration:"confirmed",seat:"current"},
    ]) {
      if (label(patch) !== review) throw Error("conflicting refund evidence " + locale);
    }
  }
});

Deno.test("refund questions are read-only and scoped to exactly one receipt", () => {
  for (const status of ["Đã hoàn tiền chưa?", "Mình được hoàn tiền chưa?", "Where is my refund?",
    "Check my refund status", "退款到账了吗？", "返金されましたか？", "환불됐나요?", "คืนเงินหรือยังคะ"]) {
    if (ticketReference(status + " REENTRY-12345678") !== "REENTRY-12345678" ||
      ticketReference(status + " REENTRY-12345678 VINREG12345678")) throw Error(status);
  }
  for (const request of ["Hoàn tiền cho tôi", "Refund my entry", "请给我退款", "返金してください",
    "환불해 주세요", "ขอคืนเงิน", "Đã hoàn tiền chưa? Hủy vé giúp tôi"]) {
    if (ticketReference(request + " VINREG12345678")) throw Error(request);
  }
});

Deno.test("ended flights never advertise a seat for the next day", () => {
  const ended = { registration: "confirmed", collection: "matched", payment: "confirmed",
    seat: "flight_ended", tableNumber: 345, seatNumber: 678 };
  for (const [locale, phrase] of [
    ["vi", "Lượt đấu này đã kết thúc"], ["en", "This flight has ended"],
    ["zh-CN", "本场比赛已结束"], ["ja", "このフライトは終了しました"],
    ["ko", "이번 플라이트는 종료되었습니다"], ["th", "การแข่งขันรอบนี้สิ้นสุดแล้ว"],
  ] as const) {
    const reply = ticketText(locale, ended);
    if (!reply.includes(phrase) || /345|678/.test(reply)) throw Error(locale);
    if (ticketText(locale, ended, true).includes(phrase)) throw Error("refund query");
    const paid = { ...ended, refund: "paid", collection: "refunded", payment: "refunded" };
    if (ticketText(locale, paid) !== ticketText(locale, { ...paid, seat: "review" })) {
      throw Error("refund receipt lost");
    }
  }
});

Deno.test("Final Day seating uses only the separate server proof in all six locales", () => {
  const flight = { registration: "confirmed", payment: "confirmed", collection: "matched",
    seat: "flight_ended", tableNumber: 345, seatNumber: 678 };
  for (const [locale, day] of [
    ["vi", "Final Day"], ["en", "Final Day"], ["zh-CN", "决赛日"],
    ["ja", "最終日"], ["ko", "파이널 데이"], ["th", "วันสุดท้าย"],
  ] as const) {
    const render = (finalDay: unknown) => ticketText(locale, { ...flight, finalDay });
    const baseline = render(null);
    const current = { seat: "current", tableNumber: 23, seatNumber: 7 };
    const waiting = render({ seat: "waiting" });
    const assigned = render(current);
    if (!waiting.includes(day) || /[0-9]/.test(waiting) || waiting === baseline ||
      !assigned.includes(day) || !assigned.includes("23") || !assigned.endsWith(" 7") ||
      /345|678/.test(assigned)) throw Error(locale);
    for (const invalid of [{ ...current, seat: "waiting" }, { ...current, seatNumber: -1 },
      { ...current, tableNumber: "23" }, { seat: "current" }, { ...current, seat: "review" }]) {
      if (render(invalid) !== baseline) throw Error("invalid final proof");
    }
    for (const change of [{ refund: "paid" }, { payment: "paid_review" },
      { registration: "cancelled" }, { collection: "partial" }]) {
      if (ticketText(locale, { ...flight, finalDay: current, ...change }).includes("23")) {
        throw Error("unverified final proof");
      }
    }
  }
});

Deno.test("count only accepted linked lookups and do not resend on a metrics outage", async () => {
  const bot = new Bot("fixture", { botInfo: {
    id: 12, is_bot: true, first_name: "Test", username: "fixture_bot", can_join_groups: false,
    can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false,
    has_main_web_app: false,
  } });
  const writes: unknown[] = [];
  const chat = { id: 81, type: "private" };
  let seq = 0, replies = 0;
  bot.api.config.use(() => {
    replies++;
    return Promise.resolve({ ok: true, result: {
      chat: seq === 2 ? { ...chat, id: 99 } : chat, message_id: seq === 3 ? 0 : 22,
    } }) as never;
  });
  const handle = createServerWebhook({
    bot, clubId: "A", secret: "fixture", ticketEnabled: () => true, menuEnabled: () => true,
    lookupMetricsEnabled: () => seq !== 1,
  }, (path, init) => {
    if (path.endsWith("assistant_lookup_accepted")) {
      writes.push(JSON.parse(String(init.body)));
      throw Error("metrics unavailable");
    }
    if (path.endsWith("assistant_fnb_status")) return Promise.resolve(Response.json({
      status: "shipped", order: crypto.randomUUID(), total: 100,
    }));
    return Promise.resolve(Response.json(seq === 4 ? null : {
      registration: "pending", payment: "unverified", collection: "unverified",
    }));
  });
  for (seq = 1; seq <= 6; seq++) {
    const res = await handle(new Request("http://localhost", {
      method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({ update_id: seq, message: {
        date: 100, message_id: seq, chat, from: { id: 81, is_bot: false },
        text: seq === 6 ? "/food " + crypto.randomUUID() : "/ticket VINREG12345678",
      } }),
    }));
    if (!res.ok) throw Error("lookup receipt failure leaked to webhook");
  }
  const expected = ["ticket","food"].map((p_kind,i) => ({
    p_club: "A", p_bot: 12, p_chat: 81, p_sent: 100, p_update: 5 + i, p_message: 22, p_kind,
  }));
  if (replies !== 6 || JSON.stringify(writes) !== JSON.stringify(expected)) throw Error("private receipt scope");
});
