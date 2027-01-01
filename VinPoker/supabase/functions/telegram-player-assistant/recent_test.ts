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
    return Promise.resolve({ok:true,result:{chat,message_id:replies.length}}) as never;
  });
  const older:string[]=[];
  const metrics:number[]=[];
  let measure = false;
  const handle = createServerWebhook({
    lookupMetricsEnabled:()=>measure, bot, secret:"fixture", clubId:"A", journeyEnabled:()=>enabled, bundleEnabled:()=>enabled,
  }, (path, init) => {
    const b = JSON.parse(String(init.body));
    if (path.endsWith("assistant_lookup_accepted")) {
      if (b.p_club!=="A" || b.p_chat!==81 || b.p_bot!==12 || b.p_kind!=="journey" ||
        b.p_update!==update-1 || b.p_message!==replies.length) throw Error("metric scope");
      metrics.push(b.p_message);
      return Promise.resolve(Response.json(true));
    }
    if (path.endsWith("assistant_journey_older")) older.push(b.p_journey);
    else if(!path.endsWith("assistant_journey_recent"))throw Error("unknown list");
    if (b.p_chat!==81 || b.p_bot!==12 ||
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
  const firstFive=Array.from({length:5},()=>({...item,id:crypto.randomUUID()}));
  const cursor=firstFive[4].id;
  const more="/journeys "+cursor;
  const labels=new Set<string>();
  for(const language_code of ["vi","en","ja","ko","th","zh-CN"]){
    data=[...firstFive.slice(0,4),{...firstFive[4],more:true}];
    await send({from:{...from,language_code}});
    const buttons=replies.at(-1)?.reply_markup?.inline_keyboard;
    if(buttons?.length!==6 || buttons[5][0].copy_text.text!==more || JSON.stringify(buttons).includes("callback_data"))
      throw Error("missing continuation");
    labels.add(buttons[5][0].text);
    data=[item];
    await send({from:{...from,language_code},text:more});
    const last=replies.at(-1);
    if(!last?.protect_content || !last.disable_notification || last.reply_markup?.inline_keyboard.length!==1 ||
       last.reply_markup.inline_keyboard[0][0].copy_text.text!=="/journey "+id)throw Error("earlier page");
  }
  if(labels.size!==6 || older.join()!==Array(6).fill(cursor).join())throw Error("page scope");
  const before=replies.length;
  for(const extra of [{text:more+" x"},{text:more,chat:{...chat,type:"group"}},{text:more,forward_origin:{type:"user"}}])
    await send(extra);
  if(replies.length!==before || older.length!==6)throw Error("non-private continuation");
  for(data of [[{...item,more:true}],[{...item,more:1}],[firstFive[4]],null]){
    await send({text:more});
    if(replies.at(-1)?.reply_markup || replies.at(-1)?.text.includes(cursor))throw Error("invalid continuation");
  }
  measure=true;
  const hints=new Set<string>();
  for(const language_code of ["vi","en","ja","ko","th","zh-CN"]){
    for(data of [[],null,[firstFive[4]],[item]]){
      const prior=metrics.length, count=replies.length;
      await send({from:{...from,language_code},text:more});
      const reply=replies.at(-1);
      const valid=Array.isArray(data) && data[0]===item;
      if(replies.length!==count+1 || !reply?.protect_content || !reply.disable_notification ||
        !reply.text.endsWith("/journeys") || JSON.stringify(reply).includes(cursor) ||
        !!reply.reply_markup!==valid) throw Error("missing private restart "+language_code);
      if(metrics.length!==prior+Number(valid))throw Error("history metric");
      if(!Array.isArray(data))hints.add(reply.text.split("\n").at(-1)!);
    }
  }
  if(hints.size!==6)throw Error("restart localization");
  data=firstFive;
  await send();
  if(replies.at(-1)?.reply_markup?.inline_keyboard.length!==5)throw Error("phantom page");
  const count = replies.length;
  data = [item];
  pause = true;
  await send();
  if (enabled || replies.length!==count) throw Error("paused");
});
