import { createCustomerRuntime } from "./customerRuntime.ts";
import { Bot } from "grammy";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated only");
const recovery = Deno.args[0]==="--recovery";
const race = Deno.args[0]==="--race";
const deliveries: string[]=[];
const bot = new Bot("fixture", {
  botInfo: {
    id: recovery || race || Deno.args[0]==="--history" ? 411 : 12,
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
const alerts: boolean[] = [];
let rows: { text?: string; callback_data: string; copy_text?: { text: string } }[][] = [];
let text = "", active = true, stopAfterAck = false, lateEdits = 0;
bot.api.config.use((_prev, method, payload) => {
  const p = JSON.parse(JSON.stringify(payload));
  if (Deno.args[0]==="--pages" && method==="sendMessage") {
    if (!p.protect_content || !p.disable_notification || p.chat_id!==peer || p.text.length>4096 ||
        !p.text.includes("/journey "+Deno.args[1])) throw Error("invalid page");
    deliveries.push(p.text);
    if (deliveries.length===1 && Deno.args[2]) {
      // Synthetic second customer unlinks after Telegram receives the first page.
      return fetch("http://127.0.0.1:56484/rpc/assistant_unlink", {
        method:"POST",redirect:"error",headers:{"Content-Type":"application/json",
          Authorization:"Bearer "+Deno.env.get("FIXTURE_PLAYER")},
        body:JSON.stringify({p_club:"92000000-0000-4000-8000-000000000001",p_binding:Deno.args[2]}),
      }).then(async response=>{
        if(!response.ok || await response.json()!==true) throw Error("TEST unlink failed");
        return {ok:true,result:true};
      }) as never;
    }
  }
  if (race && method==="sendMessage") {
    if (p.chat_id!==Number(Deno.args[1]) || !p.text || p.reply_markup?.inline_keyboard?.length) throw Error("race receipt");
    deliveries.push(p.text);
  }
  if (Deno.args[0]==="--history" && (method!=="sendMessage" || p.chat_id!==81 || !p.disable_notification ||
      !p.protect_content || !p.reply_markup || rows.length)) throw Error("invalid history response");
  if (recovery && (method==="editMessageText" || method==="sendMessage")) {
    if(p.chat_id!==81 || !p.text || p.reply_markup?.inline_keyboard?.length) throw Error("recovery destination or buttons");
    deliveries.push(method);
  }
  if (!active && method === "editMessageText") lateEdits++;
  if (Deno.args[0] === "--lost-edit" && method === "editMessageText") {
    return Promise.resolve({ok:false, error_code:400, description:"Bad Request: message to edit not found"}) as never;
  }
  if (stopAfterAck && method === "answerCallbackQuery") active = false;
  if (method === "answerCallbackQuery") alerts.push(p.show_alert===true);
  if (p.reply_markup) rows = p.reply_markup.inline_keyboard;
  if (method === "sendMessage" && !p.protect_content) {
    throw Error("unprotected reply");
  }
  if (p.text && (method !== "answerCallbackQuery" || Deno.args[0]!=="--eta-tap")) text = p.text;
  return Promise.resolve({ ok: true, result: true }) as never;
});
const app = createCustomerRuntime({
  bot,
  token,
  origin: "http://127.0.0.1:56484",
  clubId: "92000000-0000-4000-8000-000000000001",
  secret: "fixture",
  enabled: () => true,
  journeyEnabled: () => active,
  bundleEnabled: () => race,
});
const peer = Deno.args[0]==="--pages" && Deno.args[2] ? 82 : race ? Number(Deno.args[1]) : ["--ride-only","--peer-preview","--eta-peer"].includes(Deno.args[0]) ? 82 : 81;
const from = { id: peer, is_bot: false }, chat = { type: "private", id: peer };
async function send(update_id: number, data: object) {
  const res = await app.webhook(
    new Request("http://localhost", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({ update_id, ...data }),
    }),
  );
  if (!res.ok) throw Error("update failed " + update_id);
}
const date = Math.floor(Date.now() / 1000);
const message = { from, chat, date, message_id: 9, text: "/book" };
if(Deno.args[0]==="--pages"){
  await send(5510+peer,{message:{...message,text:"/journey "+Deno.args[1]}});
  console.log(JSON.stringify(deliveries));
  Deno.exit(0);
}
if (Deno.args[0] === "--compact-quote") {
  const id = Deno.args[1];
  await send(5500, {message:{...message, text:"/journey " + id}});
  if (text.length > 4096 || !text.includes("1,280,000 VND") ||
    rows[0]?.[0]?.callback_data !== "jb_ok:" + id || rows[1]?.[0]?.callback_data !== "jb_no:" + id) {
    throw Error("long quote not actionable");
  }
  console.log(JSON.stringify([click(0),click(1)]));
  Deno.exit(0);
}
if (Deno.args[0] === "--compact-tap") {
  await send(Number(Deno.args[2]), JSON.parse(Deno.args[1]));
  if (rows.length || !text || text.length > 4096 || !text.includes("/triphelp ") ||
    !text.includes("/tripkeep ") || !text.includes("/journey ") || !text.includes("Hết chỗ")) {
    throw Error("compact receipt actions");
  }
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if(race) {
  const [,chatId,seq,id]=Deno.args;
  if(!["81","82"].includes(chatId)) throw Error("TEST peer");
  await send(Number(seq),{message:{...message,message_id:Number(seq),text:"/journey "+id}});
  if(deliveries.length!==1) throw Error("missing or duplicated race receipt");
  console.log(JSON.stringify(deliveries[0]));
  Deno.exit(0);
}
if(Deno.args[0]==="--history"){
  const seq=12000+Number(Deno.args[1]);
  await send(seq,{message:{...message,message_id:seq,text:Deno.args[2]??"/journeys"}});
  if(!rows.length || rows.some(row=>row.length!==1 || !row[0].copy_text || row[0].callback_data))
    throw Error("missing read-only journey list");
  console.log(JSON.stringify(rows.map(row=>row[0].copy_text!.text)));
  Deno.exit(0);
}
if (recovery) {
  // The database harness has already settled the race. Read it through a new
  // customer process, then replay each terminal action in a separate process.
  const phase=Deno.args[1];
  const result: string[]=[];
  for (const [i,id] of Deno.args.slice(2).entries()) {
    const seq=10000+100*Number(phase)+i;
    text="";
    rows=[];
    deliveries.length=0;
    alerts.length=0;
    if (phase==="0") {
      await send(seq,{message:{...message,message_id:seq,text:"/journey "+id}});
      if(deliveries.join()!=="sendMessage" || alerts.length) throw Error("missing protected receipt "+i);
    } else {
      const keys=["jb_ok:","jb_no:"].map(prefix=>[{text:prefix,callback_data:prefix+id}]);
      await send(seq,{callback_query:{id:"test-"+seq,from,data:keys[Number(phase)-1][0].callback_data,
        message:{...message,message_id:seq,from:{id:411,is_bot:true},text:"/journey "+id,
          reply_markup:{inline_keyboard:keys}}}});
      if(deliveries.join()!=="editMessageText" || alerts.join()!=="false") throw Error("missing terminal receipt "+i);
    }
    result.push(text);
  }
  console.log(JSON.stringify(result));
  Deno.exit(0);
}
if (Deno.args[0]?.startsWith("--eta-")) {
  const [mode, input, seq, eta] = Deno.args;
  const n = Number(seq);
  if (mode==="--eta-tap") {
    const callback = JSON.parse(input);
    await send(n,callback);
    if (alerts.length!==1 || rows.length) throw Error("arrival button result");
    console.log(JSON.stringify({text,alert:alerts[0]}));
  } else {
    const cancel = mode.startsWith("--eta-cancel");
    const command = cancel ? "/cancelservice "+input : "/arrival "+input+" VN456 "+eta;
    await send(n,{message:{...message,message_id:n,text:command}});
    if (mode==="--eta-peer") {
      if (text!=="Kiểm tra lại mã đơn xe và giờ đến." || rows.length) throw Error("peer details");
      console.log("true");
    } else if (mode==="--eta-cancelled") {
      if (!text.startsWith("Đã hủy") || !text.includes(input) || rows.length) throw Error("cancelled state");
      console.log("true");
    } else {
      if (rows.length!==1 || !text.includes(input) || !text.includes("Airport")) throw Error("missing service preview");
      const action = click(0);
      action.callback_query.message.message_id = n+1;
      if (cancel) {
        if (action.callback_query.data!=="cancel_one:"+input || !text.includes("Không tự hoàn tiền")) throw Error("cancel preview");
      } else if (!text.includes("VN456 · "+eta) || !action.callback_query.data.startsWith("eta:") ||
        text.includes("liên hệ CLB") !== (mode==="--eta-late")) throw Error("arrival preview");
      console.log(JSON.stringify(action));
    }
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--recent") {
  await send(40, {message:{...message,message_id:40,text:"/journeys"}});
  const command = rows.flat().find(b => b.copy_text?.text === "/journey " + Deno.args[1]);
  if (!command?.copy_text || !command.text?.includes("GMT+07:00")) throw Error("missing local journey command");
  await send(41, {message:{...message,message_id:41,text:command.copy_text.text}});
  const original = text;
  for (const [i, [language_code, question]] of [
    ["en", "When is my pickup?"], ["zh-CN", "房间订好了吗？"], ["ja", "迎えは何時ですか？"],
    ["ko", "객실 예약됐나요?"], ["th", "รถมารับกี่โมง"], ["vi", "Đã đặt phòng chưa?"],
  ].entries()) {
    const seq = 50 + 2 * i;
    const parent = { ...message, from: bot.botInfo, text, message_id: seq - 1, has_protected_content: true };
    text = "";
    await send(seq, {message: { ...message, from: { ...from, language_code },
      message_id: seq, text: question, reply_to_message: parent }});
    if (!text.includes(command.copy_text.text) || !text.includes("🏨 1,001 VND") ||
        text.includes("🚐 80 VND") || !text.includes("/book") || !text.includes("/triphelp " + Deno.args[1])) {
      throw Error("lost partial status " + language_code);
    }
  }
  if (text !== original) throw Error("changed journey after follow-up");
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] === "--lost-edit") {
  const callback = JSON.parse(Deno.args[1]);
  const id = callback.callback_query.data.slice(6);
  await send(38, callback);
  if (text !== "/journey " + id) throw Error("missing private recovery command");
  await send(39, {message:{ ...message, message_id:39, text }});
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] === "--peer-preview") {
  const action = JSON.parse(Deno.args[1]);
  const id = action.callback_query.data.slice(6);
  await send(2350,{message:{...message,text:"/journey "+id}});
  if (text!=="Kiểm tra liên kết và mã hành trình." || rows.length) throw Error("peer preview");
  text = "";
  action.callback_query.from = from;
  action.callback_query.message.chat = chat;
  await send(2351,action);
  if (text!=="Kiểm tra liên kết và mã hành trình." || rows.length) throw Error("peer confirmation");
  console.log("true");
  Deno.exit(0);
}
if (Deno.args[0] === "--resume-quote") {
  const action = JSON.parse(Deno.args[1]).callback_query;
  await send(2340,{message:{...message,text:"/journey "+action.data.slice(6)}});
  if (text!==action.message.text || rows[0]?.[0]?.callback_data!==action.data) throw Error("preview restore");
  console.log("true");
  Deno.exit(0);
}
async function loseResponse(seq:number, callback:object, op:"confirm"|"cancel") {
  const original = globalThis.fetch;
  const operations: string[] = [];
  globalThis.fetch = async (input,init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin!=="http://127.0.0.1:56484") throw Error("isolated only");
    const result = await original(input,init);
    const route = url.pathname.split("/rpc/assistant_journey_")[1];
    if (route) operations.push(route);
    if (route===op) {
      if (!result.ok || !(await result.json())?.id) throw Error("no outcome");
      throw new TypeError("simulated response loss");
    }
    return result;
  };
  try { await send(seq,callback); } finally { globalThis.fetch = original; }
  if (operations.join()!=="status,"+op+",status") throw Error("expected one recovery read");
}
if (Deno.args[0] === "--partial-replay" || Deno.args[0] === "--partial-loss") {
  const callback = JSON.parse(Deno.args[1]);
  if (Deno.args[0] === "--partial-loss") await loseResponse(Number(Deno.args[2]),callback,"confirm");
  else await send(Number(Deno.args[2]), callback);
  if (!text.includes("Twin · Đã đặt") || !text.includes("Airport · Hết chỗ. Dùng /book") ||
      !text.includes("1,001 VND") || text.includes("/arrival ")) throw Error("partial receipt");
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] === "--selection") {
  const n = Number(Deno.args[1]);
  const action = JSON.parse(Deno.args[2]);
  action.callback_query.message.message_id = n;
  if (n===247) action.callback_query.message.date = date+60;
  if (n===248) action.callback_query.message.date = Number(Deno.args[3]);
  await send(3000+n,action);
  if (n===241 || n===242) {
    if (!text.includes("Σ 1,001 VND") || !text.includes("Chưa giữ chỗ") ||
      !rows[0]?.[0]?.callback_data.startsWith("jb_ok:")) throw Error("missing two-night quote");
    const confirm = click(0);
    confirm.callback_query.message.message_id = n;
    console.log(JSON.stringify(confirm));
  } else {
    const expected = n===246 ? "Chọn ít nhất" : "Chưa tạo được báo giá. Dùng /book";
    if (!text.startsWith(expected) || rows.length || text.includes("VND")) throw Error("selection T"+n);
    console.log("true");
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--check-room") {
  const action = JSON.parse(Deno.args[1]);
  const id = action.callback_query.data.slice(6);
  const state = Deno.args[2];
  if (state==="read") {
    const query = {message:{...message,text:"/journey "+id}};
    await send(3420,query);
    const first = text;
    text = "";
    await send(3421,query);
    if (first!==text) throw Error("inconsistent expiry");
  } else await send(state==="review"?3410:3430,action);
  if (rows.length || text.includes("Đã đặt") || text.includes("/cancelservice") || text.includes("/arrival")) {
    throw Error("unexpected booking privileges");
  }
  if (state==="review") {
    if (!text.includes("Twin · Cần nhân viên kiểm tra") || !text.includes(" · 0 VND") ||
      text.includes("Hết chỗ") || !text.includes("/journey "+id)) throw Error("price change");
  } else if (!text.includes("đã hết hạn") || !text.includes("/book") || text.includes("VND")) {
    throw Error("expiry");
  }
  console.log(JSON.stringify(text));
  Deno.exit(0);
}
if (Deno.args[0] !== "--withdraw") await send(1, { message });

function click(i: number) {
  return {
    callback_query: {
      from,
      id: "fixture",
      data: rows[i][0].callback_data,
      message: {
        ...message, text,
        message_id: 10,
        from: { id: 12, is_bot: true },
        reply_markup: { inline_keyboard: rows },
      },
    },
  };
}
if (Deno.args[0] === "--withdraw") {
  const ride = Deno.args[1];
  await send(21, {
    message: {
      ...message,
      message_id: 19,
      text: "/arrival " + ride + " clear",
    },
  });
  const remove = click(0);
  remove.callback_query.message.message_id = 20;
  remove.callback_query.message.text = text;
  if (!remove.callback_query.data.startsWith("uneta:")) {
    throw Error("missing withdrawal consent");
  }
  const altered = {
    ...remove.callback_query,
    message: { ...remove.callback_query.message, text: "different ride" },
  };
  await send(22, { callback_query: altered });
  if (!text.includes("Gỡ thông tin chuyến bay")) throw Error("changed consent");
  stopAfterAck = true;
  await send(23, remove);
  if (active || lateEdits || !text.includes("Đã gỡ thông tin chuyến bay")) {
    throw Error("withdrawal shutdown");
  }
  active = true;
  stopAfterAck = false;
  text = "";
  await Promise.all([send(24, remove), send(25, remove)]);
  if (!text.includes("Đã gỡ thông tin chuyến bay")) {
    throw Error("withdrawal failed");
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--empty") {
  if (!text.startsWith("Hiện không còn phòng") || rows.length) throw Error("empty menu");
  console.log("true");
  Deno.exit(0);
}
if (rows.length !== 4) throw Error("missing inventory");
if (Deno.args[0] === "--room-menu") {
  const empty = click(3);
  const rideIndex = rows.findIndex(row=>row[0].callback_data==="jb_add:"+Deno.args[1]);
  if (rideIndex<0) throw Error("ride missing from menu");
  for (let i=0;i<3;i++) if (i!==rideIndex) await send(3100+i,click(i));
  const room = click(3);
  await send(3103,click(rideIndex));
  console.log(JSON.stringify({empty,room,all:click(3)}));
  Deno.exit(0);
}
if (Deno.args[0] === "--ride-only") {
  const pos = rows.findIndex(r=>r[0].callback_data==="jb_add:"+Deno.args[1]);
  if (pos<0) throw Error("ride slot");
  await send(2360,click(pos));
  await send(2361,click(3));
  if (!text.includes("80 VND") || text.includes("Twin")) throw Error("ride preview");
  const action = click(0);
  const id = action.callback_query.data.slice(6);
  await loseResponse(2362,action,"confirm");
  if (!text.includes("Airport · Đã đặt") || !text.includes("80 VND") || !text.includes("/arrival ")) throw Error("ride receipt");
  console.log(JSON.stringify({id,text}));
  Deno.exit(0);
}
if (Deno.args[0] === "--foreign-slot") {
  const choice = click(3);
  choice.callback_query.message.reply_markup.inline_keyboard[0][0].callback_data = "jb_del:"+Deno.args[1];
  await send(2310,choice);
  if (!text.startsWith("Chưa tạo được báo giá. Dùng /book")) throw Error("foreign slot");
  console.log("true");
  Deno.exit(0);
}
if (Deno.args[0] === "--partial-quote") {
  const slots = rows.slice(0,3).map(r=>r[0].callback_data.slice(7)).sort();
  if (slots.join()!==Deno.args[1]) throw Error("inventory scope");
  for (let i = 0; i < 4; i++) {
    const choice = click(i);
    choice.callback_query.message.message_id = 31;
    await send(31 + i, choice);
    if (i===3) {
      const first = JSON.stringify({text,rows});
      await send(31 + i, choice);
      if (first!==JSON.stringify({text,rows})) throw Error("duplicate quote");
    }
  }
  const buttons = [click(0), click(1)];
  for (const button of buttons) button.callback_query.message.message_id = 31;
  if (!text.includes("1,081 VND") || text.split("GMT+07:00").length !== 5) throw Error("partial quote");
  console.log(JSON.stringify(buttons));
  Deno.exit(0);
}
for (let i = 0; i < 4; i++) await send(i + 2, click(i));
const stale = click(0), cancel = click(1);
const cancelledId = cancel.callback_query.data.slice(6);
if (
  cancel.callback_query.data !== "jb_no:" + stale.callback_query.data.slice(6)
) throw Error("cancel target");
const wrongCancel = structuredClone(cancel);
wrongCancel.callback_query.message.text += " changed";
await send(99, wrongCancel);
if (text !== "/journey " + cancelledId) throw Error("changed cancellation accepted");
await loseResponse(6, cancel,"cancel");
if (!text.includes("Đã hủy báo giá")) throw Error("cancel receipt");
const cancelledText = text;
await send(7, stale);
if (text !== cancelledText) throw Error("stale confirm");
await send(8, {
  message: { ...message, message_id: 12, text: "/journey " + cancelledId },
});
if (!text.includes("Đã hủy báo giá")) throw Error("cancel lookup");
await send(9, { message: { ...message, message_id: 13 } });
for (let i = 0; i < 4; i++) {
  const next = click(i);
  next.callback_query.message.message_id = 14;
  await send(10 + i, next);
}
const action = click(0);
action.callback_query.message.message_id = 14;
const id = action.callback_query.data.slice(6);
if (
  !action.callback_query.data.startsWith("jb_ok:") ||
  !text.includes("1,081 VND") || !text.includes(id)
) throw Error("invalid quote");
const changed = structuredClone(action);
changed.callback_query.message.text = text.replace("1,081 VND", "1,080 VND");
await send(100, changed);
if (text !== "/journey " + id) throw Error("changed quote accepted");
// Recover in a new message without the original keyboard, then race both copies.
const original = action.callback_query.message.text;
await send(98, { message: { ...message, message_id: 101, text: "/journey" } });
if (!text || text.includes(id) || text.includes("VND")) throw Error("missing journey ID");

rows = [];
await send(101, { message: { ...message, message_id: 102, text: "/journey " + id } });
if (text !== original || rows[0]?.[0]?.callback_data !== "jb_ok:" + id ||
    rows[1]?.[0]?.callback_data !== "jb_no:" + id) throw Error("lost pending quote");
const resumed = click(0);
resumed.callback_query.message.message_id = 103;
await Promise.all([send(104, resumed), send(15, action)]);
const confirmed = text;
if (
  !confirmed.includes("Twin") || !confirmed.includes("Airport") ||
  !confirmed.includes("1,081 VND")
) throw Error("invalid receipt");
text = "";
await send(16, {
  message: { ...message, message_id: 15, text: "/journey " + id },
});
if (text !== confirmed || !text.includes("🏨 1,001 VND") || !text.includes("🚐 80 VND")) {
  throw Error("status or per-order amount mismatch");
}
const ride = /\/arrival ([a-f0-9-]{36})/.exec(text)?.[1];
if (!ride) throw Error("ride missing");
const arrival = "/arrival " + ride + " VN123 ";
for (const invalid of ["2030-02-30T12:30Z", "2030-01-02T10:00"]) {
  await send(17, {
    message: { ...message, message_id: 16, text: arrival + invalid },
  });
  if (!text.includes("YYYY-MM-DD")) throw Error("bad date");
}
const eta = new Date(Date.now() + 26 * 3600000).toISOString().slice(0, 16) +
  "Z";
await send(18, {
  message: { ...message, message_id: 17, text: arrival + eta },
});
if (
  !text.includes("VN123") || !text.includes("Airport") || !text.includes("GMT+07:00") ||
  !text.includes("liên hệ CLB")
) throw Error("arrival preview");
const consent = click(0);
consent.callback_query.message.text = text;
consent.callback_query.message.message_id = 18;
if (!consent.callback_query.data.startsWith("eta:")) throw Error("consent");
await Promise.all([send(19, consent), send(20, consent)]);
if (!text.includes("Đã lưu giờ đến")) throw Error("arrival receipt");
console.log(id);
