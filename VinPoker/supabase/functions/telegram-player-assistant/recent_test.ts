import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("recent journeys are private, bounded, localized and copy only", async () => {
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
  const id = crypto.randomUUID(), other = crypto.randomUUID();
  const item = { id, bundle: false, start: date };
  let data: unknown = [item, { ...item, id: other, bundle: true }];
  let enabled = false, update = 1, reads = 0, pause = false;
  const replies: {text:string; protect_content:boolean; disable_notification:boolean;
    reply_markup?: {inline_keyboard:{text:string;copy_text:{text:string}}[][]}}[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (method !== "sendMessage") throw Error(method);
    replies.push(JSON.parse(JSON.stringify(payload)));
    return Promise.resolve({ok:true,result:true}) as never;
  });
  const handle = createServerWebhook({
    bot, secret:"fixture", clubId:"A", journeyEnabled:()=>enabled, bundleEnabled:()=>enabled,
  }, (path, init) => {
    const b = JSON.parse(String(init.body));
    if (!path.endsWith("assistant_journey_recent") || b.p_chat!==81 || b.p_bot!==12 ||
      b.p_club!=="A" || b.p_sent!==date) throw Error("scope");
    reads++;
    if (pause) enabled = false;
    return Promise.resolve(Response.json(data));
  });
  const send = (extra:object={}) => handle(new Request("http://localhost",{
    method:"POST", headers:{"X-Telegram-Bot-Api-Secret-Token":"fixture"},
    body:JSON.stringify({update_id:update++,message:{message_id:update,from,chat,date,text:"/journeys",...extra}}),
  }));
  await send();
  enabled = true;
  await send({chat:{...chat,type:"group"}});
  await send({forward_origin:{type:"user"}});
  await send({from:{...from,id:82}});
  await send({text:"/journeys extra"});
  if (reads || replies.length) throw Error("unexpected read");
  for (const [language_code, single, bundle] of [
    ["vi","Đặt riêng","Gói"], ["en","Standalone","Bundle"], ["ja","単独","セット"],
    ["ko","개별","패키지"], ["th","แยก","แพ็กเกจ"], ["zh-CN","单项","套餐"],
  ]) {
    await send({from:{...from,language_code}});
    const p = replies.at(-1), rows = p?.reply_markup?.inline_keyboard;
    if (!rows?.[0][0].text.startsWith(single+" · ") || !rows[1][0].text.startsWith(bundle+" · ") ||
      !rows[0][0].text.endsWith(id.slice(0,8)) || !rows[1][0].text.endsWith(other.slice(0,8))) {
      throw Error("missing localized journey type "+language_code);
    }
    if (!p?.protect_content || !p.disable_notification || rows?.length!==2 ||
      rows[0][0].copy_text.text!=="/journey "+id || rows[1][0].copy_text.text!=="/bundle "+other ||
      JSON.stringify(rows).includes("callback_data")) throw Error("copy commands");
  }
  if (new Set(replies.map(p=>p.text)).size!==6) throw Error("locale");
  for (data of [null, [], [item,item], [item,{...item,id:other,start:-1}],Array.from({length:6},()=>({...item,id:crypto.randomUUID()}))]) {
    await send();
    if (replies.at(-1)?.reply_markup || replies.at(-1)?.text.includes(id)) throw Error("invalid list");
  }
  const count = replies.length;
  data = [item];
  pause = true;
  await send();
  if (enabled || replies.length!==count) throw Error("paused");
});
