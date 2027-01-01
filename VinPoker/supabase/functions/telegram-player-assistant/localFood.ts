import { createCustomerRuntime } from "./customerRuntime.ts";
import { readBotStops } from "./toolRegistry.ts";
import { Bot } from "grammy";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated only");
const bot = new Bot("fixture", {
  botInfo: {
    id: Deno.args[0] === "--ticket" && Deno.args[2] === "different-bot" ? 112 : 111,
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
let rows: { text: string; callback_data: string; copy_text?: {text:string} }[][] = [];
let text = "";
let queuedDeliveries = 0;
let deliveries = 0, deleteQuote = false, replyId = 123;
bot.api.config.use((_prev, method, payload) => {
  const p = JSON.parse(JSON.stringify(payload));
  if (deleteQuote && method === "editMessageText") {
    return Promise.resolve({ok:false, error_code:400, description:"Bad Request: message to edit not found"}) as never;
  }
  if (deleteQuote && method === "sendMessage" && (!p.disable_notification || p.reply_markup || p.chat_id !== 81)) {
    throw Error("unsafe recovery");
  }
  if (p.reply_markup) rows = p.reply_markup.inline_keyboard;
  if (method === "sendMessage" && Deno.args[0] === "--meal-flow" && ["loss","retry-loss"].includes(Deno.args[1]) &&
    (!p.disable_notification || p.chat_id!==81)) throw Error("unsafe meal recovery");
  if (method === "sendMessage" && !p.protect_content) {
    throw Error("unprotected reply");
  }
  if (method === "sendMessage" && Deno.args[0] === "--ticket") {
    if (queues === "resumed" && p.chat_id === 83) {
      if (++queuedDeliveries !== 1 || !p.text?.trim() || p.text.includes("VINREG") || p.text.includes("VND")) {
        throw Error("unexpected support reply");
      }
      return Promise.resolve({ ok: true, result: {
        message_id: 887, chat: { id: 83, type: "private" },
      } }) as never;
    }
    if (p.chat_id !== (Deno.args[2] === "other" ? 82 : 81) || !p.disable_notification) {
      throw Error("wrong private ticket recipient or notification");
    }
    deliveries++;
  }
  if (p.text) text = p.text;
  return Promise.resolve({
    ok: true,
    result: method === "sendMessage" ? { message_id: replyId, chat: { id: p.chat_id, type: "private" } } : true,
  }) as never;
});
const tripMode = ["--read-bundle","--recent-loss", "--recent-trip", "--trip", "--recover-trip", "--confirm-trip", "--replace-ride", "--recover-ride"].includes(Deno.args[0]);
let registrationEnabled = tripMode || (Deno.args[0] === "--ticket" && !!Deno.args[4]) || Deno.args[0] === "--kept";
const clubId = "92000000-0000-4000-8000-000000000001";
const queues = Deno.args[0] === "--ticket" ? Deno.args[5] : undefined;
const pausedTools = readBotStops((key) =>
  key === "VP_AI_PAUSED_TOOLS" && queues === "paused"
    ? "finish_reply,finish_staff_reply,reminder_finish,private_finish" : undefined, clubId);
if (!pausedTools) throw Error("invalid local pause policy");
const app = createCustomerRuntime({
  bot,
  token,
  origin: "http://127.0.0.1:56484",
  clubId,
  pausedTools,
  remindersEnabled: () => queues === "paused",
  privateCampaignsEnabled: () => queues === "paused",
  secret: "fixture",
  enabled: () => true,
  lookupMetricsEnabled: () => true,
  ticketEnabled: () => true,
  registrationEnabled: () => registrationEnabled,
  bundleEnabled: () => true,
  journeyEnabled: () => true,
  menuEnabled: () => true,
  foodOrdersEnabled: () => true,
});
const from = { id: 81, is_bot: false, language_code: "vi" },
  chat = { type: "private", id: 81 };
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
const message = {
  from,
  chat,
  date,
  message_id: 9,
  text: "/menu " + Deno.args[0],
};
async function selectPayment(seq: number, kind: string, expected: string) {
  const buttons = rows.flat();
  if (buttons.length !== 1 || !buttons[0].callback_data.startsWith("vp_bill:" + kind + ":")) throw Error("wrong choices");
  const prompt = { ...message, from: bot.botInfo, message_id: seq, text, has_protected_content: true,
    reply_markup: { inline_keyboard: rows } };
  text = "";
  await send(seq + 1, { callback_query: { id: String(seq), data: buttons[0].callback_data, from, message: prompt } });
  if (text !== expected) throw Error("wrong payment button " + kind);
  text = "";
  await send(seq + 2, { message: { ...message, message_id: seq + 2,
    text: kind === "food" ? "tiền món" : "tiền vé", reply_to_message: prompt } });
  if (text !== expected) throw Error("wrong typed payment " + kind);
}
if (Deno.args[0] === "--meal-repeat") {
  const old = JSON.parse(Deno.args[1]);
  const [button] = old.reply_markup.inline_keyboard.flat();
  if (!old.text.includes("Ghế 4") || !old.text.includes("Đang chờ thanh toán") ||
    !button?.callback_data.startsWith("vp_meal:")) throw Error("missing meal action");
  old.date = date - 600;
  for (const [i, question] of ["", "Món đã giao chưa?", "Đã thanh toán chưa?"].entries()) {
    const seq = (Deno.args[2] === "unlinked" ? 980 : 970) + i;
    replyId = 5000 + seq;
    text = "";
    rows = [];
    await send(seq, question
      ? { message:{...message,message_id:seq,text:question,reply_to_message:old} }
      : { callback_query:{id:String(seq),from,data:button.callback_data,message:old} });
    if (Deno.args[2] === "unlinked") {
      if (String(text) !== "Chưa xác minh được. Hỏi nhân viên trước khi đặt lại." || rows.length) throw Error("revoked meal");
    } else if (text !== "Đã thanh toán\n" + old.text.split("\n")[1] +
      "\n40,000 VND\nLiên hệ nhân viên để xác minh vị trí." ||
      rows.flat()[0]?.callback_data !== button.callback_data) throw Error("stale repeat meal " + i);
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--ticket-repeat") {
  const old = JSON.parse(Deno.args[1]);
  const [status, payment] = old.reply_markup.inline_keyboard[0];
  if (old.text !== "Đã xác nhận đăng ký.\nBàn 8 · Ghế 4" || !status || !payment) throw Error("original seat");
  for (const [i, button] of [status, payment, null].entries()) {
    const seq = (Deno.args[2] === "unlinked" ? 960 : 950)+i;
    replyId = 5000+seq;
    text = "";
    await send(seq, button
      ? { callback_query:{id:String(seq),from,data:button.callback_data,message:old} }
      : { message:{...message,message_id:seq,text:"Tôi ngồi bàn nào?",reply_to_message:old} });
    const current = "Đã xác nhận đăng ký.\nBàn 8 · Ghế 6";
    const expected = Deno.args[2] === "unlinked"
      ? "Không xác minh được vé. Kiểm tra liên kết tài khoản và mã đăng ký."
      : (i === 1 ? "Đã nhận 1,000,000 VND\n" : "") + current;
    if (String(text) !== expected) throw Error("unexpected repeat ticket " + i);
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--bill-before-unlink") {
  const receipt = { chat, message_id: 801, from: bot.botInfo, has_protected_content: true,
    text: "/ticket " + Deno.args[1] + "\n/food " + Deno.args[2] };
  await send(920, { message: { ...message, message_id: 920, text: "Đã thanh toán chưa?", reply_to_message: receipt } });
  if (rows.flat().length !== 2 || !text.includes("khoản nào")) throw Error("missing payment prompt");
  console.log(JSON.stringify({ ...message, from: bot.botInfo, message_id: 921, text,
    has_protected_content: true, reply_markup: { inline_keyboard: rows } }));
  Deno.exit(0);
}
if (Deno.args[0] === "--bill-linked") {
  const prompt = JSON.parse(Deno.args[1]);
  for (const [kind, base] of [["ticket", 930], ["food", 940]] as const) {
    const button = prompt.reply_markup.inline_keyboard.flat().find(
      (b: {callback_data:string}) => b.callback_data.startsWith("vp_bill:" + kind + ":"),
    );
    if (!button) throw Error("missing " + kind);
    for (const typed of [false, true]) {
      const seq = base + Number(typed);
      replyId = 5000 + seq;
      text = "";
      await send(seq, typed
        ? { message: { ...message, message_id: seq, text: button.text, reply_to_message: prompt } }
        : { callback_query: { id: String(seq), from, data: button.callback_data, message: prompt } });
      if (kind === "ticket") {
        if (text !== "Đã nhận 1,000,000 VND\nĐã xác nhận đăng ký.\nBàn 8 · Ghế 6") throw Error("ticket payment after move");
      } else if (!text.startsWith("Đã thanh toán\n") || !text.includes("40,000 VND") ||
        !text.includes("Liên hệ nhân viên để xác minh vị trí.") || /Bàn|Ghế|1,000,000/.test(text)) {
        throw Error("meal payment after move");
      }
    }
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--bill-after-unlink") {
  const prompt = JSON.parse(Deno.args[1]);
  let seq = 922;
  for (const button of prompt.reply_markup.inline_keyboard.flat()) {
    const ticket = button.callback_data.startsWith("vp_bill:ticket:");
    for (const typed of [false, true]) {
      text = "";
      await send(++seq, typed
        ? { message: { ...message, message_id: seq, text: button.text, reply_to_message: prompt } }
        : { callback_query: { id: String(seq), from, data: button.callback_data, message: prompt } });
      if (text !== (ticket ? "Không xác minh được vé. Kiểm tra liên kết tài khoản và mã đăng ký."
        : "Chưa xác minh được. Hỏi nhân viên trước khi đặt lại.")) throw Error("lookup after unlink");
    }
  }
  Deno.exit(0);
}
if (tripMode) {
  let seq = 800;
  const say = (command: string) => send(++seq, {
    message: { ...message, message_id: seq, text: command },
  });
  const button = (prefix: string) => {
    const data = rows.flat().find((b) => b.callback_data.startsWith(prefix))?.callback_data;
    if (!data) throw Error("No button " + prefix + " after " + text.slice(0, 90));
    return {
      callback_query: {
        from, id: String(seq), data,
        message: {
          ...message, text, message_id: seq, from: { id: 111, is_bot: true }, has_protected_content:true,
          reply_markup: { inline_keyboard: rows },
        },
      },
    };
  };
  if (Deno.args[0] === "--replace-ride") {
    seq = 950;
    await say("/book");
    await send(++seq, button("jb_add:"));
    await send(++seq, button("jb_quote"));
    if (!text.includes("Later TEST") || !text.includes("95 VND") || text.includes("Twin")) {
      throw Error("incorrect replacement preview " + text);
    }
    const ride = button("jb_ok:");
    const rideId = ride.callback_query.data.slice(6);
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input).pathname;
      const response = await originalFetch(input, init);
      if (!path.startsWith("/rpc/assistant_journey_")) return response;
      calls.push(path.slice("/rpc/assistant_journey_".length));
      if (calls.length === 1) return response;
      const outcome = await response.json();
      if (!response.ok || outcome?.id !== rideId || outcome.status !== "CONFIRMED" ||
        outcome.confirmed_total !== 95) calls.push("unexpected");
      throw new TypeError("simulated loss of committed response");
    };
    try {
      await send(++seq, ride);
      if (calls.join() !== "status,confirm,status" || !text.endsWith("/journey " + rideId)) {
        throw Error("ride confirmation recovery");
      }
      const retry = button("jb_read:");
      rows = [];
      await send(++seq, retry);
    } finally {
      globalThis.fetch = originalFetch;
    }
    if (calls.join() !== "status,confirm,status,status" || text.includes(rideId) || !text.includes("Không đặt lại") || text.includes("VND") ||
      rows.flat().length !== 1 || rows[0][0].callback_data !== "jb_read:" + rideId) throw Error("ride recovery");
    console.log(JSON.stringify({ride:rideId, warning:button("jb_read:")}));
    Deno.exit(0);
  }
  if (Deno.args[0] === "--recover-ride") {
    const tap = JSON.parse(Deno.args[3]);
    tap.callback_query.message.date = date - 3600;
    replyId = Deno.args[4] === "retry" ? 779 : 778;
    await send(978, tap);
    if (!text.includes(Deno.args[2]) || !text.includes("Later TEST") || !text.includes("95 VND") ||
      !text.includes("/journey " + Deno.args[1]) || rows.length) throw Error("ride button lookup");
    if (Deno.args[4] === "retry") Deno.exit(0);
    seq = 980;
    await say("/journey " + Deno.args[1]);
    if (!text.includes(Deno.args[2]) || !text.includes("Later TEST") || !text.includes("95 VND")) {
      throw Error("ride lookup " + text);
    }
    Deno.exit(0);
  }
  if (Deno.args[0] === "--read-bundle") {
    const tap=JSON.parse(Deno.args[2]);
    tap.callback_query.message.date=date-3600;
    replyId=Deno.args[3]==="retry"?755:754;
    const originalFetch=globalThis.fetch;
    const operations:string[]=[];
    globalThis.fetch=async(input,init)=>{
      const path=new URL(input instanceof Request?input.url:String(input)).pathname;
      if (path.startsWith("/rpc/assistant_bundle_")) operations.push(path.slice("/rpc/assistant_bundle_".length));
      return originalFetch(input,init);
    };
    try { await send(854,tap); } finally { globalThis.fetch=originalFetch; }
    if (operations.join()!=="status" || !text.endsWith("\n/bundle "+Deno.args[1]) ||
      Deno.args.slice(4).some(ref=>!text.includes(ref)) || !/Twin.* · Đã đặt/.test(text) ||
      !/Airport TEST.* · Hết chỗ.*\/book/.test(text) || text.includes("/arrival ") || rows.length)
      throw Error("partial bundle read after restart");
    Deno.exit(0);
  }
  if (Deno.args[0] === "--confirm-trip") {
    const doubleLoss=Deno.args[2]==="double";
    seq = 850;
    await say("/bundle " + Deno.args[1]);
    const confirm = button("bundle:" + Deno.args[1]);
    // Lose only the response, after PostgREST committed the real partial booking.
    const originalFetch = globalThis.fetch;
    let writes = 0, dropped = false, reads = 0;
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url).pathname === "/rpc/assistant_bundle_status") {
        reads++;
        if (doubleLoss && dropped) {
          const response=await originalFetch(input,init);
          if (!response.ok || (await response.json())?.result?.status!=="PARTIALLY_CONFIRMED") reads=-1;
          throw new TypeError("simulated lost status");
        }
      }
      if (new URL(url).pathname !== "/rpc/assistant_bundle_confirm") {
        return originalFetch(input, init);
      }
      writes++;
      const response = await originalFetch(input, init);
      if (!response.ok) return response;
      await response.arrayBuffer();
      dropped = true;
      throw new TypeError("simulated lost booking response");
    };
    try {
      await send(++seq, confirm);
      if (doubleLoss) {
        if (!dropped || writes!==1 || reads!==2 || rows.flat().length!==1 ||
          !text.endsWith("/bundle "+Deno.args[1]) || /VINREG|VND|Twin|Airport/.test(text)) throw Error("unsafe bundle retry");
        const tap=button("bun_rd:"+Deno.args[1]);
        console.log(JSON.stringify(tap));
        Deno.exit(0);
      }
      if (!dropped || writes !== 1 || reads !== 2 || !text.endsWith("\n/bundle " + Deno.args[1]) ||
        !text.includes("VINREG") || !/Twin.* · Đã đặt/.test(text) ||
        !/Airport TEST.* · Hết chỗ.*\/book/.test(text) || text.includes("/arrival ")) {
        throw Error("missing automatic partial receipt");
      }
      const first = text;
      text = "";
      // A second tap on the original preview must use status, without a second write.
      await send(++seq, {
        callback_query: { ...confirm.callback_query, id: String(seq) },
      });
      if (writes !== 1 || Number(reads) !== 3 || text !== first) throw Error("replayed booking confirmation");
    } finally {
      globalThis.fetch = originalFetch;
    }
    if (
      !text.includes("VINREG") || !/Twin.* · Đã đặt/.test(text) ||
      !/Airport TEST.* · Hết chỗ.*\/book/.test(text) ||
      text.includes("/arrival ")
    ) {
      throw Error("partial receipt " + text);
    }
    Deno.exit(0);
  }
  if (Deno.args[0] === "--recent-loss") {
    seq = 1600;
    await say("/journeys");
    const [bundle, replacement, order, ref, room, sold] = Deno.args.slice(1);
    const latest = (label: string) => rows.flat().find(b => b.text.startsWith(label + " · "))?.copy_text?.text;
    const rideCommand = latest("Đặt riêng"), bundleCommand = latest("Gói");
    if (rideCommand !== "/journey " + replacement || bundleCommand !== "/bundle " + bundle ||
      [ref, room, sold, order].some(value => text.includes(value))) throw Error("recent trip types");
    rows = [];
    text = "";
    await say(rideCommand);
    if (![order, "Later TEST", "95 VND"].every(value => text.includes(value)) ||
      [ref, room, sold].some(value => text.includes(value)) ||
      rows.flat().some(b => b.callback_data?.startsWith("jb_ok:"))) throw Error("replacement lookup");
    rows = [];
    text = "";
    await say(bundleCommand);
    if (![ref, room, sold, "Hết chỗ", "Twin"].every(value => text.includes(value)) ||
      text.includes(order) || rows.flat().some(b => b.callback_data?.startsWith("bundle:"))) {
      throw Error("original partial receipt");
    }
    Deno.exit(0);
  }
  if (Deno.args[0] === "--recent-trip") {
    seq = 1500;
    await say("/journeys");
    const commands = rows.flat().map(button => button.copy_text?.text);
    const expected = "/bundle " + Deno.args[1];
    if (commands.filter(command => command === expected).length !== 1 ||
      commands.includes("/journey " + Deno.args[1]) || text.includes(Deno.args[2])) {
      throw Error("bundle missing or exposed in recent list");
    }
    rows = [];
    text = "";
    await say(commands.find(command => command === expected)!);
    if (!Deno.args.slice(2).every(id => text.includes(id)) ||
      rows.flat().some(button => button.callback_data?.startsWith("bundle:"))) {
      throw Error("recent bundle did not restore original receipt");
    }
    Deno.exit(0);
  }
  if (Deno.args[0] === "--recover-trip") {
    seq = 900;
    await say("/bundle " + Deno.args[1]);
    const askSeat = Deno.args.at(-1) === "--ask-seat";
    if (!Deno.args.slice(2, askSeat ? -1 : undefined).every((id) => text.includes(id))) {
      throw Error("missing recovered identifiers " + text.slice(0, 350));
    }
    if (askSeat) {
      const receipt = {
        chat, message_id: 902, from: bot.botInfo, has_protected_content: true, text,
      };
      await send(1106, {
        message: { ...message, message_id: 1106, text: "Tôi ngồi bàn nào, ghế nào?", reply_to_message: receipt },
      });
      if (String(text) !== "Đã xác nhận đăng ký.\nBàn 8 · Ghế 6") throw Error("stale receipt seat");
      await send(1107, {
        message: { ...message, message_id: 1107, text: "Đã thanh toán chưa?", reply_to_message: receipt },
      });
      if (!text.includes("khoản nào") || text.includes("Ghế 6")) throw Error("unscoped payment");
      await selectPayment(1108, "ticket", "Đã nhận 1,100,000 VND\nĐã xác nhận đăng ký.\nBàn 8 · Ghế 6");
      await send(1111, {
        message: { ...message, message_id: 1111, text: "Xe đón lúc mấy giờ?", reply_to_message: receipt },
      });
      if (!text.includes("Airport TEST") || !text.includes("/arrival ") || text.includes("VINREG") ||
        !Deno.args.slice(3, -1).every(order => text.includes(order))) throw Error("ride lookup");
    }
    Deno.exit(0);
  }
  if (Deno.args[1] === "fresh-registration") {
    seq = 1000;
    await say("/register");
    await send(++seq, button("vp_pick:"));
    const accept = button("vp_confirm:");
    await send(++seq, accept);
    if (!text.includes("/ticket VINREG")) throw Error("new binding registration failed");
    console.log(accept.callback_query.data.split(":")[1]);
    Deno.exit(0);
  }
  if (Deno.args[1] === "stale-registration") {
    const callback = JSON.parse(Deno.args[2]);
    await send(Number(Deno.args[3]), callback);
    if (text !== "Không thể xác nhận. Kiểm tra liên kết và yêu cầu báo giá mới.") {
      throw Error("previous account registration button was not denied");
    }
    Deno.exit(0);
  }
  await say("Lịch giải ngày mai?");
  if (await app.dispatchOne() !== "accepted" ||
    !/Main TEST · \d{4}-\d\d-\d\d 16:30 Asia\/Ho_Chi_Minh/.test(text)) {
    throw Error("missing approved calendar " + text);
  }
  await say("/register");
  if (!text.includes("Main TEST") && !JSON.stringify(rows).includes("Main TEST")) {
    throw Error("missing schedule " + text);
  }
  await send(++seq, button("vp_pick:"));
  if (Deno.args[1] === "registration-preview") {
    console.log(JSON.stringify(button("vp_confirm:")));
    Deno.exit(0);
  }
  button("vp_confirm:");
  await say("/book");
  for (let i = 0; i < 3; i++) await send(++seq, button("jb_add:"));
  await send(++seq, button("jb_quote"));
  button("jb_ok:");
  await say("/bundle");
  await send(++seq, button("bun_pick:register"));
  const expected = ["Main TEST", "Twin", "Airport TEST", "1,101,080 VND"];
  if (!expected.every((part) => text.includes(part))) {
    throw Error("incomplete bundle preview " + text.slice(0, 320));
  }
  const accept = button("bundle:");
  const id = accept.callback_query.data.slice(7);
  if (Deno.args[1] === "preview") {
    console.log(id);
    Deno.exit(0);
  }
  await Promise.all([send(++seq, accept), send(++seq, {
    callback_query: { ...accept.callback_query, id: String(seq) },
  })]);
  if (!text.includes("VINREG")) throw Error("missing confirmation " + text);
  console.log(id);
  Deno.exit(0);
}
if (Deno.args[0] === "--ticket") {
  const [, code, state, update] = Deno.args;
  async function verifyQueues() {
    if (queues === "paused") {
      const results = [await app.dispatchOne(), await app.dispatchStaffOne(),
        await app.dispatchReminder(), await app.dispatchPrivateOne(crypto.randomUUID())];
      if (!results.every((result) => result === "disabled")) throw Error("paused queue received work");
    } else if (queues === "resumed") {
      const expected = deliveries === 0 ? "accepted" : "empty";
      if (await app.dispatchOne() !== expected || queuedDeliveries !== 1 ||
        await app.dispatchStaffOne() !== "empty") {
        throw Error("unexpected queued delivery after restart");
      }
    }
  }
  await verifyQueues();
  const id = state === "other" ? 82 : 81;
  if (Deno.args[5] === "scope") replyId = 5000 + Number(update);
  await send(Number(update), {
    message: {
      ...message,
      message_id: Number(update),
      date: state === "undated" ? undefined : state === "future" ? date+60 :
        state === "before-link" ? date-60 : date,
      from: { ...from, id },
      chat: { ...chat, id },
      ...(state === "revoked" ? {
        reply_to_message: { chat, message_id: 123, from: bot.botInfo, has_protected_content: true, text: "/ticket " + code },
      } : {}),
      text: state === "revoked" ? "Tôi ngồi ghế nào?" : state === "service-moved" || state === "other"
        ? "Tôi ngồi bàn nào, ghế nào? " + code
        : state === "trip-partial" ? code + " đã thanh toán chưa?" : "/ticket " + code,
    },
  });
  const expected = new Map([
    ["trip-unpaid", "Chưa xác minh được thanh toán."],
    ["trip-partial", "Đã thanh toán một phần.\nĐã nhận 400,000 VND\nCòn thiếu 700,000 VND"],
    ["partial", "Đã thanh toán một phần.\nĐã nhận 400,000 VND\nCòn thiếu 600,000 VND"],
    ["cancelled", "Lượt re-entry đã bị hủy.\nCần thu ngân kiểm tra. Không chuyển thêm tiền."],
    ["hold", "Đã nhận yêu cầu hoàn tiền. Chưa hoàn tiền.\nCần thu ngân kiểm tra. Không chuyển thêm tiền."],
    ["cleared", "Floor đã xác nhận. Đang chờ thu ngân hoàn tiền.\nCần thu ngân kiểm tra. Không chuyển thêm tiền."],
    ["refunded", "Đã hoàn tiền."],
    ["waiting", "Đã nhận đủ tiền, đang chờ ghế. Không cần thanh toán thêm."],
    ["service", "Đã xác nhận đăng ký.\nBàn 8 · Ghế 4"],
    ["service-moved", "Đã xác nhận đăng ký.\nBàn 8 · Ghế 6"],
    ["revoked", "Không xác minh được vé. Kiểm tra liên kết tài khoản và mã đăng ký."],
    ["original", "Đã xác nhận đăng ký.\nBàn 7 · Ghế 4"],
    [
      "excess",
      "Đã xác nhận đăng ký.\nCần thu ngân kiểm tra. Không chuyển thêm tiền.\nChưa xác minh được ghế. Vui lòng hỏi thu ngân.",
    ],
    [
      "excess-current",
      "Đã xác nhận đăng ký.\nCần thu ngân kiểm tra. Không chuyển thêm tiền.\nBàn 7 · Ghế 6",
    ],
    ["moved", "Đã xác nhận đăng ký.\nBàn 7 · Ghế 6"],
    [
      "review",
      "Đã xác nhận đăng ký.\nChưa xác minh được ghế. Vui lòng hỏi thu ngân.",
    ],
    [
      "other",
      "Không xác minh được vé. Kiểm tra liên kết tài khoản và mã đăng ký.",
    ],
  ]);
  expected.set("scope-cancelled",expected.get("cancelled")!);
  expected.set("scope-moved",expected.get("moved")!);
  for (const denied of ["before-link","future","different-bot","unknown"]) {
    expected.set(denied,expected.get("other")!);
  }
  for (const invalid of ["malformed","undated"]) {
    expected.set(invalid,"Trả lời tin xác nhận có dòng /ticket hoặc gửi /ticket kèm mã VINREG hoặc REENTRY- của bạn.");
  }
  if (deliveries !== 1 || text !== expected.get(state)) throw Error("ticket mismatch " + state);
  if (state === "service" && queues === "paused") {
    console.log(JSON.stringify({ ...message, from:bot.botInfo, message_id:901, text,
      has_protected_content:true, reply_markup:{inline_keyboard:rows} }));
  }
  const states = ["partial", "waiting", "moved", "refunded", "cancelled", "hold", "cleared"];
  const index = states.indexOf(state);
  if (index >= 0) {
    // Reply to the original protected receipt even after a move or a refund.
    const probes = [
      ["vi", "Cho mình hỏi mình ngồi ghế số mấy ạ?",
        "Đã thanh toán một phần.\nĐã nhận 400,000 VND\nCòn thiếu 600,000 VND",
        "Đã nhận đủ tiền, đang chờ ghế. Không cần thanh toán thêm.",
        "Đã xác nhận đăng ký.\nBàn 7 · Ghế 6", "Đã hoàn tiền."],
      ["en", "Which seat am I in?",
        "Partially paid.\nReceived 400,000 VND\nOutstanding 600,000 VND",
        "Paid in full. Waiting for a seat. No further payment needed.",
        "Registration confirmed.\nTable 7 · Seat 6", "Refunded."],
      ["zh-CN", "请问我坐哪一桌？",
        "已部分付款。\n已收 400,000 VND\n待付 600,000 VND",
        "已付清，等待座位。无需再次付款。",
        "报名已确认。\n桌号 7 · 座位 6", "已退款。"],
      ["ja", "私の席は何番ですか？",
        "一部入金済みです。\n入金済み 400,000 VND\n残額 600,000 VND",
        "全額支払い済み、席待ちです。追加支払いは不要です。",
        "登録確定済みです。\nテーブル 7 · 席 6", "返金済みです。"],
      ["ko", "제 좌석 번호는 몇 번인가요?",
        "일부 결제되었습니다.\n수납액 400,000 VND\n잔액 600,000 VND",
        "결제 완료, 좌석 배정 대기 중입니다. 추가 결제는 필요 없습니다.",
        "등록이 확정되었습니다.\n테이블 7 · 좌석 6", "환불되었습니다."],
      ["th", "ผมนั่งโต๊ะไหนครับ",
        "ชำระบางส่วนแล้ว\nรับแล้ว 400,000 VND\nยอดคงเหลือ 600,000 VND",
        "ชำระครบแล้ว รอที่นั่ง ไม่ต้องจ่ายเพิ่ม",
        "ยืนยันการลงทะเบียนแล้ว\nโต๊ะ 7 · ที่นั่ง 6", "คืนเงินแล้ว"],
    ];
    const refundProbes = [
      ["Lượt re-entry đã bị hủy.", "Đã nhận yêu cầu hoàn tiền. Chưa hoàn tiền.",
        "Floor đã xác nhận. Đang chờ thu ngân hoàn tiền.", "Cần thu ngân kiểm tra. Không chuyển thêm tiền."],
      ["Re-entry cancelled.", "Refund requested. No refund has been issued yet.",
        "Floor clearance complete. Waiting for the cashier to issue the refund.", "Ask the cashier to review. Do not pay again."],
      ["再次报名已取消。", "已收到退款申请，尚未退款。", "现场主管已确认，等待收银员退款。", "请联系收银员核实，勿重复付款。"],
      ["リエントリーはキャンセルされました。", "返金申請を受け付けました。まだ返金されていません。",
        "フロアの確認が完了し、会計担当者の返金処理を待っています。", "受付にご確認ください。再度支払わないでください。"],
      ["재참가 등록이 취소되었습니다.", "환불 요청이 접수되었습니다. 아직 환불되지 않았습니다.",
        "플로어 확인이 완료되어 계산대의 환불 처리를 기다리고 있습니다.", "직원에게 확인하세요. 다시 결제하지 마세요."],
      ["ยกเลิกการลงทะเบียนซ้ำแล้ว", "ได้รับคำขอคืนเงินแล้ว ยังไม่ได้คืนเงิน",
        "ผู้ดูแลการแข่งขันตรวจสอบแล้ว รอแคชเชียร์คืนเงิน", "โปรดให้แคชเชียร์ตรวจสอบ อย่าจ่ายซ้ำ"],
    ];
    for (const [i, [language_code, question, ...answers]] of probes.entries()) {
      const [cancelled, requested, cleared, advice] = refundProbes[i];
      answers.push(...[cancelled, requested, cleared].map(label => label + "\n" + advice));
      const next = 10000 + index * 10 + i;
      text = "";
      await send(next, { message: {
        ...message, message_id: next, from: { ...from, language_code }, text: question,
        reply_to_message: { chat, message_id: 123, from: bot.botInfo, has_protected_content: true,
          text: (state === "moved" ? "Bàn 7 · Ghế 4\n" : "") + "/ticket " + code },
      } });
      if (deliveries !== i + 2 || text !== answers[index]) {
        throw Error("receipt reply mismatch " + state + " " + language_code);
      }
    }
    const progress = [
      ["Đã hoàn tiền chưa?", "Chưa xác minh được trạng thái hoàn tiền. Vui lòng hỏi thu ngân."],
      ["Has my refund been issued?", "Refund status unverified. Please ask the cashier."],
      ["退款到账了吗？", "尚未核实退款状态。请咨询收银员。"],
      ["返金されましたか？", "返金状況を確認できません。会計スタッフにお尋ねください。"],
      ["환불됐나요?", "환불 상태를 확인할 수 없습니다. 계산대 직원에게 문의해 주세요."],
      ["คืนเงินหรือยังคะ", "ยังยืนยันสถานะการคืนเงินไม่ได้ โปรดสอบถามแคชเชียร์"],
    ];
    for (const [i, [question, unknown]] of progress.entries()) {
      const [language_code,,,,,paid] = probes[i];
      const [,requested,cleared,advice] = refundProbes[i];
      const expectedRefund = state === "refunded" ? paid :
        state === "hold" ? requested + "\n" + advice :
        state === "cleared" ? cleared + "\n" + advice : unknown;
      const next = 11000 + index * 10 + i;
      text = "";
      await send(next, {message:{
        ...message, message_id: next, from: {...from,language_code}, text: question,
        reply_to_message: {chat,message_id:123,from:bot.botInfo,has_protected_content:true,text:"/ticket " + code},
      }});
      if (deliveries !== probes.length + i + 2 || text !== expectedRefund) {
        throw Error("refund status mismatch " + state + " " + language_code);
      }
    }
    if (state === "moved" || state === "waiting") {
      const received = Deno.args[4] ? "1,100,000 VND" : "1,000,000 VND";
      const payments = [
        ["Đã thanh toán chưa?", "Đã nhận"], ["Have I paid?", "Received"],
        ["我付款了吗？", "已收"], ["支払いは完了していますか？", "入金済み"],
        ["결제가 완료됐나요?", "수납액"], ["ชำระเงินแล้วหรือยัง", "รับแล้ว"],
      ];
      for (const [i, [question, label]] of payments.entries()) {
        const language_code = probes[i][0];
        const before: number = deliveries;
        for (const direct of [false, true]) {
          const next = (state === "waiting" ? 12100 : 12000) + 2 * i + Number(direct);
          replyId = 5000 + next;
          text = "";
          await send(next, {message:{
            ...message, message_id:next, from:{...from,language_code},
            ...(direct ? {text:question + " " + code} : {text:question, reply_to_message:{
              chat, message_id:123, from:bot.botInfo, has_protected_content:true,
              text:(state === "moved" ? "Bàn 7 · Ghế 4\n" : "") + "/ticket " + code,
            }}),
          }});
          if (deliveries !== before + 1 + Number(direct) ||
            text !== label + " " + received + "\n" + probes[i][2+index]) {
            throw Error("payment mismatch " + state + " " + language_code);
          }
        }
      }
    }
    console.log("PASS receipt " + state + " vi en zh-CN ja ko th");
  }
  await verifyQueues();
  if (Deno.args[4]) {
    const ticket = expected.get(state);
    const before = deliveries;
    const seq = Number(update) + 100;
    await send(seq, { message: { ...message, message_id: seq, text: "/bundle " + Deno.args[4] } });
    if (deliveries !== before + 1 || !text.includes(ticket + "\n/ticket " + code) ||
      text.includes("Đã tạo yêu cầu, chưa xác minh") ||
      (state === "service-moved" && text.includes("Bàn 8 · Ghế 4"))) {
      throw Error("bundle mismatch " + state);
    }
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--pending-keep") {
  const [, id, order] = Deno.args;
  const command = (n: number, text: string) =>
    send(n, { message: { ...message, message_id: n, text } });
  const button = (n: number) => ({
    callback_query: {
      from,
      id: String(n),
      data: rows[0][0].callback_data,
      message: {
        chat,
        date,
        from: { id: 111, is_bot: true },
        message_id: n,
        text,
        reply_markup: { inline_keyboard: rows },
      },
    },
  });
  await command(602, "/tripkeep " + id);
  const old = button(603);
  if (!old.callback_query.data.startsWith("keep:")) {
    throw Error("missing original choice");
  }
  await command(604, "/cancelservice " + order);
  await send(606, button(605));
  await command(607, "/journey " + id);
  if (
    !text.includes("Ch\u1edd CLB") || text.includes("/tripkeep") ||
    !text.includes("/triphelp " + id) || !text.includes("500 VND")
  ) throw Error("pending read");
  rows = [];
  await command(608, "/tripkeep " + id);
  if (text !== "/journey " + id || rows.length) throw Error("pending prompt");
  await send(609, old);
  if (!text.includes("Ch\u01b0a x\u00e1c minh")) throw Error("stale callback");
  Deno.exit(0);
}
if (Deno.args[0] === "--kept") {
  const id = Deno.args[1];
  await send(516, { message: { ...message, text: "/tripkeep " + id } });
  if (!text.includes("ghi nh\u1eadn") || rows.length) {
    throw Error("duplicate prompt");
  }
  for (const cmd of ["/bundle ", "/journey "]) {
    await send(cmd === "/bundle " ? 514 : 515, {
      message: { ...message, text: cmd + id },
    });
    if (
      !text.includes("ghi nh\u1eadn") || text.includes("/tripkeep") ||
      !text.includes("/triphelp " + id)
    ) throw Error("missing saved decision " + cmd);
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--keep") {
  const id = Deno.args[1];
  const lookup = { message: { ...message, text: "/bundle " + id } };
  await send(509, lookup);
  if (text) throw Error("combined receipt disclosed with registration disabled");
  registrationEnabled = true;
  await send(510, lookup);
  if (
    !text.includes("/tripkeep " + id) || !text.includes("/ticket VINREG") ||
    !text.includes("/food ") || !text.includes("Airport")
  ) throw Error("missing combined actions");
  await send(511, {
    message: { ...message, message_id: 10, text: "/tripkeep " + id },
  });
  const callback_query = {
    from,
    id: "keep",
    data: rows[0][0].callback_data,
    message: {
      chat,
      date,
      from: { id: 111, is_bot: true },
      message_id: 101,
      text,
      reply_markup: { inline_keyboard: rows },
    },
  };
  await send(512, { callback_query });
  if (!text.includes("ghi nh\u1eadn")) throw Error("keep failed");
  await send(513, { callback_query });
  if (!text.includes("ghi nh\u1eadn")) throw Error("keep replay failed");
  Deno.exit(0);
}
if (Deno.args[0] === "--request-room" || Deno.args[0] === "--review-room") {
  const [, journey, order] = Deno.args;
  const lookup = { message: { ...message, text: "/bundle " + journey } };
  await send(101, lookup);
  if (
    !text.includes("Twin") || !text.includes("/food ") ||
    !text.includes("40,000 VND")
  ) throw Error("missing bundle service");
  if (Deno.args[0] === "--review-room") {
    if (
      !text.includes("Đã hủy") || text.includes("/cancelservice") ||
      text.includes("500 VND")
    ) throw Error("stale booking");
    console.log(order);
    Deno.exit(0);
  }
  if (!text.includes("/cancelservice " + order)) throw Error("missing action");
  await send(102, {
    message: { ...message, message_id: 100, text: "/cancelservice " + order },
  });
  if (
    !text.includes("Twin") || !text.includes("500 VND") || !text.includes(order)
  ) throw Error("wrong preview");
  const callback_query = {
    from,
    id: "cancel",
    data: rows[0][0].callback_data,
    message: {
      chat,
      date,
      from: { id: 111, is_bot: true },
      message_id: 101,
      text,
      reply_markup: { inline_keyboard: rows },
    },
  };
  await send(103, {
    callback_query: {
      ...callback_query,
      message: { ...callback_query.message, text: "changed" },
    },
  });
  await send(104, lookup);
  if (!text.includes("/cancelservice " + order)) {
    throw Error("accepted changed prompt");
  }
  await Promise.all([
    send(105, { callback_query }),
    send(106, { callback_query }),
  ]);
  await send(107, lookup);
  if (!text.includes("Chờ CLB duyệt hủy") || !text.includes("500 VND")) {
    throw Error("request missing");
  }
  console.log(order);
  Deno.exit(0);
}
if (Deno.args[0] === "--closed-bundle") {
  const [, journey, meal] = Deno.args;
  await send(909, {message: { ...message, text: "/bundle " + journey }});
  const bundle = text;
  await send(910, {message: { ...message, text: "/food " + meal }});
  if (!bundle.includes("Đã hủy") || !text.startsWith("Đã thanh toán\n") ||
      !text.includes("Liên hệ nhân viên") || /Ghế|Bàn/.test(bundle) ||
      !bundle.includes("F&B · " + text + "\n/food " + meal)) throw Error("closed meal status mismatch");
  const expected = text;
  const parent = { chat, message_id: 909, from: bot.botInfo, has_protected_content: true, text: bundle };
  text = "";
  await send(911, { message: { ...message, message_id: 911, text: "Món giao đến bàn nào?", reply_to_message: parent } });
  if (text !== expected) throw Error("stale delivery location");
  text = "";
  await send(912, { message: { ...message, message_id: 912, text: "Đặt phòng chưa?", reply_to_message: parent } });
  if (!text.includes("Đã hủy") || text.includes(meal)) throw Error("stale room status");
  await send(913, { message: { ...message, message_id: 913, text: "Đã thanh toán chưa?", reply_to_message: parent } });
  await selectPayment(914, "food", expected);
  Deno.exit(0);
}
if (Deno.args[0] === "--meal-flow") {
  const [,phase,input,seq,extra] = Deno.args;
  const n = Number(seq);
  if (n >= 2769 && n <= 2775) replyId = 5000+n;
  if (phase==="loss" || phase==="retry-loss") {
    const callback = JSON.parse(input);
    const quote = callback.callback_query.data.split(":")[1];
    const originalFetch = globalThis.fetch;
    const operations: string[] = [];
    globalThis.fetch = async (input,init) => {
      const response = await originalFetch(input,init);
      const path = new URL(response.url).pathname;
      if (!path.startsWith("/rpc/assistant_fnb_")) return response;
      const result = await response.json();
      if (!response.ok || result?.order !== extra || result.total !== 40000) operations.push("unexpected");
      operations.push(path.slice("/rpc/assistant_fnb_".length));
      throw new TypeError("simulated reply loss");
    };
    try {
      await send(n,callback);
    } finally {
      globalThis.fetch = originalFetch;
    }
    const data = rows[0]?.[0]?.callback_data;
    if (operations.join()!==(phase==="loss"?"confirm,status":"status") || !text.includes("Chưa xác minh được đơn món") ||
      /VND|Ghế|Bàn/.test(text) || text.includes(quote) || text.includes(extra) ||
      rows.flat().length!==1 || data!=="vp_meal:"+quote) throw Error("meal recovery warning");
    console.log(JSON.stringify({callback_query:{id:String(n+1),from,data,message:{
      ...message,from:bot.botInfo,message_id:replyId,date:date-600,has_protected_content:true,
      text,reply_markup:{inline_keyboard:rows},
    }}}));
    Deno.exit(0);
  }
  if (phase==="tap" || phase==="peer") {
    const callback = JSON.parse(input);
    if (phase==="peer") {
      callback.callback_query.message.chat.id=82;
      callback.callback_query.from.id=82;
    }
    await send(n,callback);
  } else {
    const command = (phase==="status"?"/food ":"/menu ")+input;
    await send(n,{message:{...message,message_id:n,text:command}});
    if (phase==="quote" || phase==="mixed") {
      const tap = async (i:number,j:number,k:number) => await send(n+k,{
        callback_query:{id:String(n+k),from,data:rows[i][j].callback_data,
          message:{...message,from:bot.botInfo,message_id:n+1,text,reply_markup:{inline_keyboard:rows}}},
      });
      if (!text.includes("Tea · 20,000 VND") || rows.length!==(phase==="mixed"?3:2)) throw Error("meal menu");
      const index = rows.findIndex(row=>row[0].callback_data==="food_minus:"+extra+":0");
      if (index<0) throw Error("missing tea");
      await tap(index,1,1);
      await tap(index,1,2);
      if (phase==="mixed") await tap(1-index,1,3);
      await tap(rows.length-1,0,4);
      if (phase==="quote") {
        const data = rows[0]?.[0]?.callback_data;
        if (!data?.startsWith("food_ok:") || !text.includes("Σ 40,000 VND") || !text.includes("Bàn 7 · Ghế 4"))
          throw Error("wrong cart");
        console.log(JSON.stringify({callback_query:{id:String(n+5),from,data,
          message:{...message,from:bot.botInfo,message_id:n+1,text,reply_markup:{inline_keyboard:rows}}}}));
        Deno.exit(0);
      }
    }
  }
  console.log(JSON.stringify({text,buttons:rows.flat().map(b=>b.callback_data)}));
  Deno.exit(0);
}
if (Deno.args[0] === "--replay-food") {
  const callback = JSON.parse(Deno.args[1]);
  const id = callback.callback_query.data.split(":")[1];
  await send(Number(Deno.args[3]), callback);
  if (!text.startsWith("Đã thanh toán\n") || !text.includes("40,000 VND") ||
      !text.endsWith("/food " + id) || rows.length) throw Error("stale payment on replay");
  if (Deno.args[2] === "moved"
    ? /Ghế|Bàn/.test(text) || !text.includes("Liên hệ nhân viên để xác minh vị trí.")
    : !text.includes("Bàn 8 · Ghế 4")) throw Error("stale seat on replay");
  Deno.exit(0);
}
if (Deno.args[0] === "--stale-confirm") {
  const callback = JSON.parse(Deno.args[1]);
  await send(906, callback);
  if (text !== "Chưa xác minh được. Hỏi nhân viên trước khi đặt lại.") {
    throw Error("stale confirmation disclosed order");
  }
  Deno.exit(0);
}
if (Deno.args[0] === "--service-status") {
  const [, id, state, update] = Deno.args;
  await send(Number(update), {
    message: { ...message, message_id: Number(update), text: "/food " + id },
  });
  if (state === "revoked") {
    if (text !== "Chưa xác minh được. Hỏi nhân viên trước khi đặt lại.") {
      throw Error("private food after unlink");
    }
  } else if (!text.includes("Đã thanh toán") ||
    !text.includes("Liên hệ nhân viên để xác minh vị trí.") ||
    /Ghế|Bàn/.test(text)) throw Error("unsafe delivery location");
  Deno.exit(0);
}
const closed = Deno.args[0] === "--closed";
let quote = Deno.args[1];
let replay: unknown, recovered = "";
if (!closed) {
  const pending = Deno.args[1] === "--pending-food";
  await send(pending ? 41 : 1, { message });
  if (!text.includes("Tea") || !text.includes(pending ? "Ghế 6" : "Ghế 4") || rows.length !== 2) {
    throw Error("menu");
  }
  const cancel = Deno.args[1] === "--cancel";
  const joint = cancel || Deno.args[1] === "--bundle";
  const click = (i: number, j: number) => {
    return {
      callback_query: {
        id: "test",
        from,
        data: rows[i][j].callback_data,
        message: {
          ...message,
          message_id: pending ? 42 : cancel ? 19 : joint ? 21 : 10,
          text,
          from: { id: 111, is_bot: true },
          reply_markup: { inline_keyboard: rows },
        },
      },
    };
  };
  await send(pending ? 42 : 2, click(0, 1));
  await send(pending ? 43 : 3, click(0, 1));
  await send(pending ? 44 : 4, click(1, 0));
  const confirm = click(0, 0);
  quote = confirm.callback_query.data.split(":")[1];
  if (!text.includes("40,000 VND") || !text.includes("/food " + quote)) {
    throw Error("quote");
  }
  if (pending) {
    console.log(JSON.stringify(confirm));
    Deno.exit(0);
  }
  if (joint) {
    await send(30, {
      message: { ...message, message_id: 22, text: "/bundle food" },
    });
    if (!text.includes("40,500 VND") || !text.includes("Twin")) {
      throw Error("missing bundle");
    }
    const accept = click(0, 0), id = accept.callback_query.data.slice(7);
    if (cancel) {
      await send(31, {
        message: { ...message, message_id: 23, text: "/bundle " + id },
      });
      const decline = click(1, 0);
      await send(32, decline);
      if (!text.includes("Đã hủy báo giá")) throw Error("cancel");
      await send(33, accept);
      if (!text.includes("Đã hủy báo giá")) throw Error("stale accept");
      await send(34, confirm);
      if (text !== "/bundle " + id) throw Error("old food confirmation");
      for (
        const lookup of ["/bundle " + id, "/food " + quote, "/journey " + id]
      ) {
        text = "";
        await send(35 + lookup.length, {
          message: { ...message, message_id: 30 + lookup.length, text: lookup },
        });
        if (!text.includes("Đã hủy báo giá")) {
          throw Error("cancelled lookup " + lookup.split(" ")[0]);
        }
      }
      console.log(id);
      Deno.exit(0);
    }
    await send(31, confirm);
    if (text !== "/bundle " + id) {
      throw Error("standalone food accepted after grouping");
    }
    await send(32, accept);
    if (!text.includes("/food " + quote) || !text.includes("Twin")) {
      throw Error("bundle acknowledgment");
    }
    if (!text.includes("F&B · Đang chờ thanh toán") || !text.includes("Ghế 4")) {
      throw Error("missing verified meal destination");
    }
    deleteQuote = true;
    text = "";
    await send(34, accept);
    deleteQuote = false;
    if (text !== "/bundle " + id) throw Error("missing bundle lookup");
    await send(35, {
      message: { ...message, message_id: 24, text },
    });
    if (!text.includes("/food " + quote) || !text.includes("Twin")) {
      throw Error("bundle recovery");
    }
    console.log(id);
    Deno.exit(0);
  }
  const fetchReal = globalThis.fetch;
  let dropped = 0, reads = 0;
  globalThis.fetch = async (...args) => {
    const r = await fetchReal(...args);
    if (r.url.endsWith("/rpc/assistant_fnb_status") && r.ok) reads++;
    if (r.url.endsWith("/rpc/assistant_fnb_confirm") && r.ok) {
      await r.text();
      dropped++;
      throw Error("simulated network loss");
    }
    return r;
  };
  try {
    await Promise.all([send(5, confirm), send(6, confirm)]);
  } finally {
    globalThis.fetch = fetchReal;
  }
  if (
    dropped !== 2 || reads !== 2 || !text.endsWith("/food " + quote) ||
    !text.startsWith("Đang chờ thanh toán\n") || !text.includes("Ghế 4") || rows.length
  ) throw Error("lost response not recovered");
  recovered = text;
  replay = confirm;
  deleteQuote = true;
  text = "";
  await send(8, confirm);
  deleteQuote = false;
  if (text !== "/food " + quote) throw Error("missing order lookup");
}
await send(9, {
  message: { ...message, message_id: 11, text: closed ? "/food " + quote : text },
});
if (
  !text.includes("40,000 VND") || !text.includes("Đang chờ thanh toán") ||
  text.includes("Ghế 4") === closed || text.includes("fixture")
) throw Error("status");
if (closed && !text.includes("Liên hệ nhân viên")) {
  throw Error("location review");
}
if (!closed && recovered !== text + "\n/food " + quote) throw Error("recovery differs from status");
console.log(Deno.args[1] === "--capture-food" ? JSON.stringify({ quote, replay, meal: {
  ...message, message_id: replyId, from: bot.botInfo, has_protected_content: true, text, reply_markup: { inline_keyboard: rows },
} }) : quote);
