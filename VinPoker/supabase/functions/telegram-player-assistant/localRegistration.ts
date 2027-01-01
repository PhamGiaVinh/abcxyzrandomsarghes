import { createCustomerRuntime } from "./customerRuntime.ts";
import { Bot } from "grammy";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated only");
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
type Keyboard = { inline_keyboard: { callback_data: string; text?: string }[][] };
let markup: Keyboard = { inline_keyboard: [] }, shown = "";
const edits: string[] = [];
const refs: string[] = [];
let edited = "", lookup = "";
const recovering = Deno.args[0] === "--recover-loss";
const statusOffset = ["--status-tap","--edited-tap","--replacement-tap"].indexOf(Deno.args[0]);
const statusTap = statusOffset >= 0;
let editedActions: Keyboard | undefined;
const buttonUpdate = (statusTap ? 301 + statusOffset*100 : recovering ? 201 : 101) + ["pending","paid","cancelled","revoked","relinked"].indexOf(Deno.args[2]);
let missingEdit = Deno.args[0] === "--missing-edit", deliveries = 0;
bot.api.config.use((_prev, method, payload) => {
  if (method === "sendMessage" && "reply_markup" in payload && payload.reply_markup !== undefined) {
    if (!payload.reply_markup || !("inline_keyboard" in payload.reply_markup)) throw Error("missing keyboard");
    markup = payload.reply_markup as Keyboard;
    if ("text" in payload) shown = String(payload.text);
  }
  if (method === "editMessageText" && "text" in payload) {
    if (missingEdit) {
      return Promise.resolve({ok:false,error_code:400,description:"Bad Request: message to edit not found"}) as never;
    }
    editedActions = "reply_markup" in payload ? payload.reply_markup as Keyboard : undefined;
    edited = String(payload.text);
    edits.push(edited);
    refs.push(String(payload.text).match(/(?:VINREG|REENTRY-)[A-F0-9]{8}/)?.[0] ?? "");
  }
  if (method === "sendMessage" && "text" in payload && "protect_content" in payload && payload.protect_content) {
    if (missingEdit) {
      if (!("disable_notification" in payload && payload.disable_notification) ||
        payload.chat_id !== 81) throw Error("unsafe receipt recovery");
      deliveries++;
    }
    lookup = String(payload.text);
  }
  const result = method === "sendMessage"
    ? { message_id: (recovering && Deno.args[4] === "retry" ? 800 : 500) + buttonUpdate, chat: { id: 81, type: "private" } } : true;
  return Promise.resolve({ ok: true, result }) as never;
});
const reentry = (recovering ? Deno.args[3] : Deno.args.at(-1)) === "reentry";
const joint = ["--ambiguous","--joint","--separate","--commit-joint","--recover-joint"].includes(Deno.args[0]);
const app = createCustomerRuntime({
  bot,
  token,
  origin: "http://127.0.0.1:56484",
  clubId: "92000000-0000-4000-8000-000000000002",
  secret: "fixture",
  enabled: () => true,
  registrationEnabled: () => !reentry,
  reentryEnabled: () => reentry,
  bundleEnabled: () => joint,
  journeyEnabled: () => joint,
  ticketEnabled: () => true,
  // Measure button answers independently of text commands in the other fixtures.
  lookupMetricsEnabled: () => !Deno.args[0].startsWith("--") || Deno.args[0] === "--check" || recovering || statusTap || Deno.args[0] === "--double-loss",
});
const from = { id: 81, is_bot: false }, chat = { type: "private", id: 81 };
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
async function checkQuote(keyboard: Keyboard, text: string) {
  const data = keyboard.inline_keyboard[recovering ? 0 : 1]?.[0]?.callback_data;
  if (!data?.startsWith(reentry ? "vp_recheck:" : "vp_check:")) throw Error("missing lookup");
  lookup = "";
  await send(buttonUpdate, { callback_query: {
    id: "status", from, data, message: { chat, message_id: 3, text, date: 123,
      from: bot.botInfo, reply_markup: keyboard },
  } });
  if (edited || !lookup) throw Error("expected private result without editing quote");
  return lookup;
}
if (joint) {
  const [phase,input] = Deno.args;
  const date = Math.floor(Date.now()/1000);
  if (phase === "--commit-joint" || phase === "--separate") {
    const offer = JSON.parse(input);
    const tap = (seq: number) => send(seq,{callback_query:{
      id:String(seq),from,data:offer.data,message:{
        chat,from:bot.botInfo,message_id:211,text:offer.shown,reply_markup:offer.markup,date,
        has_protected_content:true,
      },
    }});
    if (phase === "--separate") await tap(212);
    else await Promise.all([tap(213),tap(214)]);
  } else {
    const recover = phase === "--recover-joint";
    const seq = recover ? 215 : phase === "--joint" ? 211 : 210;
    await send(seq,{message:{chat,from,date,message_id:seq,text:"/bundle "+(recover ? input : "reentry")}});
  }
  console.log(JSON.stringify({edits,lookup,shown,markup,data:markup.inline_keyboard[0]?.[0]?.callback_data}));
  Deno.exit(0);
}
if (Deno.args[0] === "--preview") {
  const seq = Number(Deno.args[2]);
  await send(seq, {message:{chat,from,date:Math.floor(Date.now()/1000),message_id:seq,
    text:(reentry ? "/reentry " : "/register ") + Deno.args[1]}});
  if (Deno.args[3] === "deny") {
    if (!lookup.includes("Không thể xác nhận") || lookup.includes("VND") || markup.inline_keyboard.length)
      throw Error("unexpected offer");
  } else {
    const data = markup.inline_keyboard[0]?.[0]?.callback_data;
    if (!data?.startsWith(reentry ? "vp_reconfirm:" : "vp_confirm:") ||
      !shown.includes("Tổng · "+Deno.args[3]+" VND") || !shown.includes("Chưa giữ ghế. Chưa thu tiền."))
      throw Error("missing preview");
    console.log(JSON.stringify({data,shown,markup}));
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--declined") {
  const {data, shown, markup} = JSON.parse(Deno.args[1]);
  const seq = Number(Deno.args[2]), peer = seq === 199 ? 82 : 81;
  await send(seq, {callback_query:{id:String(seq),from:{...from,id:peer},data,
    message:{chat:{...chat,id:peer},message_id:seq,text:shown,date:Math.floor(Date.now()/1000),
      from:bot.botInfo,reply_markup:markup}}});
  if (refs.length!==1 || refs[0] || !edited.includes("Không thể xác nhận") ||
    !edited.includes("báo giá mới") || edited.includes("/ticket") || lookup) throw Error("unexpected confirmation");
  Deno.exit(0);
}
if (Deno.args[0] === "--double-loss" || Deno.args[0] === "--read-loss") {
  const readOnly=Deno.args[0]==="--read-loss";
  const original=JSON.parse(Deno.args[1]);
  const localFetch=globalThis.fetch;
  const operations:string[]=[];
  globalThis.fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:input);
    if (url.origin!=="http://127.0.0.1:56484") throw Error("isolated only");
    const response=await localFetch(input,init);
    // Keep the direct-turn lease and release intact.
    if (url.pathname === "/rpc/assistant_direct_begin" || url.pathname === "/rpc/assistant_direct_end") return response;
    operations.push(url.pathname);
    if(!response.ok || (await response.json())?.reference!==original.ref) throw Error("missing server receipt");
    throw new TypeError("simulated loss after server success");
  };
  const data=readOnly ? original.markup.inline_keyboard[0][0].callback_data : original.data;
  await send(readOnly?42:41,{callback_query:{id:readOnly?"read-loss":"double-loss",from,data,
    message:{chat,message_id:3,text:original.shown,date:123,from:bot.botInfo,reply_markup:original.markup}}});
  globalThis.fetch=localFetch;
  const buttons=markup.inline_keyboard.flat();
  const expected=readOnly ? "/rpc/assistant_quote_ticket" :
    "/rpc/assistant_"+(reentry?"reentry":"register")+"_confirm,/rpc/assistant_quote_ticket";
  if(operations.join()!==expected || (readOnly && buttons[0]?.callback_data!==data) ||
    edits.length || buttons.length!==1 || !buttons[0].callback_data.startsWith(reentry?"vp_recheck:":"vp_check:") ||
    !lookup.includes("Không đăng ký hoặc thanh toán lại") || lookup.includes(original.ref) || shown!==lookup) {
    throw Error("dual fixture checks "+[operations.length,edits.length,buttons.length,lookup.length,shown===lookup,lookup.includes(original.ref)].join(","));
  }
  console.log(JSON.stringify({shown,markup,ref:original.ref}));
  Deno.exit(0);
}
if (statusTap) {
  const receipt = JSON.parse(Deno.args[1]);
  const state = Deno.args[2];
  const data = receipt.markup.inline_keyboard[0][state === "cancelled" ? 0 : 1].callback_data;
  await send(buttonUpdate,{callback_query:{id:"status-tap",from,data,
    message:{chat,from:bot.botInfo,message_id:[701,3,601][statusOffset],text:receipt.shown,date:123,
      has_protected_content:true,reply_markup:receipt.markup}}});
  const paid = "Đã nhận " + (reentry ? "1,100,000" : "1,150,000") + " VND\nĐã nhận đủ tiền, đang chờ ghế. Không cần thanh toán thêm.";
  if (edits.length) throw Error("status edited quote");
  if (state==="revoked" || state==="relinked") {
    if (!lookup.includes("thu ngân") || lookup.includes(receipt.ref) || lookup.includes("VND") || markup.inline_keyboard.length)
      throw Error("old status after unlink");
  } else if (lookup !== (state==="paid"?paid:"Đã hoàn tiền.")+"\n/ticket "+receipt.ref ||
    markup.inline_keyboard.flat().length!==2) throw Error("stale quote status "+state);
  Deno.exit(0);
}
if (Deno.args[0] === "--check" || recovering) {
  const original = JSON.parse(Deno.args[1]);
  const {ref} = original;
  const status = await checkQuote(original.markup, original.shown);
  const expected: Record<string, string> = {
    pending: "Chưa xác minh được thanh toán.",
    paid: "Đã nhận đủ tiền, đang chờ ghế. Không cần thanh toán thêm.",
    cancelled: "Đã hoàn tiền.",
  };
  if (Deno.args[2] === "revoked" || Deno.args[2] === "relinked") {
    if (status.includes(ref) || status.includes("/ticket") || !status.includes("thu ngân")) throw Error("stale receipt");
  } else if (status !== expected[Deno.args[2]] + "\n/ticket " + ref) throw Error("wrong " + Deno.args[2] + " lookup");
  if (recovering && Deno.args[2]==="pending") {
    if (markup.inline_keyboard.flat().length!==2 || lookup!==shown) throw Error("missing receipt actions");
    console.log(JSON.stringify({shown,markup,ref}));
  }
  Deno.exit(0);
}
if (missingEdit || Deno.args[0] === "--replay") {
  const {data, shown: quoteText, markup: quoteButtons, ref} = JSON.parse(Deno.args[1]);
  const revoked = Deno.args[2] === "revoked";
  await send(5, {callback_query: {
    id: "replay", from, data,
    message: {chat, message_id: 3, text: quoteText, date: 123,
      from: {id: 12, is_bot: true}, reply_markup: quoteButtons},
  }});
  if (missingEdit) {
    if (deliveries !== 1 || edited) throw Error("missing fallback");
    if (revoked || Deno.args[2] === "relinked") {
      if (markup.inline_keyboard.length || !lookup.includes("thu ngân") || lookup.includes(ref) || lookup.includes("/ticket")) throw Error("old link");
    } else {
      if (lookup !== "/ticket " + ref) throw Error("wrong private command");
      if (markup.inline_keyboard.flat().length!==2 || shown!==lookup) throw Error("missing replacement actions");
      if (Deno.args[2]==="pending") console.log(JSON.stringify({ref,markup,shown}));
      missingEdit = false;
      await send(8,{message:{from,chat,message_id:8,date:Math.floor(Date.now()/1000),text:lookup}});
      const expected: Record<string,string> = {
        pending:"Chưa xác minh được thanh toán.",
        paid:"Đã nhận đủ tiền, đang chờ ghế. Không cần thanh toán thêm.",
        cancelled:"Đã hoàn tiền.",
      };
      if (lookup !== expected[Deno.args[2]]) throw Error("wrong recovered ticket " + Deno.args[2]);
    }
    Deno.exit(0);
  }
  if (refs.length !== 1) throw Error("missing edit");
  if (revoked) {
    if (refs[0] || edited.includes("/ticket") || !edited.includes("Không thể xác nhận")) {
      throw Error("cancelled receipt after unlink");
    }
  } else {
    if (refs[0] !== ref || !edited.includes(reentry ? "Lượt re-entry đã bị hủy." : "Đăng ký đã bị hủy.") ||
      !edited.endsWith("/ticket " + ref) || edited.includes("báo giá mới")) {
      throw Error("cancelled confirmation after refund");
    }
    await send(6, {message: {
      chat, from, message_id: 5, date: Math.floor(Date.now()/1000),
      text: "Đã thanh toán chưa?",
      reply_to_message: {chat, message_id: 3, from: bot.botInfo, has_protected_content: true, text: edited},
    }});
    if (lookup !== "Đã hoàn tiền.") throw Error("refund lookup after replay");
  }
  Deno.exit(0);
}
await send(1, {
  message: {
    from,
    chat,
    date: Math.floor(Date.now() / 1000),
    message_id: 1,
    text: reentry ? "/reentry" : "/register",
  },
});
const menuTime = markup?.inline_keyboard[0][0].text?.split(" · ")[0];
if (!menuTime?.endsWith(" GMT+07:00")) throw Error("incorrect club time in menu");
const pick = markup?.inline_keyboard[0][0].callback_data;
if (pick !== (reentry ? "vp_repick:" : "vp_pick:") + Deno.args[0] || markup.inline_keyboard.length !== 1) {
  throw Error("incorrect tournament list");
}
await send(4, {
  callback_query: {
    id: "pick",
    data: pick,
    from,
    message: {
      chat,
      message_id: 2,
      date: Math.floor(Date.now() / 1000),
      from: { id: 12, is_bot: true },
      reply_markup: markup,
    },
  },
});
const data = markup?.inline_keyboard[0][0].callback_data;
if (shown.split("\n")[1] !== menuTime || !shown.split("\n")[6]?.endsWith(" GMT+07:00")) {
  throw Error("inconsistent start or expiry time");
}
if (reentry && !["Đăng ký lại", "Phí CLB · 100,000 VND", "Tổng · 1,100,000 VND"].every(part => shown.includes(part))) throw Error("wrong reentry price");
if (!data?.startsWith(reentry ? "vp_reconfirm:" : "vp_confirm:")) throw Error("missing preview");
if (!(await checkQuote(markup, shown)).startsWith("Chưa thấy đăng ký")) throw Error("premature receipt");
// Drop only successful local Cashier responses after the server has committed.
// Count the actual RPCs so a second write cannot masquerade as recovery.
const localFetch = globalThis.fetch;
let confirms = 0, reads = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== "http://127.0.0.1:56484") throw Error("isolated only");
  const response = await localFetch(input,init);
  if (url.pathname === "/rpc/assistant_quote_ticket") reads++;
  if (url.pathname === "/rpc/assistant_" + (reentry ? "reentry" : "register") + "_confirm") {
    if (!response.ok || !(await response.json())?.reference) throw Error("no committed result");
    confirms++;
    throw new TypeError("simulated response loss");
  }
  return response;
};
await Promise.all(
  [2, 3].map((i) =>
    send(i, {
      callback_query: {
        id: String(i),
        from,
        data,
        message: {
          chat,
          message_id: 3, text: shown,
          date: 123,
          from: { id: 12, is_bot: true },
          reply_markup: markup,
        },
      },
    })
  ),
);
globalThis.fetch = localFetch;
if (confirms !== 2 || reads !== 2 || edits.some(t=>t!=="Chưa xác minh được thanh toán.\n/ticket "+refs[0])) {
  throw Error("expected one recovery read per tap with current status");
}
if (refs.length !== 2 || !refs[0] || refs[0] !== refs[1]) {
  throw Error("different receipts");
}
if (editedActions?.inline_keyboard.flat().length!==2) throw Error("missing edited receipt actions");
console.log(JSON.stringify({ref: refs[0], data, shown, markup,
  editedReceipt:{ref:refs[0],shown:edited,markup:editedActions}}));
