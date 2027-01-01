// Replay only the feedback fields from pinned synthetic PG17 snapshots.
// No network. The claim projection and Telegram transport below are simulated.
import { Bot } from "grammy";
import { createOwnerRuntime } from "./ownerRuntime.ts";

const pins = JSON.parse(await Deno.readTextFile(new URL("../../../tests/assistant/acceptance-evidence.json", import.meta.url)));
const files = Object.keys(pins).filter(path => path.endsWith("/owner-windows.json"));
if (files.length !== 1 || Deno.args.length !== 1) throw Error("supply evidence root");
const raw = await Deno.readFile(Deno.args[0] + "/" + files[0]);
const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)),
  b => b.toString(16).padStart(2, "0")).join("");
if (pins[files[0]] !== hash) throw Error("snapshot drift");

type Snapshot = {
  day: string; revision: number; start: string; endExclusive: string; timezone: string;
  activity: { contacts: string[]; answers: string[] };
  feedback: { resolved: string[]; unresolved: string[]; ratings: Record<string,number>; csat: number };
  invitations: Record<string,string[]>;
};
const windows: {n:number; original:Snapshot; following:Snapshot; reread:Snapshot}[] =
  JSON.parse(new TextDecoder().decode(raw));
if (windows.length !== 5) throw Error("missing window");
const club = "92000000-0000-4000-8000-000000000001";

async function deliver(s: Snapshot) {
  const bot = new Bot("offline", {botInfo:{
    id:117,is_bot:true,first_name:"TEST",username:"test_bot",can_join_groups:false,
    can_read_all_group_messages:false,supports_inline_queries:false,
    can_connect_to_business:false,has_main_web_app:false,
  }});
  const steps: string[] = [];
  const attempt = crypto.randomUUID();
  let body = "", buttons = "";
  bot.api.config.use((_prev, method, payload) => {
    steps.push(method);
    if (method !== "sendMessage" || !("text" in payload) || !("protect_content" in payload) ||
      !payload.protect_content || !("reply_markup" in payload) || payload.chat_id !== 81) throw Error("delivery");
    body = payload.text;
    buttons = JSON.stringify(payload.reply_markup);
    return Promise.resolve({ok:true,result:{chat:{type:"private",id:81},message_id:10}}) as never;
  });
  const app = createOwnerRuntime({bot,club,customerBot:111,enabled:()=>true,secret:"fixture"}, (path,init) => {
    const op = path.split("_").pop()!;
    const p = JSON.parse(String(init.body));
    steps.push(op);
    if (p.p_club !== club || p.p_bot !== 117) throw Error("scope");
    if (op === "claim") return Promise.resolve(Response.json({
      club,name:"TEST",bot:117,chat:81,attempt,day:s.day,revision:s.revision,
      contacts:s.activity.contacts.length,answers:s.activity.answers.length,
      resolved:s.feedback.resolved.length,unresolved:s.feedback.unresolved.length,
      csat:s.feedback.csat,ratingCount:Object.keys(s.feedback.ratings).length,
      invitationCounts:Object.fromEntries(Object.entries(s.invitations).map(([k,v])=>[k,v.length])),
    }));
    if (p.p_attempt !== attempt || (op === "authorize" && (p.p_day !== s.day ||
      p.p_revision !== s.revision || p.p_chat !== 81 || p.p_customer_bot !== 111)) ||
      (op === "finish" && p.p_message !== 10)) throw Error("receipt");
    return Promise.resolve(Response.json(true));
  });
  const link = "club=" + club + "&date=" + s.day + "&supportRevision=" + s.revision;
  if (await app.dispatch() !== "accepted" || steps.join() !== "claim,authorize,sendMessage,finish" ||
    !body.endsWith(link + "#support-day") || !buttons.includes(link + "&supportGroup=ratings#support-day") ||
    body.length > 4096 || (body + buttons).includes("991:")) throw Error("broken revision or delivery");
  return {body,buttons};
}

for (const [i, {n,original,following,reread}] of windows.entries()) {
  const hours = (Date.parse(original.endExclusive) - Date.parse(original.start))/3600000;
  if (n !== 391+i*8 || hours !== [24,24,24,23,25][i] ||
    Date.parse(following.start) !== Date.parse(original.endExclusive)) throw Error("window");
  const first = await deliver(original);
  if (!first.body.includes("Lời mời phản hồi trong ngày: 3 · Trả lời trước 06:00: 1 (33,3%)") ||
    !first.body.includes("Chấm sao theo lời mời trước 06:00 · 2 (66,7%)") ||
    !first.body.includes("CSAT · 3,5/5 · 2 lượt đánh giá theo ngày chấm") ||
    first.body.includes("Đánh giá ngoài nhóm")) throw Error("invitation day");
  console.log("PASS T"+(n+4)+" T"+(n+5),original.timezone,hours,"2/3 ratings, CSAT 3.5");
  const next = await deliver(following);
  if (!next.body.includes("Tài khoản có tin CSKH xếp hàng: 1") ||
    !next.body.includes("Chấm sao theo lời mời trước 06:00 · 0 (0%)") ||
    !next.body.includes("Đánh giá ngoài nhóm lời mời trong ngày: 1") ||
    !next.body.includes("CSAT · 1/5 · 1 lượt đánh giá theo ngày chấm")) throw Error("late rating");
  console.log("PASS T"+(n+6),original.timezone,hours,"0/1 ratings, one outside, CSAT 1");
  const prior = await deliver(reread);
  if (first.body !== prior.body || first.buttons !== prior.buttons) throw Error("revision drift");
  console.log("PASS T"+(n+7),original.timezone,hours,"unchanged text and links");
}
