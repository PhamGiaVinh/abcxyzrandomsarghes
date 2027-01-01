import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
import { mealRecovery } from "./ticket.ts";
for (const [locale, question] of [
  ["vi","Món đã giao chưa?"], ["en","Where is my food?"], ["zh-CN","我的餐在哪里？"],
  ["ja","料理はどこですか？"], ["ko","음식은 어디에 있나요?"], ["th","อาหารอยู่ไหน"],
]) {
  Deno.test("repeat food status follows the original meal after a move " + locale, async () => {
    const bot = new Bot("fixture", { botInfo: { id:12, is_bot:true, first_name:"Fixture", username:"fixture_bot",
      can_join_groups:false, can_read_all_group_messages:false, supports_inline_queries:false,
      can_connect_to_business:false, has_main_web_app:false } });
    const now = 1800000000, chat = { id:81, type:"private" }, from = { id:81, is_bot:false, language_code:locale };
    const quote = crypto.randomUUID(), order = crypto.randomUUID();
    let update = 0, reads = 0, live = true, linked = true;
    let failure: number | "offline" | "contradiction" | undefined;
    const metrics: number[] = [];
    const replies: { text:string; reply_markup?:{inline_keyboard:{text:string;callback_data:string}[][]} }[] = [];
    bot.api.config.use((_prev, method, payload) => {
      if (method === "answerCallbackQuery") return Promise.resolve({ok:true,result:true}) as never;
      if (method !== "sendMessage" || !("protect_content" in payload) || !payload.protect_content ||
        !("disable_notification" in payload) || !payload.disable_notification) throw Error("private receipt");
      replies.push(JSON.parse(JSON.stringify(payload)));
      return Promise.resolve({ok:true,result:{chat,message_id:100+update}}) as never;
    });
    const handle = createServerWebhook({bot, clubId:"A", secret:"fixture", now:()=>now*1000,
      menuEnabled:()=>live, foodOrdersEnabled:()=>false, lookupMetricsEnabled:()=>true}, (path,init)=>{
      const p = JSON.parse(String(init.body));
      if (p.p_club !== "A" || p.p_bot !== 12 || p.p_chat !== 81) throw Error("wrong scope");
      if (path.endsWith("assistant_lookup_accepted")) {
        if (p.p_kind !== "food" || p.p_sent !== now || p.p_message !== 100+update) throw Error("wrong receipt");
        metrics.push(p.p_update);
        return Promise.resolve(Response.json(true));
      }
      if (!path.endsWith("assistant_fnb_status") || p.p_quote !== quote) throw Error("unexpected operation");
      reads++;
      if (failure==="offline") return Promise.reject(Error("connection lost"));
      if (failure==="contradiction") return Promise.resolve(Response.json({status:"quote_cancelled",order,total:40000}));
      if (failure) return Promise.resolve(new Response(null,{status:failure}));
      return Promise.resolve(Response.json(!linked ? null : {order,total:40000,status:reads===1?"pending":"paid",
        destination:reads===1?"current":"review",tableNumber:37,seatNumber:14}));
    });
    const send = async (data:object)=>{
      const res = await handle(new Request("http://localhost",{method:"POST",
        headers:{"X-Telegram-Bot-Api-Secret-Token":"fixture"},body:JSON.stringify({update_id:++update,...data})}));
      if (!res.ok) throw Error("update");
    };
    const message = {chat,from,date:now,message_id:300};
    await send({message:{...message,text:"/food "+quote}});
    const parent = (i:number)=>({...replies[i],chat,from:bot.botInfo,message_id:101+i,date:now-600,has_protected_content:true});
    const button = parent(0).reply_markup?.inline_keyboard[0][0];
    if (!button || !button.text || button.callback_data.length>64 || !replies[0].text.includes("37") ||
      replies[0].text.includes(quote)) throw Error("missing meal action");
    const tap = (patch:object={})=>send({callback_query:{id:"check",from,
      message:{...parent(0),...patch},data:button.callback_data}});
    await tap();
    await send({message:{...message,text:question,reply_to_message:parent(1)}});
    if (replies.length!==3 || replies.slice(1).some(r=>!r.text.includes(order) || !r.text.includes("40,000 VND") ||
      r.text.replace(order,"").includes("37") || !r.reply_markup)) throw Error("stale meal");
    await tap({has_protected_content:false});
    live = false;
    await tap();
    live = true;
    linked = false;
    await tap();
    if (reads!==4 || metrics.join()!=="1,2,3" || Number(replies.length)!==4 ||
      replies[3].text.includes(order) || replies[3].reply_markup) throw Error("food lookup after stop or unlink");
    linked=true;
    failure=408;
    await send({message:{...message,text:"/food "+quote}});
    let source=parent(replies.length-1);
    if (source.reply_markup?.inline_keyboard[0][0].callback_data!==button.callback_data) throw Error("command retry");
    const warning=mealRecovery[locale as keyof typeof mealRecovery];
    for (failure of ["offline",503,429] as const) {
      await tap(source);
      source=parent(replies.length-1);
      if (source.text!==warning || source.reply_markup?.inline_keyboard.flat().length!==1 ||
        source.reply_markup.inline_keyboard[0][0].callback_data!==button.callback_data ||
        metrics.join()!=="1,2,3") throw Error("missing read-only retry");
    }
    failure=undefined;
    await tap(source);
    const accepted="1,2,3,"+update;
    if (!replies.at(-1)?.text.includes(order) || metrics.join()!==accepted) throw Error("retry receipt");
    for (failure of [403,404,"contradiction"] as const) {
      await tap(source);
      if (replies.at(-1)?.text!==replies[3].text || replies.at(-1)?.reply_markup ||
        metrics.join()!==accepted) throw Error("invalid status must not imply cancellation or offer retry");
    }
  });
}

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
          : calls===3 ? {tableNumber:7,seatNumber:4,items:[]} : null,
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
  await send(5);
  if (!replies[2].includes("chưa có món") || replies[2].includes("Ghế")) throw Error("empty menu");
});
Deno.test("food cart validates quote and private confirmation, retry after lost response", async () => {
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
  const item = crypto.randomUUID(),
    id = crypto.randomUUID(),
    order = crypto.randomUUID();
  let update = 0, text = "", bad = true, lost = true;
  let rows: { callback_data: string }[][] = [];
  const calls: string[] = [];
  let deleted = false;
  const recovered: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    const p = JSON.parse(JSON.stringify(payload));
    if (deleted && method === "editMessageText") {
      return Promise.resolve({ok:false, error_code:400, description:"Bad Request: message to edit not found"}) as never;
    }
    if (deleted && method === "sendMessage") {
      if (!p.protect_content || !p.disable_notification || p.reply_markup) throw Error("unsafe recovery");
      recovered.push(p.text);
    }
    if (p.reply_markup) rows = p.reply_markup.inline_keyboard;
    if (p.text) text = p.text;
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  let active = true, stop = false, stopOnRead = false, offline = false;
  let receipt: Record<string, unknown> | null = null;
  const handle = createServerWebhook({
    bot,
    clubId: "a",
    secret: "fixture",
    menuEnabled: () => true,
    foodOrdersEnabled: () => active,
  }, (path, init) => {
    const p = JSON.parse(String(init.body)), op = path.split("_").at(-1)!;
    calls.push(op);
    if (p.p_chat !== 81 || p.p_bot !== 12 || p.p_club !== "a") {
      throw Error("scope");
    }
    if (op === "menu") {
      return Promise.resolve(
        Response.json({
          tableNumber: 7,
          seatNumber: 4,
          items: [{ id: item, name: "Tea", price: 20000 }],
        }),
      );
    }
    if (
      op === "quote" && p.p_lines.length === 1 && p.p_lines[0].qty === 2 &&
      p.p_lines[0].menu_item_id === item && p.p_request === 10
    ) {
      return Promise.resolve(Response.json({
        id,
        tableNumber: 7,
        seatNumber: 4,
        method: "cash",
        currency: "VND",
        total: bad ? 1 : 40000,
        expires: new Date(Date.now() + 60000).toISOString(),
        lines: [{ name: "Tea", price: 20000, menu_item_id: item, qty: 2 }],
      }));
    }
    if (op === "status" && p.p_quote === id) {
      if (stopOnRead) active = false;
      if (offline) return Promise.reject(Error("lost status"));
      return Promise.resolve(Response.json(receipt));
    }
    if (op === "confirm" && p.p_quote === id) {
      if (stop) active = false;
      if (lost) return Promise.reject(Error("lost"));
      return Promise.resolve(
        Response.json({ order, quote: id, method: "cash", total: 40000 }),
      );
    }
    throw Error("unexpected");
  });
  const send = (data: object) =>
    handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({ update_id: ++update, ...data }),
      }),
    );
  let originalQuote = "";
  const click = (i: number, j: number, actor = from) =>
    send({
      callback_query: {
        id: "q",
        from: actor,
        data: rows[i][j].callback_data,
        message: {
          from: { id: 12, is_bot: true },
          message_id: 10, text: originalQuote || text,
          chat,
          date,
          reply_markup: { inline_keyboard: rows },
        },
      },
    });
  await send({
    message: { from, chat, date, message_id: 9, text: "/menu VINREG12345678" },
  });
  await click(0, 1);
  await click(0, 1);
  await click(1, 0);
  if (rows.length !== 2 || !text.includes("Hỏi nhân viên")) {
    throw Error("bad quote");
  }
  bad = false;
  await click(1, 0);
  if (!text.includes("40,000 VND") || !text.includes("Ghế 4")) {
    throw Error("preview");
  }
  originalQuote = text;
  await click(0, 0, { ...from, id: 82 });
  await click(0, 0);
  if (text.includes(order) || !text.includes("Hỏi nhân viên")) {
    throw Error("lost");
  }
  if (text.includes(id)) throw Error("unverified food identifier");
  const keyboard = rows;
  const expired = new Set<string>(), unplaced = new Set<string>();
  for (const language_code of ["vi","en","zh-CN","ja","ko","th"]) {
    for (const status of ["quote_expired","quoted"]) {
      receipt = {status};
      rows = keyboard;
      await click(0,0,{...from,language_code});
      if (text.includes("40,000") || text.includes(id) || !text.includes("/menu") ||
        calls.slice(-2).join()!=="confirm,status") throw Error("quote guidance");
      (status==="quoted"?unplaced:expired).add(text);
    }
  }
  if (new Set([...expired,...unplaced]).size!==12) throw Error("quote translations");
  rows = keyboard;
  receipt = { status: "pending", order, total: 40000, destination: "current", tableNumber: 7, seatNumber: 4 };
  await click(0, 0);
  if (!text.includes(order) || !text.includes("Đang chờ thanh toán") || !text.includes("Ghế 4") ||
      rows.length || calls.slice(-2).join() !== "confirm,status") throw Error("lost response not reconciled");
  rows = keyboard;
  lost = false;
  stop = true;
  const before = text;
  await click(0, 0);
  if (active || text !== before) throw Error("food sent after disable");
  active = true;
  stop = false;
  const paid = { ...receipt, status: "paid", destination: "review" };
  for (const patch of [{ order: crypto.randomUUID() }, { total: 90000 }, { status: "quoted" }]) {
    receipt = { ...paid, ...patch };
    await click(0, 0);
    if (text.includes(order) || !text.includes("Hỏi nhân viên") || !text.includes("/food " + id)) {
      throw Error("mismatched receipt");
    }
  }
  receipt = paid;
  stopOnRead = true;
  const beforeStop = text;
  await click(0, 0);
  if (active || text !== beforeStop) throw Error("reply after lookup disabled");
  active = true;
  stopOnRead = false;
  await click(0, 0);
  if (
    !text.includes(order) ||
    !text.includes("Đã thanh toán") || /Ghế|Bàn/.test(text) ||
    !text.includes("Liên hệ nhân viên") || !text.endsWith("/food " + id) ||
    calls.join() !== "menu,quote,quote" + ",confirm,status".repeat(14) + ",confirm" + ",confirm,status".repeat(5)
  ) throw Error("confirm");
  rows = keyboard;
  deleted = true;
  const offset = calls.length;
  if ((await click(0, 0)).status !== 204 || recovered.join() !== "/food " + id ||
    calls.slice(offset).join() !== "confirm,status") throw Error("lost meal receipt");
  deleted = false;
  lost = true;
  const warnings = new Set<string>();
  for (const language_code of ["vi","en","zh-CN","ja","ko","th"]) {
    const actor = {...from,language_code}, start = calls.length;
    rows = keyboard;
    offline = true;
    await click(0,0,actor);
    offline = false;
    const data = rows[0]?.[0]?.callback_data;
    if (rows.flat().length !== 1 || data !== "vp_meal:"+id || text.includes(id) || text.includes(order) ||
      text.includes("VND")) throw Error("missing read-only meal recovery");
    warnings.add(text);
    const warning = { chat, date, from:bot.botInfo, message_id:35, has_protected_content:true,
      text, reply_markup:{inline_keyboard:rows} };
    const tap = (source:string)=>send({callback_query:{id:"meal",from:actor,data,message:{...warning,text:source}}});
    await tap(warning.text+" changed");
    await tap(warning.text);
    if (!text.includes(order) || !text.includes("40,000 VND") || calls.slice(start).join()!=="confirm,status,status")
      throw Error("recovery must only read original meal");
  }
  if (warnings.size!==6) throw Error("meal recovery translations");
  lost = false;
  for (const status of ["shipped", "cancelled", "expired"]) {
    receipt = { ...paid, status };
    for (const language_code of ["vi", "en", "ja", "ko", "th", "zh-CN"] as const) {
      rows = keyboard;
      await click(0, 0, { ...from, language_code });
      if (text !== foodStatus(receipt, language_code) + "\n/food " + id) throw Error("stale " + status);
    }
  }
});
import { foodStatus } from "./menu.ts";
Deno.test("receipt omits stale seats for moved guests and closed orders", () => {
  const v = {
    order: crypto.randomUUID(),
    total: 40000,
    status: "pending",
    destination: "current",
    tableNumber: 7,
    seatNumber: 4,
  };
  for (const code of ["vi", "en", "ko", "ja", "th", "zh-CN"] as const) {
    if (!foodStatus(v, code).endsWith(" 4")) throw Error("current");
    for (
      const patch of [{ destination: "review" }, { status: "shipped" }, {
        status: "cancelled",
      }, { status: "expired" }]
    ) {
      if (foodStatus({ ...v, ...patch }, code).endsWith(" 4")) {
        throw Error("old seat");
      }
    }
  }
});
