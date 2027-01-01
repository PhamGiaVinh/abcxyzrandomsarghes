import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("book private menu, quote integrity, lost confirmation and read recovery", async () => {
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
  const id = crypto.randomUUID(),
    slots = ["room", "ride"].map((kind, i) => ({
      kind,
      label: kind,
      id: crypto.randomUUID(),
      price: i + 1,
      start: date + 86400,
    }));
  const orders = slots.map((s) => ({
    ...s,
    id: crypto.randomUUID(),
    resource: crypto.randomUUID(),
    slots: [s],
    status: s.kind === "room" ? "CONFIRMED" : "NEEDS_REVIEW",
  }));
  let stop = false, linked = true, recovered = false;
  let afterLoss: unknown, confirmation: unknown;
  let options: unknown = slots;
  let scope: unknown = "standalone";
  const expires = new Date(Date.now() + 60000).toISOString();
  let enabled = false,
    bad = true,
    update = 1,
    markup = { inline_keyboard: [] as { callback_data: string }[][] },
    text = "";
  const calls: string[] = [];
  const pages: string[] = [];
  let betweenPages:(()=>void)|undefined;
  let refreshFailure=false, denied=false;
  let acceptedPages=0;
  let testPages=false;
  let editFailure = "";
  const recovery: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    const p = JSON.parse(JSON.stringify(payload));
    if (editFailure && method === "editMessageText") {
      return Promise.resolve({ ok: false, error_code: 400, description: "Bad Request: " + editFailure }) as never;
    }
    if (editFailure && method === "sendMessage") {
      if (!p.protect_content || !p.disable_notification || p.reply_markup) throw Error("unsafe recovery");
      recovery.push(p.text);
    }
    if (method === "sendMessage" && p.protect_content && p.disable_notification) pages.push(p.text);
    if (testPages && method==="sendMessage") {
      if (pages.length===1) betweenPages?.();
      return Promise.resolve({ok:true,result:{chat,message_id:pages.length+700}}) as never;
    }
    if (p.reply_markup) markup = p.reply_markup;
    if (p.text) text = p.text;
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  let zone = "Asia/Ho_Chi_Minh";
  const handle = createServerWebhook({
    serviceZone: async () => zone,
    bot,
    secret: "fixture",
    clubId: "A",
    lookupMetricsEnabled: () => testPages,
    journeyEnabled: () => enabled,
    bundleEnabled: () => enabled,
  }, (path, init) => {
    const b = JSON.parse(String(init.body)), op = path.split("_").at(-1)!;
    if (b.p_bot !== 12 || b.p_chat !== 81 || b.p_club !== "A") {
      throw Error("scope");
    }
    if(op==="accepted" && b.p_kind==="journey"){
      if(b.p_message!==702) throw Error("early receipt");
      acceptedPages++;
      return Promise.resolve(Response.json(true));
    }
    calls.push(op);
    if (op === "options") return Promise.resolve(Response.json(options));
    if (
      op === "quote" && b.p_request === 10 &&
      b.p_slots.join() === slots.map((s) => s.id).join()
    ) {
      return Promise.resolve(
        Response.json({
          id,
          orders,
          currency: "VND",
          status: "AWAITING_CONFIRMATION",
          expires,
          total: bad ? 4 : 3,
        }),
      );
    }
    if ((op === "confirm" || op === "cancel") && b.p_journey === id) {
      if (confirmation) return Promise.resolve(Response.json(confirmation));
      if (stop) enabled = false;
      if (afterLoss) recovered = true;
      return Promise.reject(Error("lost"));
    }
    if (op === "status" && b.p_journey === id) {
      if (refreshFailure) return Promise.reject(Error("TEST interrupted read"));
      if (denied) return Promise.resolve(new Response(null, { status: 403 }));
      if (!linked) return Promise.resolve(Response.json(null));
      if (recovered && afterLoss) return Promise.resolve(Response.json(afterLoss));
      if (!recovered) return Promise.resolve(Response.json({
        id, orders, currency: "VND", status: "AWAITING_CONFIRMATION", expires, total: 3, scope,
      }));
      return Promise.resolve(
        Response.json({
          id,
          orders,
          currency: "VND",
          status: "PARTIALLY_CONFIRMED",
          confirmed_total: 1,
        }),
      );
    }
    throw Error("unexpected request");
  });
  const send = (data: object) =>
    handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({ update_id: update++, ...data }),
      }),
    );
  const message = { from, chat, date, message_id: 9, text: "/book" };
  const click = (i: number, actor = from, shown = text) =>
    send({
      callback_query: {
        from: actor,
        id: "q",
        data: markup.inline_keyboard[i][0].callback_data,
        message: {
          ...message,
          message_id: 10, text: shown,
          from: { id: 12, is_bot: true },
          reply_markup: markup,
        },
      },
    });
  await send({ message });
  enabled = true;
  await send({ message: { ...message, chat: { ...chat, type: "group" } } });
  await send({ message });
  if (!text.includes("GMT+07:00")) throw Error("missing local menu time");
  await click(2);
  if (!text.includes("Chọn ít nhất") || calls.join()!=="options") throw Error("empty selection guidance");
  await click(0);
  await click(1);
  await click(2);
  if (markup.inline_keyboard.length !== 3 || calls.join() !== "options,quote") {
    throw Error("invalid total");
  }
  bad = false;
  await click(2);
  if (!text.includes("3 VND") || !text.includes(id)) throw Error("preview");
  await click(0, { ...from, id: 82 });
  const quote = text, originalButtons = markup;
  if (quote.split("GMT+07:00").length !== 4) throw Error("room, ride or expiry in wrong zone");
  zone = "Asia/Tokyo";
  await click(0, from, quote);
  if (calls.includes("confirm") || text !== "/journey " + id) throw Error("changed zone");
  zone = "Asia/Ho_Chi_Minh";
  await click(0, from, quote.replace("3 VND", "4 VND"));
  await click(1, from, quote.replace("3 VND", "4 VND"));
  if (calls.includes("cancel") || text !== "/journey " + id) throw Error("changed cancellation");
  linked = false;
  await click(0, from, quote);
  if (calls.includes("confirm") || text.includes(id) || text.includes("VND")) throw Error("unverified confirmation");
  linked = true;
  text = quote;
  stop = true;
  const before = text;
  await click(0);
  if (enabled || text !== before) throw Error("booking sent after disable");
  enabled = true;
  stop = false;
  await click(0);
  if (!String(text).endsWith("/journey " + id) || !text.includes("Không đặt lại") ||
    markup.inline_keyboard[0]?.[0]?.callback_data !== "jb_read:" + id) throw Error("recovery");
  markup = originalButtons;
  const past = calls.join();
  if (past !== "options,quote,quote,status,status,status,status,status,confirm,status,confirm,status") throw Error("unexpected pre-recovery writes");
  await send({ message: { ...message, text: "/journey" } });
  if (!text || text.includes(id) || calls.join() !== past) throw Error("missing ID");
  scope = "bundle";
  const preBundle = calls.length;
  await click(0, from, quote);
  await click(1, from, quote);
  if (calls.slice(preBundle).join() !== "status,status" || text !== "/bundle " + id) {
    throw Error("stale standalone buttons attempted a write");
  }
  const resume = async (language_code = "vi") => {
    text = "";
    markup = { inline_keyboard: [] };
    const start = calls.length;
    await send({ message: { ...message, from: { ...from, language_code }, text: "/journey " + id } });
    if (calls.slice(start).join() !== "status") throw Error("resume wrote to server");
  };
  for (const invalid of [undefined, "bundle", "unknown"]) {
    scope = invalid;
    await resume();
    if (markup.inline_keyboard.length || text.includes("3 VND") ||
        (scope === "bundle" && text !== "/bundle " + id)) throw Error("wrong resume scope");
  }
  scope = "standalone";
  for (const locale of ["en", "ja", "ko", "zh-CN", "th", "vi"]) {
    await resume(locale);
    if (!text.includes("3 VND") || !text.includes(id) ||
        markup.inline_keyboard.map(r => r[0].callback_data).join() !== "jb_ok:" + id + ",jb_no:" + id ||
        locale === "vi" && text !== quote) throw Error("lost pending quote " + locale);
  }
  const warnings = new Set<string>();
  for (const language_code of ["en", "ja", "ko", "zh-CN", "th", "vi"]) {
    const actor = {...from,language_code};
    await resume(language_code);
    const start = calls.length;
    await click(0,actor);
    if (markup.inline_keyboard.flat().length !== 1 || markup.inline_keyboard[0][0].callback_data !== "jb_read:"+id ||
      !text.endsWith("/journey "+id) || text.includes("VND") || pages.at(-1)!==text) throw Error("unsafe warning");
    warnings.add(text);
    const original = text, previous = markup;
    refreshFailure = true;
    await click(0,actor,original);
    refreshFailure = false;
    if (markup === previous || markup.inline_keyboard.flat().length !== 1 ||
        markup.inline_keyboard[0][0].callback_data !== "jb_read:"+id ||
        text !== original.split("\n")[0] || pages.at(-1)!==text) throw Error("offline retry lost");
    const warning = text, readButton = markup;
    await click(0,actor,warning);
    if (markup !== readButton || text.includes("VND") || text.includes(id)) throw Error("pending recovery offered a write");
    linked = false;
    await click(0,actor,warning);
    if (text.includes(id) || text.includes("VND")) throw Error("revoked recovery");
    linked = true;
    denied = true;
    await click(0,actor,warning);
    if (markup !== readButton || text.includes(id) || text.includes("VND")) throw Error("denied retry");
    denied = false;
    recovered = true;
    await click(0,actor,warning);
    if (!text.includes(orders[0].id) || !text.includes(orders[1].id) ||
      calls.slice(start).join()!=="status,confirm,status,status,status,status,status,status") throw Error("read-only recovery");
    recovered = false;
  }
  if (warnings.size!==6) throw Error("recovery languages");
  await resume();
  const beforeReceipt = calls.length;
  recovered = true;
  const buttons = markup;
  await click(1, from, quote);
  if (calls.includes("cancel") || !text.includes("1 VND")) throw Error("stale cancel after partial");
  markup = buttons;
  await click(0, from, quote);
  if (!text.includes("1 VND")) throw Error("replay did not recover receipt");
  await send({ message: { ...message, text: "/journey " + id } });
  if (
    !text.includes("1 VND") || !text.includes(orders[1].id) ||
    calls.slice(beforeReceipt).join() !== "status,status,status"
  ) throw Error("receipt " + calls.join());

  const startFollowup = calls.length;
  const follow = (language_code: string, question: string, seq: number) =>
    send({ message: { ...message, from: { ...from, language_code }, message_id: seq, text: question,
      reply_to_message: { ...message, from: bot.botInfo, has_protected_content: true,
        message_id: seq - 1, text } } });
  for (const [i, [locale, question]] of [
    ["vi", "Xe đón lúc mấy giờ?"], ["en", "Is my room booked?"], ["zh-CN", "几点接我？"],
    ["ja", "部屋は予約できましたか？"], ["ko", "픽업은 몇 시인가요?"], ["th", "จองห้องแล้วหรือยัง"],
  ].entries()) {
    if (!text.includes("/journey " + id) || text.split("GMT+07:00").length !== 3) throw Error("lost follow-up reference or zone");
    await follow(locale, question, 500 + 2 * i);
    if (calls.at(-1) !== "status" || calls.length !== startFollowup + i + 1 ||
        !text.includes(orders[0].id) || !text.includes(orders[1].id) ||
        !text.includes("🏨 1 VND") || text.includes("🚐 2 VND")) throw Error("follow-up " + locale);
  }
  const many = Array.from({ length: 16 }, (_, i) => ({
    ...orders[0], id: crypto.randomUUID(), label: "Hotel " + i + " " + "x".repeat(100),
    slots: [{ ...slots[0], id: crypto.randomUUID() }],
  }));
  afterLoss = { id, orders: many, status: "CONFIRMED", confirmed_total: 16, currency: "VND" };
  pages.length = 0;
  await send({ message: { ...message, text: "/journey " + id } });
  if (pages.length < 2 || pages.some(page => page.length > 4096 ||
      page.split("/journey " + id).length !== 2 || !page.includes("🏨 1 VND")) ||
      many.some(o => pages.filter(page => page.includes(o.id)).length !== 1) ||
      pages.join().split("16 VND").length !== 2) throw Error("split receipt");
  afterLoss = undefined;
  linked = false;
  const beforeUnlinked=calls.length;
  text = pages[0];
  await follow("vi", "Kiểm tra hành trình", 600);
  if (text.includes(id) || text.includes("VND") || calls.at(-1) !== "status" ||
    calls.length !== beforeUnlinked + 1) throw Error("stale booking after unlink");
  linked = true;
  testPages=true;
  for(const event of ["unlinked","changed","offline","disabled","unchanged"]){
    pages.length=0;
    const start=calls.length;
    acceptedPages=0;
    afterLoss={id,orders:many,status:"CONFIRMED",confirmed_total:16,currency:"VND"};
    betweenPages=()=>{
      if(event==="unlinked") linked=false;
      if(event==="disabled") enabled=false;
      if(event==="offline") refreshFailure=true;
      if(event==="changed") afterLoss={id,status:"CONFIRMED",currency:"VND",confirmed_total:16,
        active_total:15,orders:many.map((o,i)=>i===10?{...o,cancellation:"CANCELLED"}:o)};
    };
    await send({message:{...message,text:"/journey "+id}});
    const complete=event==="unchanged";
    if(pages.length!==(complete?2:1) || acceptedPages!==(complete?1:0) ||
      pages.some(p=>p.includes(many[10].id))!==complete ||
      calls.slice(start).join()!==(event==="disabled"?"status":"status,status")) throw Error("page check "+event);
    refreshFailure=false;
    linked=true;
    enabled=true;
  }
  testPages=false;
  betweenPages=undefined;
  afterLoss=undefined;

  markup = buttons;
  const batch = [...many, ...many.map(o => ({ ...o, id: crypto.randomUUID(),
    slots: [{ ...o.slots[0], id: crypto.randomUUID() }] }))];
  const mixed = batch.map((o,i) => ({
    ...o, ...(i === 0 ? {cancellation:"CANCELLED"} : i === 1 ? {cancellation:"REQUESTED"} :
      i === 2 ? {cancellation:"DECLINED"} : i === 3 ? {status:"NEEDS_REVIEW",reason:"SOLD_OUT"} :
      i === 4 ? {status:"NEEDS_REVIEW"} : {}),
  }));
  afterLoss = { id, orders:mixed, status:"PARTIALLY_CONFIRMED", confirmed_total:30, active_total:29, currency:"VND" };
  const beforeLong = calls.length;
  await click(0, from, quote);
  if (calls.slice(beforeLong).join() !== "status" || text.length > 4096 ||
    !text.includes("/journey " + id) || !text.includes("/triphelp " + id) || !text.includes("/tripkeep " + id) ||
    !text.includes("29 VND") || text.includes("30 VND") || text.split("1 VND").length !== 30 ||
    batch.some(o => text.split(o.id).length !== 2) ||
    !["Đã hủy","Chờ CLB duyệt hủy","CLB từ chối hủy","/book","Cần nhân viên kiểm tra"].every(s => text.includes(s))) {
    throw Error("missing compact receipt for 32 mixed room orders");
  }
  afterLoss = undefined;
  markup = buttons;
  const startRetry = calls.length;
  editFailure = "message is not modified: specified new message content is the same";
  if ((await click(0, from, quote)).status !== 204 || recovery.length) throw Error("duplicate receipt");
  editFailure = "message to edit not found";
  if ((await click(1, from, quote)).status !== 204 || recovery.join() !== "/journey " + id) {
    throw Error("lost journey recovery");
  }
  editFailure = "can't parse entities";
  if ((await click(0, from, quote)).status !== 503 || recovery.join() !== "/journey " + id ||
    calls.slice(startRetry).join() !== "status,status,status") throw Error("masked error or duplicate write");
  editFailure = "";
  recovered = false;
  const accepted = { id, orders, currency: "VND", status: "PARTIALLY_CONFIRMED", confirmed_total: 1 };
  const ride = orders[1], slot = ride.slots[0];
  for (const change of [
    { id: crypto.randomUUID() }, { resource: crypto.randomUUID() }, { kind: "room" },
    { label: "Other airport" }, { price: 3 }, { slots: [] },
    { slots: [{ ...slot, start: slot.start + 60 }] },
    { slots: [{ ...slot, id: crypto.randomUUID() }] },
    { slots: [{ ...slot, price: 3 }] },
  ]) {
    confirmation = { ...accepted, orders: [orders[0], { ...ride, ...change }] };
    markup = buttons;
    const start = calls.length;
    await click(0, from, quote);
    if (calls.slice(start).join() !== "status,confirm" || text !== "/journey " + id) {
      throw Error("unverified terms shown " + Object.keys(change));
    }
  }
  for (const status of ["EXPIRED", "CANCELLED"]) {
    confirmation = { ...accepted, status };
    markup = buttons;
    await click(0, from, quote);
    if (text !== "/journey " + id) throw Error("conflicting terminal state");
  }
  confirmation = undefined;
  for (const [i,outcome,expected] of [
    [0,accepted,"room · Đã đặt"],
    [1,{id,status:"CANCELLED"},"Đã hủy báo giá"],
    [0,{...accepted,orders:[orders[0],{...ride,label:"different"}]},"/journey "+id],
    [0,{...accepted,id:crypto.randomUUID()},"/journey "+id],
  ] as const) {
    recovered = false;
    markup = buttons;
    afterLoss = outcome;
    const start = calls.length;
    await click(i,from,quote);
    if (calls.slice(start).join() !== "status,"+(i?"cancel":"confirm")+",status" ||
      (expected.startsWith("/") ? !text.endsWith(expected) || !text.includes("Không đặt lại") || text.includes("VND") : !text.includes(expected))) throw Error("lost booking outcome");
  }
  recovered = false;
  afterLoss = undefined;
  confirmation = accepted;
  markup = buttons;
  await click(0, from, quote);
  if (!text.includes("room · Đã đặt") || !text.includes("ride · Cần nhân viên kiểm tra") ||
    !text.includes(orders[0].id) || !text.includes(ride.id) || text.includes("/arrival ")) {
    throw Error("lost valid partial receipt");
  }
  options = slots;
  const prompts = new Set<string>(), rejected = new Set<string>();
  for (const language_code of ["vi","en","zh-CN","ko","ja","th"]) {
    const actor = {...from,language_code};
    await send({message:{...message,from:actor}});
    const start = calls.length;
    await click(2,actor);
    prompts.add(text);
    const menu = structuredClone(markup);
    for (const second of ["",slots[0].id]) {
      markup = structuredClone(menu);
      markup.inline_keyboard[0][0].callback_data = "jb_del:"+slots[0].id;
      markup.inline_keyboard[1][0].callback_data = "jb_del:"+second;
      await click(2,actor);
      if (!text.includes("/book") || text.includes("VND") || calls.length!==start) throw Error("invalid slots");
      rejected.add(text);
    }
  }
  if (prompts.size!==6 || rejected.size!==6) throw Error("selection guidance translations");
  options = [];
  const empty = new Set<string>();
  for (const language_code of ["vi","en","zh-CN","ko","ja","th"]) {
    markup = {inline_keyboard:[]};
    await send({message:{...message,from:{...from,language_code}}});
    if (!text || markup.inline_keyboard.length || (language_code==="vi" && !text.includes("không còn"))) {
      throw Error("empty inventory");
    }
    empty.add(text);
  }
  options = null;
  await send({message});
  if (empty.size !== 6 || empty.has(text) || !text.includes("Thử lại")) throw Error("missing inventory response");
});
