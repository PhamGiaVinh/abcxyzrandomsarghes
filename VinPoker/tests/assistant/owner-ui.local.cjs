const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const root = process.cwd();
const out = fs.mkdtempSync(path.join(require("os").tmpdir(), "vp-owner-"));
const intakeMode = process.argv.includes("--intake");
const botOrders = process.argv.includes("--bot-orders");
const mock = `
let latest=1; export const supabase={rpc:async(name,p)=>{
if(name==="assistant_sla_queue"){
 const row={id:idsForQueue(2),dept:"support",revision:null,zone:null,due:null,
   overdue:null,opened_at:"2026-12-01T07:00:00+07:00",destinations:["cashier"]};
 function idsForQueue(i){return "11111111-1111-4111-8111-"+String(i).padStart(12,"0")}
 return {data:{club:p.p_club,asOf:"2026-12-02T08:00:00+07:00",pending:[row,
   {...row,id:idsForQueue(50),opened_at:"2026-12-02T07:30:00+07:00",due:"2026-12-02T07:45:00+07:00",
      zone:"Asia/Ho_Chi_Minh",revision:1,overdue:true,destinations:["security"]}]}};
}
if(name==="assistant_owner_period"){
 const week=p.p_period==="week",range=p.p_period==="from:2026-11-30";
 return {data:{club:p.p_club,period:range?"range":p.p_period,from:week||range?"2026-11-30":p.p_day,until:p.p_day,
 sources:[...(week||range?[{day:"2026-11-30",revision:week?null:1}]:[]),{day:p.p_day,revision:2}],
 served:week?undefined:{total:14,supportOnly:10,lookupOnly:2,both:2,ticket:4,food:1,journey:2,days:1},
 staffReopen7:week?undefined:{eligible:14,reopened:3,unobserved:2},
 intake:week?undefined:{total:12,verified:7,staff:3,open:1,unknown:1},
 metrics:week?null:{contacts:12,answers:15,verified:8,opened:3,closed:1,backlog:2,registrations:4,rooms:0,rides:1,meals:2}}};
}
const slotId="12345678-1111-4111-8111-000000000001",start="2024-01-02T10:00:00Z";
const visit={slot:slotId,club:"92000000-0000-4000-8000-000000000001",kind:"room",order:"12345678-1111-4111-8111-000000000002",start};
const prior=Array.from({length:3},(_,i)=>"22222222-2222-4222-8222-"+String(i).padStart(12,"0"));
const ids=Array.from({length:18},(_,i)=>"11111111-1111-4111-8111-"+String(i).padStart(12,"0"));
if(name==="assistant_cost_report"){
 const receipt={tariff:"usd-nano-v1/1000/2000",promptNano:1000,completionNano:2000,
   promptTokens:6,completionTokens:2,actualMicros:"10",reservedMicros:"30"};
 return {data:{club:p.p_club,day:p.p_day,currency:"USD",monthToDate:[{
   business_day:p.p_day,dept:"concierge",model:"local-test",calls:3,settled:2,overruns:0,
   actual_micros:"10",held_micros:"70",requests:ids.slice(0,3),usage:{
     [ids[0]]:receipt,[ids[1]]:{...receipt,promptTokens:null,completionTokens:null,actualMicros:null,reservedMicros:"70"},
     [ids[2]]:{...receipt,promptTokens:0,completionTokens:0,actualMicros:"0"}
   }
 }]}};
}
if(name==="assistant_owner_paid_seats")return {data:{
 club:p.p_club,day:p.p_day,revision:p.p_revision,asOf:"2026-12-02T08:30:00+07:00",
 states:Object.fromEntries(ids.slice(0,12).map((id,i)=>[id,i===1?"waiting":i===2?"review":"seated"]))
}};
if(name==="assistant_bot_fees" && p.p_tour===ids[8])return {data:{
  tour:p.p_tour,revision:p.p_revision,asOf:"2026-12-02T10:00:00Z",rake:20000,serviceFee:5000,
  orders:ids.slice(0,7).map((id,i)=>({id,state:i?"review":"verified",movements:i?[]:[ids[9]],
    confirmation:i?null:{kind:"initial",at:"2026-12-01T09:05:00+07:00"},rake:i?null:20000,serviceFee:i?null:5000}))}};
if(name==="get_tour_revenue_buy_close_v1" && p.p_tournament_id===ids[8]){
  const registrationClosedAt="2026-12-01T15:10:00Z";
  return {data:{status:"final",canExport:true,registrationClosedAt,capturedAt:registrationClosedAt,
    snapshot:{tournamentId:ids[8],name:"Main Event",eventDay:"2026-12-01",registrationClosedAt,provisional:false,
      paidBuys:20,uniquePlayers:15,waitingSeatBuys:0,refundedBuys:0,unavailableBuys:0,
      rake:125000,serviceFee:0,platformFee:500,collected:2000000}}};
}
if(name==="assistant_inventory_list")return {data:p.p_from.startsWith("2024-01-01")?[{
 id:slotId,resource:crypto.randomUUID(),club_id:"92000000-0000-4000-8000-000000000001",kind:"room",label:"Twin",capacity:1,reserved:1,price:100,revision:1,starts_at:start}]:[]};
const night={club:"92000000-0000-4000-8000-000000000001",slot:slotId,order:visit.order,start,after:"2024-01-02T23:00:00Z",ready:true,proof:null,receipt:null};
if(name==="assistant_room_night_orders")return {data:[night]};
if(name==="assistant_verify_room_night" && p.p_order===night.order && p.p_slot===slotId && p.p_club==="92000000-0000-4000-8000-000000000001")
 return {data:{...night,receipt:p.p_receipt,proof:ids[11]}};
if(name==="assistant_usage_orders")return {data:[{...visit,used:null,receipt:null}]};
if(name==="assistant_verify_usage")return {data:{...visit,used:p.p_used,receipt:p.p_receipt}};
if(name==="assistant_inventory_save")return {data:{id:crypto.randomUUID(),resource:p.p_resource,club_id:p.p_club,kind:p.p_kind,label:p.p_label,starts_at:new Date(p.p_start).toISOString(),reserved:0,capacity:p.p_capacity,price:p.p_price,revision:1}};
if(name==="assistant_correct_support_day") latest=p.p_expected+1; const version=p.p_revision||latest;
if(name==="assistant_effort_receipt")return {data:{
 club:p.p_club,day:p.p_day,revision:p.p_revision,from:"2026-11-01",until:"2026-11-30",
 cases:[{id:slotId,locale:"vi",kind:"faq",complexity:2,handling:90,rework:10,n:2,samples:ids.slice(2,4),median:100,saved:0},...ids.slice(8).map(id=>({id,locale:"vi",kind:"faq",complexity:1,handling:60,rework:40,
 n:2,samples:ids.slice(0,2),median:75.5,saved:-24.5}))],savedSeconds:-245}};
if(${process.argv.includes("--empty-intake")} && name==="assistant_owner_support")return {data:{
  day:"2026-12-01",revision:1,timezone:"Asia/Ho_Chi_Minh",start:"2026-12-01T06:00:00+07:00",
  endExclusive:"2026-12-02T06:00:00+07:00",generatedAt:"2026-12-02T07:00:00+07:00",
  activity:{contacts:[],answers:[],offers:[],decisions:[],clarifications:[],unconfirmed:[]},
  feedback:{resolved:[],unresolved:[],ratings:{},csat:null},verifiedCases:{},staffRequestRoots:{},
  opened:0,closed:0,assigned:2,waiting:1,uncertainStaff:0,backlog:3,oldestWaitingSeconds:91000,
  sources:{opened:[],closed:[],assigned:ids.slice(1,3),waiting:[ids[0]],uncertainStaff:[]}}};
return {data:{day:"2026-12-01",privateFollowup:[
 {day:"2026-11-30",complete:false,accepted:ids.slice(0,3),accounts:ids.slice(0,2),responded:[ids[2]]},
 {day:"2026-11-24",complete:true,accepted:[ids[3]],accounts:[ids[3]],responded:[]}
],bundles:{
 counts:{partial:1,review:0,confirmed:1,expired:0,cancelled:0,undated:1},
 sources:{[ids[0]]:{status:"PARTIALLY_CONFIRMED",at:"2026-12-01T06:00:00+07:00"},
 [ids[1]]:{status:"CONFIRMED",at:"2026-12-02T05:59:59+07:00"}},undatedSources:[ids[2]]
},bookings:${botOrders} ? {
  rooms:{[ids[10]]:2}, rides:[ids[11]], review:[ids[12]],
  journeys:{[ids[10]]:ids[13],[ids[11]]:ids[13],[ids[12]]:ids[13]}
} : {rooms:{},rides:[],review:ids.slice(0,3),
  journeys:{[ids[0]]:ids[3],[ids[1]]:ids[3],[ids[2]]:ids[4]},
  reviewEvidence:{[ids[0]]:{kind:"ride",tickets:{[ids[5]]:"open"}},[ids[1]]:{kind:"room",tickets:{[ids[5]]:"open"}},[ids[2]]:{kind:"ride",tickets:{[ids[6]]:"closed"}}}},
  shiftActivity:[{proposal:ids[5],actor:ids[6],workDate:"2026-12-05",revision:4,at:"2026-12-01T12:00:00Z",action:"published",run:ids[7]}],
  assignments:[{id:"101",ticket:ids[3],actor:ids[5],action:"take",carried:false,at:"2026-12-01T12:00:00Z"}],
  flightReview:{asOf:"2026-12-02T00:00:00Z",items:[
    {registration:ids[1],tour:ids[8],reference:"VINREG12345678",bot:true,endedAt:"2026-12-01T10:00:00Z"},
    {registration:ids[2],tour:ids[8],reference:null,bot:false,endedAt:"2026-12-01T10:00:00Z"}]},
  entryCheckins:{people:2,visits:3,groups:[
    [{entry:ids[0],tour:ids[8],at:"2026-12-01T06:00:00+07:00"},{entry:ids[1],tour:ids[8],at:"2026-12-01T07:00:00+07:00"}],
    [{entry:ids[2],tour:ids[9],at:"2026-12-02T05:59:59+07:00"}]]},
  modelCosts:{currency:"USD",unit:"micros",links:{[ids[9]]:{caseId:ids[8],event:"882:5"}},calls:[{request:ids[9],dept:"concierge",model:"local-test",reserved:"350",actual:version===1?null:"225"}]},
  assistedFoodSales:{sales:130000,reversals:0,afterCancellations:130000,priorPeriodReversals:0,review:[],sources:[
    {order:ids[6],ticket:ids[3],reply:ids[4],payment:ids[7],sale:true,cancel:null,amount:130000}]},
  roomAllotment:{capacity:3,reserved:1,matched:true,percent:33.3,slots:[
    {id:ids[12],capacity:3,reserved:1,orders:[ids[10]],start:"2026-12-01T18:00:00Z"}]},
  roomNightsUsed:[{proof:ids[11],order:ids[10],slot:ids[12],start:"2026-12-01T18:00:00Z"}],
  supportAccepted:["882:1"],
  slaAtClose:{counts:{cashier:{late:2,within:1,unrated:0,replied:1},support:{late:0,within:0,unrated:4,replied:0}},
    cases:ids.slice(0,8).map((id,i)=>({id,dept:i<4?"cashier":"support",opened:"2026-12-01T11:00:00Z",
      revision:i<4?1:null,due:i>=4?null:i===2?"2026-12-01T23:00:00Z":"2026-12-01T13:00:00Z",
      reply:i===3?ids[9]:null,at:i===3?"2026-12-01T12:00:00Z":null}))},
  reminderDelivery:["accepted","suppressed","unknown","pending"].map((state,i)=>({
    id:ids[i],state,at:"2026-12-01T17:00:00+07:00"})),
  serviceUsage:{accounts:1,rooms:1,rides:2,roomAccounts:1,rideAccounts:1,bothServices:1,orders:[
    {id:ids[0],journey:ids[1],kind:"room",first:true,firstOfKind:true,used:"2026-12-01T12:00:00Z"},
    {id:ids[2],journey:ids[1],kind:"ride",first:false,firstOfKind:true,used:"2026-12-01T13:00:00Z"},
    {id:ids[3],journey:ids[4],kind:"ride",first:false,firstOfKind:false,used:"2026-12-01T14:00:00Z"}]},foodSales:{sales:0,reversals:120000,afterCancellations:-120000,priorPeriodReversals:120000,review:[],sources:[{order:ids[0],payment:ids[1],cancel:ids[2],sale:false,amount:120000}]},privateCampaigns:{accepted:ids.slice(5,8),accounts:ids.slice(5,7),responded:[ids[7]]},telegramReach:{privatePeers:["882:1"],privateReplies:["882:1"],channelPosts:[ids[4]]},activity:{contacts:["882:1"],answers:["882:1"],offers:${intakeMode?'["882:2"]':'[]'},decisions:[],unconfirmed:[],clarifications:[]},feedback:{resolved:['882:1'],unresolved:[],ratings:{'882:1':4},csat:4},food:{created:ids.slice(0,3),paid:ids.slice(0,2),shipped:[ids[0]],cancelled:[ids[1]]},registrations:{seatCheck:{history:{[ids[2]]:{assignment:ids[13],receipt:ids[14],at:"2026-12-01T09:00:00Z"}},asOf:"2026-12-02T07:00:00+07:00",botPaid:ids.slice(0,7),states:Object.fromEntries(ids.slice(0,12).map((id,i)=>[id,i<2?"waiting":"seated"]))},players:ids.slice(0,8),created:ids,bot:ids.slice(0,7),botTours:Object.fromEntries(ids.slice(0,7).map(id=>[id,ids[8]])),reentries:ids.slice(8),paid:ids.slice(0,12),movements:ids.slice(0,12)},revision:version,correctionReason:version>1?"late_event":undefined,timezone:"Asia/Ho_Chi_Minh",start:"2026-12-01T06:00:00+07:00",endExclusive:"2026-12-02T06:00:00+07:00",generatedAt:"2026-12-02T07:00:00+07:00",verifiedCases:{[slotId]:"882:1"},standaloneCases:{[ids[1]]:{source:"882:1",outcome:"verified"}${intakeMode?', [ids[4]]:{source:"882:2",outcome:"staff"}},intakeHandoffs:{[ids[4]]:ids[8]}':'}'},openCategories:Object.fromEntries(ids.slice(0,8).map((id,i)=>[id,i===1?null:{kind:i===0||i===3?"complaint":"support",event:String(201+i)}])),staffReopen7:{eligible:[prior[0],prior[1]],reopened:{[prior[0]]:ids[0]},unobserved:[prior[2]]},staffRequestRoots:Object.fromEntries(ids.map((id,i)=>[id,i<2?prior[0]:${intakeMode?'i===2?ids[8]:':''}id])),opened:18,closed:10,backlog:8,waiting:3,assigned:5,oldestWaitingSeconds:1510,uncertainStaff:0,sources:{opened:ids,closed:ids.slice(8),waiting:ids.slice(0,3),assigned:ids.slice(3,8),uncertainStaff:[]}}}}};
`;
(async () => {
  console.log(out);
  const result = await esbuild.build({
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter} from 'react-router-dom';
 import Dashboard from './src/ops/digest/OwnerSupportDay';
 import {OwnerDailyDigestView} from './src/ops/digest/OwnerDailyDigestView';
 import {loadOwnerDailyDigestReport} from './src/ops/digest/ownerDailyDigestReadAdapter';
 import {ownerDailyDigestFixtureSource,ownerDailyDigestV2Fixture,OWNER_DIGEST_TEST_CLUB_A} from './src/ops/digest/ownerDailyDigestFixtures';
 const app = createRoot(document.getElementById("root"));
 window.renderDigest = async version => {
   const source = version === 1 ? ownerDailyDigestFixtureSource : {getLatest:async()=>ownerDailyDigestV2Fixture};
   const report = await loadOwnerDailyDigestReport(source,{clubId:OWNER_DIGEST_TEST_CLUB_A,
     reportDate:version===1?"2026-08-10":"2026-10-02"});
   app.render(<OwnerDailyDigestView clubName="TEST" refreshing={false} onRefresh={()=>{}} state={{kind:"ready",report}}/>);
 };
 app.render(<MemoryRouter initialEntries={['/club/admin/daily-digest']}><Dashboard club="92000000-0000-4000-8000-000000000001" day="2026-12-01"/></MemoryRouter>);
 `,
    },
    bundle: true,
    write: false,
    minify: true,
    jsx: "automatic",
    alias: { "@": path.join(root, "src") },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env": JSON.stringify({
        VITE_ASSISTANT_DAILY: "true",
        VITE_ASSISTANT_OWNER: "true",
        VITE_ASSISTANT_INVENTORY: "true",
        MODE: "test",
      }),
    },
    plugins: [{
      name: "fixture",
      setup(build) {
        build.onResolve({
          filter: /^@\/(integrations\/supabase\/client|hooks\/useAuth)$/,
        }, () => ({ path: "mock", namespace: "local" }));
        build.onLoad(
          { filter: /.*/, namespace: "local" },
          () => ({ contents: mock, loader: "ts" }),
        );
      },
    }],
  });
  const config = require("tailwindcss/loadConfig")(
    path.join(root, "tailwind.config.ts"),
  );
  config.content = [
    "src/ops/digest/OwnerSupportDay*.tsx",
    "src/ops/digest/OwnerDailyDigestView.tsx",
    "src/ops/digest/OwnerDigestMetricGrid.tsx",
    "src/components/cashier/SupportInbox.tsx",
    "src/components/ui/{button,card,textarea}.tsx",
  ];
  const css = await require("postcss")([require("tailwindcss")(config)])
    .process(fs.readFileSync("src/index.css", "utf8"), {
      from: "src/index.css",
    });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, height] of [[390, 844], [820, 1180], [1440, 960]]) {
      const page = await browser.newPage({
        viewport: { width, height },
        timezoneId: "Asia/Bangkok",
      });
      page.setDefaultTimeout(4000);
      page.on("pageerror", (e) => console.log(e.message.slice(0, 160)));
      await page.route(
        "**/*",
        (route) =>
          route.request().isNavigationRequest()
            ? route.fulfill({
              contentType: "text/html",
              body: '<div id="root"></div>',
            })
            : route.abort(),
      );
      await page.goto("http://localhost/");
      await page.addStyleTag({ content: css.css });
      await page.addScriptTag({ content: result.outputFiles[0].text });
      await page.getByRole("button", { name: "Xem báo cáo CSKH" }).click();
      if (process.argv.includes("--food-balances")) {
        for (const [label,balance,source] of [
          ["đơn bot tạo","-120.000","bot"],
          ["đơn nhân viên tạo có AI hỗ trợ","130.000","staff"],
        ]) {
          const block = page.getByText("Doanh thu F&B từ "+label,{exact:true}).locator("..");
          await block.getByText("Sau giảm trừ · "+balance+" ₫",{exact:true}).waitFor();
          await block.locator("summary").click();
          if (source === "bot") {
            await block.getByText("Trong đó, đơn thu kỳ trước · 120.000 ₫").waitFor();
            await block.getByText(/^Hủy trong kỳ · /).waitFor();
          } else {
            await block.getByText(/^Phiếu hỗ trợ · /).waitFor();
            await block.getByText(/^Phản hồi nhân viên · /).waitFor();
          }
          if (await block.evaluate(el=>el.scrollWidth>el.clientWidth)) throw Error("balance layout");
          await block.screenshot({path:path.join(out,source+"-balance-"+width+".png")});
        }
        console.log("PASS separate bot and staff F&B balances",width,out);
        await page.close();
        continue;
      }
      if (botOrders) {
        const block = page.getByRole("region", {name:"Đơn bot tạo trong ngày"});
        await block.getByText("12 đơn", {exact:true}).waitFor();
        const counts = await block.locator("dd").allTextContents();
        if (counts.join() !== "7,1,1,3" || await block.locator("li").count()) throw Error("order groups");
        await block.getByText("Xem mã đơn theo dịch vụ").click();
        await block.locator("li").first().waitFor();
        const orders = await block.locator("li").allTextContents();
        const expected = [0,1,2,3,4,5,6,10,11,0,1,2].map(i => "11111111-1111-4111-8111-"+String(i).padStart(12,"0"));
        if (orders.join() !== expected.join()) throw Error("order IDs");
        if (await block.evaluate(el => [el,...el.querySelectorAll("ul")].some(n => n.scrollWidth > n.clientWidth))) {
          throw Error("order layout");
        }
        await block.screenshot({path:path.join(out,"orders-"+width+".png")});
        await block.getByText("Xem mã đơn theo dịch vụ").click();
        await block.locator("li").first().waitFor({state:"detached"});
        console.log("PASS bot orders",width,out);
        await page.close();
        continue;
      }
      if (process.argv.includes("--support-accepted")) {
        const block = page.getByRole("region", { name: "Phản hồi CSKH qua Telegram" });
        await block.getByText("Telegram đã nhận phản hồi CSKH cho 1 tài khoản", {exact:true}).waitFor();
        await block.getByText("Mã phản hồi đại diện").click();
        await block.getByText("882:1", { exact:true }).waitFor();
        if (await block.evaluate(el => el.scrollWidth > el.clientWidth)) throw Error("accepted layout");
        await block.screenshot({path:path.join(out,"support-"+width+".png")});
        console.log("PASS support acceptance",width,out);
        await page.close();
        continue;
      }
      if (process.argv.includes("--sla-cutoff")) {
        const block=page.getByRole("heading",{name:"Hạn phản hồi lúc 06:00",exact:true}).locator("..");
        await block.getByText("Thu ngân · 2 quá hạn · 3 chờ phản hồi",{exact:true}).click();
        await block.getByText("CSKH · 0 quá hạn · 4 chờ phản hồi",{exact:true}).click();
        if (await block.locator("li:visible").count()!==8 ||
          await block.evaluate(el=>[el,...el.querySelectorAll("ul")].some(node=>node.scrollWidth>node.clientWidth)))
          throw Error("SLA layout");
        await block.screenshot({path:path.join(out,"sla-"+width+".png")});
        console.log("PASS SLA cutoff",width,out);
        await page.close();
        continue;
      }
      if (process.argv.includes("--reminders")) {
        const block = page.getByRole("heading",{name:"Lời nhắc lịch giải",exact:true}).locator("..");
        for (const group of ["Telegram đã nhận","Đã chặn gửi","Chưa rõ kết quả","Đang xử lý lúc chốt"]) {
          await block.getByText(group+" · 1",{exact:true}).click();
        }
        if (await block.locator("li:visible").count() !== 4 ||
          await block.evaluate(el => el.scrollWidth > el.clientWidth)) throw Error("Reminder receipt layout");
        await block.screenshot({path:path.join(out,"reminders-"+width+".png")});
        console.log("PASS reminder receipts",width,out);
        await page.close();
        continue;
      }
      if (process.argv.includes("--meter")) {
        await page.getByRole("button",{name:"Xem chi phí AI"}).click();
        await page.getByText("Chi tiết theo model và mã yêu cầu",{exact:true}).click();
        const entry=page.locator("summary").filter({hasText:"local-test"});
        await entry.click();
        const block=entry.locator("..");
        for(const text of ["Đã xác minh token · 2/3 lượt","Tổng đã xác minh · 6 vào · 2 ra",
          "Đã tính · 0,000010 USD","6 token vào · 2 token ra",
          "Chưa xác minh số token","0 token vào · 0 token ra","Đã tính · 0,000000 USD"]){
          await block.getByText(text,{exact:true}).waitFor();
        }
        if(await block.getByText("1 USD vào · 2 USD ra").count()!==3 ||
          await block.evaluate(el=>el.scrollWidth>el.clientWidth+1))throw Error("receipt layout");
        await block.screenshot({path:path.join(out,"meter-"+width+".png")});
        console.log("PASS metered usage",width,out);
        await page.close();
        continue;
      }
      if (process.argv.includes("--empty-intake")) {
        const block=page.getByText("3 phiếu còn tồn lúc 06:00").locator("xpath=../..");
        await block.getByText("0 yêu cầu độc lập qua Telegram").waitFor({timeout:5000});
        await block.getByText(/Không có yêu cầu mới để tính tỷ lệ/).waitFor();
        if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth) ||
          await block.evaluate(el=>el.scrollWidth>el.clientWidth))throw Error("quiet day overflow");
        await block.screenshot({path:path.join(out,"empty-"+width+".png")});
        console.log("PASS empty intake and old backlog",width);
        await page.close();
        continue;
      }
      if (intakeMode) {
        const block=page.getByText("2 yêu cầu độc lập qua Telegram").locator("..");
        await block.getByText("Yêu cầu mới còn mở đã xác định · 1").click();
        await block.getByText("Nhân viên · Nguồn 882:2").waitFor();
        await block.getByText("Chờ nhận · 11111111-1111-4111-8111-000000000002").waitFor();
        await block.getByText("Đã chuyển nhân viên · 1 (50%)").click();
        await block.getByText(/Phiếu gốc · Đã đóng/).waitFor();
        await block.getByText(/Phiếu tiếp nối · Chờ nhận/).waitFor();
        if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth) ||
          await block.evaluate(el=>el.scrollWidth>el.clientWidth))throw Error("handoff overflow");
        await block.screenshot({path:path.join(out,"handoff-"+width+".png")});
        const backlog=page.getByText("8 phiếu còn tồn lúc 06:00");
        await backlog.click();
        await backlog.locator("..").getByText("Từ ngày trước · 0 · Mở trong ngày · 8").waitFor();
        const check=page.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00");
        await check.click();
        const queue=check.locator("..");
        await queue.getByText("Còn chờ phản hồi đầu tiên · 1/8 phiếu tồn lúc 06:00 · Bản 1").waitFor();
        await queue.getByText("CSKH · 0 quá hạn · 1 đang chờ").waitFor();
        await queue.getByRole("button",{name:/Chờ phản hồi lâu nhất · CSKH · 25 giờ/}).click();
        if(!await page.evaluate(()=>document.activeElement.textContent.includes("11111111-1111-4111-8111-000000000002")))
          throw Error("wrong cutoff focus");
        await queue.getByText("Phân SLA · Thu ngân").waitFor();
        if(await queue.getByText("Phân SLA · An ninh").count() ||
          await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth) ||
          await queue.evaluate(el=>el.scrollWidth>el.clientWidth))throw Error("queue scope or overflow");
        await queue.screenshot({path:path.join(out,"cutoff-"+width+".png")});
        await queue.getByRole("button",{name:"Xem hạn phản hồi hiện tại",exact:true}).click();
        await queue.getByRole("button",{name:/Quá hạn lâu nhất · CSKH · 15 phút/}).click();
        if(!await page.evaluate(()=>document.activeElement.textContent.includes("11111111-1111-4111-8111-000000000050")) ||
          await queue.evaluate(el=>el.scrollWidth>el.clientWidth)) throw Error("wrong late ticket or overflow");
        await queue.screenshot({path:path.join(out,"priority-"+width+".png")});
        console.log("PASS intake handoff, current SLA intersection and priority focus",width);
        await page.close();
        continue;
      }
      if (process.argv.includes("--flight-review")) {
        const review=page.getByText("Lượt đấu đã kết thúc · 2 đăng ký cần kiểm tra · Bot tạo 1");
        await review.click();
        const block=review.locator("..");
        await block.getByText("VINREG12345678").waitFor();
        await block.getByText(/Không yêu cầu khách chuyển thêm tiền/).waitFor();
        await block.getByText("11111111-1111-4111-8111-000000000002").waitFor();
        if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth) ||
          await block.evaluate(el=>el.scrollWidth>el.clientWidth))throw Error("flight review overflow");
        await block.screenshot({path:path.join(out,"flight-review-"+width+".png")});
        console.log("PASS flight review",width);
        await page.close();
        continue;
      }
      if (process.argv.includes("--range")) {
        const range=page.locator("details").filter({hasText:"Tổng hợp CSKH theo kỳ"}).first();
        await range.locator("summary").first().click();
        await range.getByText("Từ thứ Hai").click();
        await range.getByText("Thiếu báo cáo ngày 30/11/2026").waitFor();
        await range.getByText("Từ ngày đầu tháng").click();
        await range.getByText("01/12/2026 – 01/12/2026").waitFor();
        await range.getByLabel("Từ ngày",{exact:true}).fill("2026-12-02");
        await range.getByText(/Ngày kết thúc phải/).waitFor();
        if (await range.getByText("Xem kỳ đã chọn").isEnabled()) throw Error("inverted range");
        await range.getByLabel("Từ ngày",{exact:true}).fill("2026-11-30");
        await range.getByText("Xem kỳ đã chọn").click();
        await range.getByText("30/11/2026 – 01/12/2026").waitFor();
        await range.getByText("7 (58,3%)").waitFor();
        await range.getByText("Nguồn theo ngày").click();
        await range.getByText("30/11/2026 · Bản 1").waitFor();
        await range.getByText("01/12/2026 · Bản 2").waitFor();
        if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("range overflow");
        await range.screenshot({path:path.join(out,"range-"+width+".png")});
        console.log("PASS range",width);
        await page.close();
        continue;
      }
      const recent = page.locator("summary").filter({hasText:/2026-11-30 · 1\/2 tài khoản · 50%.*Đang theo dõi/});
      await recent.click();
      await page.getByText(/Phản hồi đầu tiên · .*000002$/).waitFor();
      await page.locator("summary").filter({hasText:/2026-11-24 · 0\/1 tài khoản · 0%.*Đủ 7 ngày/}).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("followup overflow");
      await page.getByText("Phản hồi trong 7 ngày theo ngày gửi").locator("..").screenshot({
        path:path.join(out,"followup-"+width+".png")
      });
      await recent.click();
      if(process.argv.includes("--followup")){
        console.log("PASS followup",width);
        await page.close();
        continue;
      }
      await page.getByText(/Chi phí AI khi lập bản này · 0\/1/).click();
      await page.getByText("Đang giữ · 0,000350 USD").waitFor();
      await page.getByText(/Phiếu nhân viên · .* · Sự kiện 882:5/).waitFor();
      await page.getByText(/CSKH · local-test · Đang giữ/).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("cost overflow");
      await page.getByText("Lịch làm việc · 0 duyệt · 0 từ chối · 1 công bố").click();
      await page.getByText("Ngày làm việc · 05/12/2026 · Bản 4").waitFor();
      await page.getByText(/Lịch đã công bố · .*000007/).waitFor();
      await page.getByText("Lịch sử giao việc · 1 thao tác trong kỳ").click();
      await page.getByText(/19:00:00.*Sự kiện 101/).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("assignment overflow");
      await page.getByText("8 phiếu còn tồn lúc 06:00").waitFor();
   const categories=page.getByText("Khiếu nại còn mở lúc 06:00 · 2 · Chờ nhận 1 · Chưa phân loại 1");
   await categories.click();
   await page.getByText(/Khiếu nại · Sự kiện 201/).waitFor();
   await categories.click();
      await page.getByText("AI giải quyết có xác nhận · 1 (100%)").click();
      await page.getByText(/Yêu cầu .* · Nguồn 882:1/).waitFor();
      await page.getByText("Mở lại trong 7 ngày · 1/2 yêu cầu do nhân viên xử lý · 50%").click();
      await page.getByText(/Phiếu gốc .* · Tiếp nối /).waitFor();
      await page.getByText(/Thiếu bằng chứng theo dõi · /).waitFor();
      await page.getByText("18 phiếu mở trong ngày · 17 yêu cầu riêng biệt").click();
      await page.getByText(/Chỉ tính phiếu chuyển nhân viên/).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("request roots overflow");
      await page.getByText("Có chứng từ từng xếp ghế · 1/12 lượt thu đủ").click();
      await page.getByText(/Còn 11 lượt chưa xác minh được lịch sử/).waitFor();
      await page.getByText(/Lần xếp ghế .*013 · Biên nhận .*014/).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("seat history overflow");
      const checkins = page.getByText("Check-in giải trong ngày · 2 người · 3 lượt");
      await checkins.click();
      await page.getByText("Người chơi 1 · 2 lượt").waitFor();
      const evidence = checkins.locator("..").getByText(/07:00.*Xem mã/);
      await evidence.click();
      await evidence.locator("..").getByText(/11111111-1111-4111-8111-000000000008/).waitFor();
      await evidence.locator("..").getByText(/11111111-1111-4111-8111-000000000001/).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("check-in overflow");
      await checkins.locator("..").screenshot({path:path.join(out,"checkins-"+width+".png")});
      await page.getByText("Đã thu đủ, đang chờ ghế · 2").click();
      const freshSeats=page.getByRole("region",{name:"Kiểm tra lại ghế",exact:true});
      await freshSeats.getByRole("button").click();
      await freshSeats.getByRole("status").waitFor();
      const counts=await freshSeats.getByRole("status").locator(":scope > div").allTextContents();
      if(counts.join("|")!=="Chờ ghế 1|Cần kiểm tra 1|Thay đổi 2")throw Error("seat totals");
      await freshSeats.getByText("Đã thay đổi · 2 lượt").click();
      await freshSeats.locator("li:visible").filter({hasText:/Chờ ghế → Có ghế/}).first().waitFor();
      await freshSeats.locator("li:visible").filter({hasText:/Có ghế → Cần kiểm tra/}).first().waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("seat overflow");
      await freshSeats.screenshot({path:path.join(out,"seat-refresh-"+width+".png")});
      await page.getByText("Đã thu đủ, đang chờ ghế · 2").waitFor();
      await page.getByText("Thu đủ qua bot · 7").waitFor();
      await page.getByText(/7 lượt qua bot/).click();
      await page.getByText("Đối soát phí đăng ký qua bot").click();
      await page.getByText(/Rake qua bot · 20.000 ₫/).waitFor();
      await page.getByText("Đã đối soát 1 · Cần kiểm tra 6 · Đã hoàn tiền 0").waitFor();
      const feesFilter = page.getByLabel("Lọc chứng từ theo trạng thái");
      await feesFilter.selectOption("review");
      if (await page.getByText(/^Cần kiểm tra · [0-9a-f-]{36}$/).count() !== 6 ||
          await page.getByText(/^Đã đối soát · [0-9a-f-]{36}$/).count()) throw Error("fee review filter");
      await page.getByText(/Rake qua bot · 20.000 ₫/).waitFor();
      await feesFilter.selectOption("verified");
      await page.getByText(/^Đã đối soát · [0-9a-f-]{36}$/).waitFor();
      await page.getByText("Đăng ký mới · Xác nhận báo giá lúc 09:05:00 01/12/2026").waitFor();
      const confirmed=page.getByText(/7 lượt qua bot/).locator("..");
      if(await confirmed.evaluate(el=>el.scrollWidth>el.clientWidth+1)) throw Error("fee evidence overflow");
      await confirmed.screenshot({path:path.join(out,"confirmation-"+width+".png")});
      await feesFilter.selectOption("all");
      await page.getByText("Xem phí khi đóng đăng ký").click();
      await page.getByText("Rake toàn giải · 125.000 ₫").waitFor();
      await page.getByText("Ghi nhận lúc 22:10:00 01/12/2026 (Asia/Ho_Chi_Minh)",{exact:true}).waitFor();
      await page.getByText(/Đối soát lúc 17:00:00 02\/12\/2026/).waitFor();
      const people = page.getByRole("region",{name:"Tài khoản theo dịch vụ"});
      const riders = people.getByText("Tài khoản lên xe · 1");
      await riders.click();
      await riders.locator("..").getByText("11111111-1111-4111-8111-000000000002").waitFor();
      await riders.locator("..").getByText("11111111-1111-4111-8111-000000000001").waitFor();
      await people.getByText("Dùng cả hai dịch vụ · 1").waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("service accounts overflow");
      await people.screenshot({path:path.join(out,"service-accounts-"+width+".png")});
      const assisted = page.getByText("Doanh thu F&B từ đơn nhân viên tạo có AI hỗ trợ").locator("..");
      await assisted.locator("summary").click();
      await assisted.getByText(/Phiếu hỗ trợ · /).waitFor();
      await assisted.screenshot({path:path.join(out,"staff-food-"+width+".png")});
      const inventory = page.getByText("Quỹ phòng đã đặt · 1/3 đêm (33,3%)");
      await inventory.click();
      await inventory.locator("..").screenshot({path:path.join(out,"allotment-"+width+".png")});
      await inventory.click();
      const nights = page.getByText("Đêm lưu trú đã xác minh · 1");
      await nights.click();
      await nights.locator("..").getByText("11111111-1111-4111-8111-000000000011").waitFor();
      await nights.locator("..").screenshot({path:path.join(out,"night-proof-"+width+".png")});
      await page.getByText("Đơn đã sử dụng · 3").click();
      await page.getByText(/Lần đầu trong ngày · Đơn/).waitFor();
      await page.getByText("Doanh thu F&B từ đơn bot tạo").locator("..").getByText("Đơn đã đối soát · 1").click();
      await page.getByText(/Giảm trừ do hủy · 120.000/).waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("sales overflow");
      await page.getByText(/Thời gian tiết kiệm ·/).click();
      await page.getByRole("button",{name:"Xem số liệu bản tin Telegram"}).click();
      await page.getByText("Tốn thêm 245 giây").waitFor();
      await page.getByText("Đủ dữ liệu 11/11 phiếu").waitFor();
      await page.getByText(/Trung vị 75.5 giây/).first().click();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("effort overflow");
      await page.screenshot({path:path.join(out,"effort-"+width+".png")});
      await page.getByText(/Thời gian tiết kiệm ·/).click();
      await page.getByText("Điều chỉnh báo cáo CSKH").click();
      await page.getByLabel("Lý do điều chỉnh").selectOption("late_event");
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("correction overflow");
      await page.getByText("Xác nhận tạo bản 2").click();
      await page.getByText("Lý do điều chỉnh · Dữ liệu đến muộn").waitFor();
      await page.getByText(/Chi phí AI khi lập bản này · 1\/1/).click();
      await page.getByText("Đã đối soát · 0,000225 USD").waitFor();
      await page.getByText("Xem bản trước").click();
      await page.getByText(/Bản 1 · Lịch sử/).waitFor();
      await page.getByText(/Chi phí AI khi lập bản này · 0\/1/).click();
      await page.getByText("Đang giữ · 0,000350 USD").waitFor();
      await page.getByText("Về bản mới nhất").click();
      await page.getByText("Xem bản trước").waitFor();
      await page.getByText("Bài tiếp thị đã đăng lên nhóm hoặc kênh · 1").click();
      await page.getByText("Tài khoản được bot trả lời riêng · 1").waitFor();
      await page.getByText(/Phản hồi trực tiếp · 1 tài khoản · 50%/).waitFor();
      await page.getByText("2 hành trình có đơn cần kiểm tra").waitFor();
      await page.getByText("Còn phiếu mở · 1").waitFor();
      await page.getByText("Đã đóng hết phiếu · 1").waitFor();
      const bundles=page.getByRole("region",{name:"Hành trình kết hợp"});
      await bundles.getByText("Thành công một phần",{exact:true}).click();
      await bundles.getByText(/Chưa phân bổ theo ngày/).click();
      if(await bundles.locator("details[open] li").count()!==2 ||
        !(await bundles.innerText()).includes("11111111-1111-4111-8111-000000000002") ||
        await bundles.evaluate(el=>[el,...el.querySelectorAll("ul")].some(n=>n.scrollWidth>n.clientWidth)))
        throw Error("bundle evidence mismatch or overflow");
      await bundles.screenshot({path:path.join(out,"bundles-"+width+".png")});
      const review=page.locator("details").filter({has:page.locator("summary",{hasText:"Đơn cần kiểm tra khi xác nhận"})}).last();
      await review.locator("summary").click();
      const closed=review.getByText(/Phiếu hỗ trợ hành trình · Đã đóng/);
      await closed.scrollIntoViewIfNeeded();
      if(await review.locator("li").count()!==3 || await review.locator("ul").evaluate(el=>el.scrollWidth>el.clientWidth))
        throw Error("journey evidence overflow or missing review");
      await review.screenshot({path:path.join(out,"review-"+width+".png")});
      const pendingFood = page.locator("details").filter({has:page.locator("summary",{hasText:"Chưa giao và chưa hủy lúc 06:00"})});
      await pendingFood.locator("summary").click();
      if (await pendingFood.locator("li").count() !== 1 ||
        await pendingFood.locator("li").innerText() !== "11111111-1111-4111-8111-000000000002" ||
        await page.locator("summary").filter({hasText:"Trong đó đã thu tiền"}).locator("strong").innerText() !== "0" ||
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error("food cutoff evidence");
      await pendingFood.screenshot({path:path.join(out,"food-"+width+".png")});
      const food=page.locator("details").filter({has:page.locator("summary",{hasText:"Đơn F&B do bot tạo"})});
      await food.locator("summary").click();
      if(await food.locator("li").count()!==3)throw Error("food attribution");
      await food.getByText("11111111-1111-4111-8111-000000000002").waitFor();
      const opened = page.locator("details").filter({has:page.locator("summary", {hasText:/Mở trong ngày$/})});
      await opened.locator("summary").click();
      await opened.getByText("11111111-1111-4111-8111-000000000000").waitFor();
      if (
        await page.evaluate(() =>
          document.documentElement.scrollWidth > innerWidth
        )
      ) throw Error("overflow");
      await page.screenshot({
        path: path.join(out, width + ".png"),
        fullPage: true,
      });
      await page.getByLabel("Từ ngày (UTC)").fill("2024-01-01");
      await page.getByRole("button",{name:"Xem 7 ngày"}).click();
      await page.getByRole("button",{name:"Đối chiếu nhận phòng"}).click();
      await page.getByLabel("Giờ thực tế (UTC)").fill("2024-01-02T10:45");
      await page.getByLabel("Mã chứng từ nội bộ").fill("TEST-123");
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("usage overflow");
      await page.screenshot({path:path.join(out,"usage-"+width+".png")});
      page.once("dialog",d=>d.accept());
      await page.getByRole("button",{name:"Xác nhận khách đã nhận phòng"}).click();
      await page.getByText(/Đã nhận phòng · 2024-01-02 10:45 UTC · TEST-123/).waitFor();
      await page.getByRole("button",{name:"Đối chiếu đêm lưu trú"}).click();
      await page.getByLabel("Mã chứng từ cho đêm này").fill("night-123");
      page.once("dialog",d=>d.accept());
      await page.getByRole("button",{name:"Xác nhận khách đã lưu trú"}).click();
      await page.getByText("Đã xác minh · NIGHT-123").waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("night overflow");
      await page.getByText("Đã xác minh · NIGHT-123").locator("../..").screenshot({path:path.join(out,"night-"+width+".png")});
      await page.getByRole("button",{name:"Thêm dịch vụ"}).click();
      await page.getByLabel("Tên dịch vụ").fill("Phòng hai giường");
      await page.getByLabel("Bắt đầu (UTC)").fill("2099-01-02T10:00");
      await page.getByLabel("Giá (VND)").fill("500000");
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("inventory overflow");
      await page.screenshot({path:path.join(out,"inventory-"+width+".png"),fullPage:true});
      await page.getByRole("button",{name:"Xem lại"}).click();
      await page.getByText(/500.000 ₫/).waitFor();
      await page.getByRole("button",{name:"Xác nhận lưu"}).click();
      await page.getByText(/Đã lưu Phòng hai giường/).waitFor();
      const period = page.locator("details").filter({hasText:"Tổng hợp CSKH theo kỳ"}).first();
      await period.locator("summary").first().click();
      await period.getByText("Từ thứ Hai").click();
      await period.getByText("Thiếu báo cáo ngày 30/11/2026").waitFor();
      await period.getByText("Từ ngày đầu tháng").click();
      await period.getByText("Mở lại trong 7 ngày · 3/14 (21,4%)").waitFor();
      await period.getByText(/2 phiếu không đủ dữ liệu/).waitFor();
      await period.getByText("12 yêu cầu độc lập qua Telegram").waitFor();
      await period.getByText("7 (58,3%)").waitFor();
      await period.getByText("Tài khoản có tin CSKH xếp hàng").waitFor();
      await period.getByText("14 tài khoản Telegram đã có phản hồi").waitFor();
      await period.getByText("Có biên nhận tra cứu trong 1/1 ngày",{exact:false}).waitFor();
      await period.getByText("Nguồn theo ngày").click();
      await period.getByText("01/12/2026 · Bản 2").waitFor();
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("period overflow");
      await period.screenshot({path:path.join(out,"period-"+width+".png")});
      for (const version of [1,2,1]) {
        await page.evaluate(v=>window.renderDigest(v),version);
        const day=version===1?"2026-08-10":"2026-10-02";
        await page.locator('a[href="/club/admin/finance?club=10000000-0000-4000-8000-000000000001&from='+day+'&to='+day+'"]').waitFor();
        if(version===2){
          for(const label of [/V2 · Bản 3/,"Phí dịch vụ","123 ₫","-500 ₫","Chưa có dữ liệu"])
            await page.getByText(label,{exact:true}).waitFor();
          if(await page.getByText("0 ₫",{exact:true}).count()!==2)throw Error("financial zero mismatch");
        }else{
          await page.getByText("1.200.000 ₫",{exact:true}).waitFor();
          if(await page.getByText(/V2 · Bản 3|^-500 ₫$/).count())throw Error("stale V2 data");
        }
        if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("financial overflow "+width);
        await page.screenshot({path:path.join(out,"digest-v"+version+"-"+width+".png"),fullPage:true});
      }
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 450));
  process.exitCode = 1;
});
