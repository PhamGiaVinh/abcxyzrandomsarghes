import { join } from "node:path";
import assert from "node:assert/strict";

import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { build } = require("esbuild");

async function ownerStyles(page,root){
  const config = require("tailwindcss/loadConfig")(join(root, "tailwind.config.ts"));
  config.content = ["src/ops/digest/OwnerSupportDay*.tsx","src/ops/digest/OpsSupportDay.tsx"];
  const css = await require("postcss")([require("tailwindcss")(config)])
    .process(readFileSync(join(root, "src/index.css"), "utf8"), { from: "src/index.css" });
  await page.addStyleTag({content:css.css});
}

async function checkMeter(page,root,sql,day,changeActor,calls){
  await ownerStyles(page,root);
  const out=mkdtempSync(join(tmpdir(),"vp-meter-native-"));
  console.log(out);
  const club="92000000-0000-4000-8000-000000000001";
  const ledger=()=>JSON.parse(sql(`SELECT jsonb_agg(to_jsonb(c) ORDER BY request_id)
    FROM public.assistant_model_calls c WHERE club_id='${club}' AND business_day='${day}'`));
  const report=page.getByRole("button",{name:"Xem chi phí AI"});
  const scope=page.getByLabel("Phạm vi chi phí");
  const details=page.getByText("Chi tiết theo model và mã yêu cầu",{exact:true});
  const model=page.locator("summary").filter({hasText:"CSKH · fake"});
  const group=model.locator("..");
  async function read(expected,verified,actual,held,input,output){
    await report.click();
    await details.click();
    await model.click();
    await group.getByText("Đã xác minh token · "+verified+"/"+expected.length+" lượt",{exact:true}).waitFor();
    await group.getByText("Tổng đã xác minh · "+input+" vào · "+output+" ra",{exact:true}).waitFor();
    for(const label of ["Ngày "+day,"Từ đầu tháng đến "+day]){
      const panel=page.getByText(label,{exact:true}).locator("..");
      await panel.getByText("Đã đối soát · "+actual+" USD",{exact:true}).waitFor();
      await panel.getByText("Đang giữ · "+held+" USD",{exact:true}).waitFor();
    }
    for(const row of expected){
      const item=group.getByText(row.request_id,{exact:true}).locator("..");
      const price="usd-nano-v1/"+row.prompt_nano+"/"+row.completion_nano;
      await item.getByText("Bảng giá · "+price,{exact:true}).waitFor();
      const text=row.actual===null?"Chưa xác minh số token":row.prompt_tokens+" token vào · "+row.completion_tokens+" token ra";
      await item.getByText(text,{exact:true}).waitFor();
      const line=(row.actual===null?"Đang giữ":"Đã tính")+" · 0,"+String(row.actual??row.reserved).padStart(6,"0")+" USD";
      await item.getByText(line,{exact:true}).waitFor();
    }
  }
  const original=ledger();
  assert.equal(original.length,5);
  await read(original,4,"0,000030","0,000070",18,6);
  await scope.selectOption("concierge");
  await page.getByText("CSKH · 0,000100 USD mỗi tháng",{exact:true}).waitFor();
  // Late usage releases the last hold. A second tariff applies only to a new call.
  const pending=original.find(row=>row.actual===null);
  const fresh="93000000-0000-4000-8000-000000000089";
  assert.equal(sql(`SELECT public.assistant_settle_model('${club}','${pending.request_id}',7,3,2);
    SELECT public.assistant_reserve_model('${club}','concierge','fake','${fresh}',20,101,500);
    SELECT public.assistant_settle_model('${club}','${fresh}',2,5,1);`).trim().split(/\s+/).join(""),"ttt");
  const updated=ledger();
  assert.equal(updated.length,6);
  assert.deepEqual(updated.filter(r=>r.request_id!==fresh && r.request_id!==pending.request_id),
    original.filter(r=>r.actual!==null));
  await read(updated,6,"0,000039","0,000000",26,9);
  await group.getByText("0,101 USD vào · 0,5 USD ra",{exact:true}).waitFor();
  assert.equal(await group.getByText("1 USD vào · 2 USD ra",{exact:true}).count(),5);
  assert.equal(await group.getByText("Chưa xác minh số token").count(),0);
  for(const [width,height] of [[390,844],[820,1180],[1440,960]]){
    await page.setViewportSize({width,height});
    assert.equal(await group.evaluate(el=>el.scrollWidth>el.clientWidth+1 || el.getBoundingClientRect().right>innerWidth),false);
    await group.screenshot({path:join(out,"meter-"+width+".png")});
  }
  changeActor();
  await report.click();
  await page.getByText(/Quyền xem báo cáo đã thay đổi/).waitFor();
  assert.equal(await page.getByText(/usd-nano-v1|mỗi tháng|Từ đầu tháng|token vào/).count(),0);
  for(const row of updated)assert.equal(await page.getByText(row.request_id).count(),0);
  assert.deepEqual(calls,[["assistant_cost_report",200],["assistant_budget",200],
    ["assistant_cost_report",200],["assistant_cost_report",403]]);
  assert.deepEqual(ledger(),updated);
  console.log("PASS Chromium 390/820/1440, Supabase JS, PostgREST, PG17: late usage, two tariffs, owner scope and denial");
}

async function checkBundles(page, root, evidence) {
  await ownerStyles(page,root);
  const out = mkdtempSync(join(tmpdir(),"vp-owner-native-"));
  console.log(out);
  const region = page.getByRole("region",{name:"Hành trình kết hợp"});
  await region.waitFor();
  const groups = ["PARTIALLY_CONFIRMED","NEEDS_REVIEW","CONFIRMED","EXPIRED","CANCELLED",null];
  const details = region.locator("details");
  assert.equal(await details.count(),groups.length);
  for (const [i,state] of groups.entries()) {
    const section = details.nth(i);
    await section.locator("summary").click();
    const ids = state ? Object.keys(evidence.sources).filter(id=>evidence.sources[id].status===state) : evidence.undatedSources;
    assert.equal(await section.locator("li").count(),ids.length);
    assert.match(await section.locator("summary").innerText(),new RegExp("\\b"+ids.length+"\\b"));
    for(const id of ids) {
      const row=section.locator("li").filter({hasText:id});
      assert.equal(await row.count(),1);
      if(state) assert.equal(await row.locator("time").getAttribute("datetime"),evidence.sources[id].at);
    }
  }
  for(const [width,height] of [[390,844],[820,1180],[1440,960]]) {
    await page.setViewportSize({width,height});
    assert.equal(await region.evaluate(el=>[el,...el.querySelectorAll("ul")].some(n=>n.scrollWidth>n.clientWidth || n.getBoundingClientRect().right>innerWidth)),false);
    await region.screenshot({path:join(out,"bundles-"+width+".png")});
  }
}

export async function tourBrowserTest({ root, sql, owner, other, bundles=false, meterDay, intake }) {
  const ops = bundles && process.env.VINPOKER_OPS_BROWSER === "1";
  const snapshot = bundles ? JSON.parse(sql("SELECT report FROM public.assistant_owner_support_days WHERE club_id='92000000-0000-4000-8000-000000000001' AND revision=4;")) : null;
  const day = intake?.day ?? meterDay ?? (bundles ? snapshot.day : sql("SELECT current_date-8;").trim());
  const app = await build({
    stdin: {
      resolveDir: root, loader: "tsx",
      contents: `
        import {createRoot} from "react-dom/client";
        import {MemoryRouter} from "react-router-dom";
        import Dashboard from "./src/ops/digest/${ops ? "OpsSupportDay" : "OwnerSupportDay"}";
        createRoot(document.getElementById("root")).render(<MemoryRouter>
          <Dashboard club="92000000-0000-4000-8000-00000000000${intake?2:1}" day="${day}" ${intake?"sourceRevision={1}":""}/>
        </MemoryRouter>);
      `,
    },
    bundle: true, write: false, minify: true, jsx: "automatic",
    alias: { "@": join(root, "src") },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env": JSON.stringify({
        VITE_ASSISTANT_DAILY: "true", VITE_ASSISTANT_OWNER: "true", MODE: "test",
      }),
    },
    plugins: [{
      name: "loopback",
      setup(b) {
        if (ops) {
          b.onResolve({filter:/^@\/ops\/auth\/OpsAuthProvider$/},()=>({path:"identity",namespace:"identity"}));
          b.onLoad({filter:/.*/,namespace:"identity"},()=>({contents:'export const useOpsAuth=()=>({user:{id:"fixture"},verificationRevision:1,loading:false});'}));
        }
        b.onResolve({ filter: ops ? /^@\/integrations\/supabase\/opsClient$/ : /^@\/integrations\/supabase\/client$/ }, () => ({ path: "local", namespace: "local" }));
        b.onLoad({ filter: /.*/, namespace: "local" }, () => ({
          resolveDir: root, contents: `
            import { createClient } from "@supabase/supabase-js";
            export const ${ops ? "opsClient" : "supabase"} = createClient(location.origin, "fixture", {
              auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
            });
          `,
        }));
      },
    }],
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5000);
    let actor = owner;
    const calls = [];
    await page.route("**/*", async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== "http://127.0.0.1:56484") return route.abort();
      if (req.isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
      if (meterDay) {
        if(!/^\/rest\/v1\/rpc\/assistant_(cost_report|budget)$/.test(url.pathname) ||
          req.method()!=="POST" || req.postDataJSON().p_cap!=null) return route.abort();
      } else if (!/^\/rest\/v1\/rpc\/(assistant_work_report|assistant_owner_support|assistant_support_version|assistant_bot_fees|get_tour_revenue_buy_close_v1)$/.test(url.pathname)) {
        return route.abort();
      }
      // Only replace the local gateway prefix and fixture identity. Preserve the RPC body and response.
      const response = await route.fetch({
        url: url.origin + url.pathname.slice("/rest/v1".length) + url.search,
        headers: { ...req.headers(), authorization: "Bearer " + actor }, maxRedirects: 0,
      });
      calls.push([url.pathname.split("/").pop(), response.status()]);
      await route.fulfill({ response });
    });
    await page.goto("http://127.0.0.1:56484/");
    await page.addScriptTag({ content: app.outputFiles[0].text });
    if(meterDay){
      await checkMeter(page,root,sql,day,()=>{actor=other;},calls);
      return;
    }
    if(intake){
      await ownerStyles(page,root);
      const out=mkdtempSync(join(tmpdir(),"vp-intake-native-"));
      console.log(out);
      const region=page.getByRole("region",{name:"Chi phí câu hỏi mở đầu"});
      await page.getByText("Xem báo cáo CSKH · Bản 1",{exact:true}).click();
      const confirmed="Khách xác nhận AI đã giải quyết · 0,000003 USD/yêu cầu";
      await region.getByText(confirmed,{exact:true}).waitFor();
      await region.getByText("Mỗi yêu cầu · 0,000002 USD",{exact:true}).waitFor();
      await region.getByText("Không ghi nhận gọi model · 4/6 (66,7%)",{exact:true}).waitFor();
      const direct=region.getByRole("region",{name:"Chi phí gồm lượt hỏi tiếp"});
      await direct.getByText("2 lượt hỏi tiếp · 1 yêu cầu",{exact:true}).waitFor();
      await direct.getByText("Bình quân trên 6 yêu cầu · 0,000004 USD",{exact:true}).waitFor();
      const chats=region.getByRole("region",{name:"Chi phí theo hội thoại Telegram"});
      await chats.getByText("Bình quân trên 6 hội thoại Telegram · 0,000004 USD",{exact:true}).waitFor();
      await chats.getByText("Đối chiếu theo hội thoại · 6 yêu cầu").click();
      for(const id of Object.keys(intake.intakeUsage)) await chats.getByText("Yêu cầu · "+id,{exact:true}).waitFor();
      await chats.getByText("Đối chiếu theo hội thoại · 6 yêu cầu").click();
      const solved="Bình quân trên 3 yêu cầu khách xác nhận AI đã giải quyết · 0,000003 USD";
      await direct.getByText(solved,{exact:true}).waitFor();
      await direct.getByText("Không gọi model trong cả yêu cầu · 4/6 (66,7%)",{exact:true}).waitFor();
      await direct.getByText("Xem các lượt hỏi tiếp").click();
      await direct.getByText("Cả yêu cầu · 0,000014 USD",{exact:true}).waitFor();
      const turns=Object.entries(intake.directTurns);
      assert.equal(turns.length,2);
      for(const [event,row] of turns){
        await direct.getByText("Mã yêu cầu · "+row.case,{exact:true}).waitFor();
        const line=direct.getByText(event+" · Trả lời "+row.parent,{exact:true}).locator("..");
        await line.getByText("Mã đối soát · "+row.request,{exact:true}).waitFor();
        await line.getByText("Ngày giữ ngân sách · "+row.day,{exact:true}).waitFor();
        await line.getByText("Đã gọi model · 0,"+row.micros.padStart(6,"0")+" USD",{exact:true}).waitFor();
      }
      await region.getByText("Đối chiếu 6 yêu cầu · 3 có xác nhận").click();
      const cases=Object.entries(intake.intakeUsage);
      assert.equal(cases.length,6);
      for(const [id,row] of cases){
        const item=region.locator(":scope > details").getByText("Yêu cầu · "+id,{exact:true}).locator("..");
        await item.getByText("Nguồn "+row.source).waitFor();
        if(row.day){
          await item.getByText("Ngày giữ ngân sách · "+row.day).waitFor();
          await item.getByText("Mã đối soát · "+row.request).waitFor();
        }else assert.equal(await item.getByText(/Mã đối soát/).count(),0);
      }
      for(const [width,height] of [[390,844],[820,1180],[1440,960]]){
        await page.setViewportSize({width,height});
        assert.equal(await region.evaluate(el=>[el,el.querySelector("ul")].some(n=>
          n.scrollWidth>n.clientWidth+1 || n.getBoundingClientRect().right>innerWidth)),false);
        assert.equal(await direct.evaluate(el=>[el,el.querySelector("ul")].some(n=>
          n.scrollWidth>n.clientWidth+1 || n.getBoundingClientRect().right>innerWidth)),false);
        await region.screenshot({path:join(out,"intake-"+width+".png")});
      }
      await page.getByText("Về bản mới nhất").click();
      await page.getByText(/Lý do điều chỉnh · Dữ liệu đến muộn/).waitFor();
      await region.getByText("Mỗi yêu cầu · Chờ đối soát",{exact:true}).waitFor();
      await region.getByText("Chưa rõ · 1/6",{exact:true}).waitFor();
      await chats.getByText("Bình quân trên 6 hội thoại Telegram · Chờ đối soát",{exact:true}).waitFor();
      console.log("PASS frozen conversation groups, receipt drill-down and pending revision");
      await direct.getByText("Bình quân trên 6 yêu cầu · Chờ đối soát",{exact:true}).waitFor();
      await direct.getByText(solved,{exact:true}).waitFor();
      await direct.getByText("Tỷ lệ yêu cầu không gọi model · Chờ đối soát",{exact:true}).waitFor();
      console.log("PASS linked verified average and no-model share against frozen owner digest, pending revision");
      // The second follow-up also costs 4 micros and must retain its receipt.
      assert.equal(await direct.getByText("Bình quân trên 6 yêu cầu · 0,000004 USD",{exact:true}).count(),0);
      assert.equal(await direct.getByText("Đã gọi model · 0,000004 USD",{exact:true}).count(),1);
      await region.getByText(confirmed,{exact:true}).waitFor();
      actor=other;
      await page.getByText("Xem bản trước").click();
      await page.getByText(/Quyền xem báo cáo đã thay đổi/).waitFor();
      assert.equal(await region.count(),0);
      assert.deepEqual(calls,[["assistant_support_version",200],["assistant_owner_support",200],["assistant_support_version",403]]);
      console.log("PASS owner intake costs, six sources, late adjustment, protected prior version at 390/820/1440");
      return;
    }
    await page.getByText("Xem báo cáo CSKH").click();
    if(bundles) {
      await checkBundles(page, root, snapshot.bundles);
      const seats = page.getByRole("region", {name:"Đăng ký do bot tạo"});
      await seats.getByText("Thu đủ trước 06:00 · 2/3 lượt (66,7%)", {exact:true}).waitFor();
      await seats.getByText("Chờ ghế 1 · Cần kiểm tra 0", {exact:true}).waitFor();
      await seats.getByText("Thu đủ qua bot · 2", {exact:true}).click();
      const ids = JSON.parse(sql("SELECT jsonb_object_agg(reference_code,id) FROM public.tournament_registrations WHERE club_id='92000000-0000-4000-8000-000000000001' AND reference_code LIKE 'SEAT-TEST-%'"));
      for (const [label, expected] of [["Chờ ghế",[ids["SEAT-TEST-2"]]],["Có ghế",[ids["SEAT-TEST-1"]]],
        ["Cần kiểm tra",[]],["Đã hoàn",[]],["Đã kết thúc hoặc hủy",[]]]) {
        const block = seats.getByText(label+" · "+expected.length, {exact:true}).locator("..");
        await block.waitFor();
        assert.deepEqual(await block.locator("li").allTextContents(),expected);
      }
      assert.equal(await seats.locator("li").count(),2);
      await page.getByText("Toàn CLB · 5 lượt thu đủ", {exact:true}).waitFor();
      const seatDir=mkdtempSync(join(tmpdir(),"vp-bot-seats-"));
      console.log(seatDir);
      for (const width of [390,820,1440]) {
        await page.setViewportSize({width,height:900});
        assert.equal(await seats.evaluate(el=>[el,...el.querySelectorAll("li")].some(n=>n.scrollWidth>n.clientWidth || n.getBoundingClientRect().right>innerWidth)),false);
        await seats.screenshot({path:join(seatDir,"seats-"+width+".png")});
      }
      console.log("PASS bot paid 2/3, one waiting and one seated matched to exact registration IDs at 390/820/1440");
      const delivery=page.getByText("Tin bot chưa xác nhận lúc 06:00 · 5",{exact:true}).locator("..");
      const deliveryDir=mkdtempSync(join(tmpdir(),"vp-delivery-"));
      console.log(deliveryDir);
      for(const [label,stage] of [["Chờ gửi","queued"],["Chờ biên nhận","pending"],["Chưa rõ kết quả","unknown"],["Đã chặn","suppressed"]]){
        const ids=Object.entries(snapshot.replyDelivery.sources).filter(([,v])=>v===stage).map(([id])=>id).sort();
        const trigger=delivery.getByText(label+" · "+ids.length,{exact:true});
        await trigger.click();
        assert.deepEqual((await trigger.locator("..").locator("li").allTextContents()).sort(),ids);
      }
      for(const width of [390,820,1440]){
        await page.setViewportSize({width,height:900});
        assert.equal(await delivery.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await delivery.screenshot({path:join(deliveryDir,"delivery-"+width+".png")});
      }
      if (ops) {
        await page.getByText("Tài khoản Telegram tương tác",{exact:true}).waitFor();
        for (const [label,refs] of [
          ["Khách xác nhận đã giải quyết", snapshot.feedback.resolved],
          ["Khách báo chưa giải quyết", snapshot.feedback.unresolved],
          ["Lượt do bot tạo", snapshot.registrations.bot],
          ["Đơn phòng đã đặt", Object.keys(snapshot.bookings.rooms)],
          ["Chuyến xe đã đặt", snapshot.bookings.rides],
          ["Đơn F&B do bot tạo", snapshot.food.created],
        ]) {
          const summary=page.locator("summary").filter({hasText:label});
          await summary.click();
          const section=summary.locator("..");
          assert.equal(await summary.locator("strong").innerText(),String(refs.length));
          assert.equal(await section.locator("li").count(),refs.length);
          for(const ref of refs) assert.equal(await section.locator("li").filter({hasText:ref}).count(),1);
          for(const width of [390,820,1440]){
            await page.setViewportSize({width,height:900});
            assert.equal(await section.evaluate(el=>el.scrollWidth>el.clientWidth),false);
          }
        }
        const reach=page.getByText("Telegram · Tin riêng và bài đăng",{exact:true}).locator("..");
        await reach.getByText("3 tin được Telegram xác nhận gửi · 2 tài khoản VinPoker",{exact:true}).waitFor();
        await reach.getByText("Phản hồi trực tiếp · 1 tài khoản · 50%",{exact:true}).waitFor();
        const {privateCampaigns:campaign,telegramReach:channel}=snapshot;
        for(const [title,refs] of [
          ["Mã lượt gửi",campaign.accepted],
          ["Lượt gửi đầu tiên mỗi tài khoản",campaign.accounts],
          ["Lượt gửi có phản hồi đầu tiên",campaign.responded],
          ["Tài khoản được bot trả lời riêng · "+channel.privatePeers.length,channel.privatePeers],
          ["Tin trả lời riêng đã gửi · "+channel.privateReplies.length,channel.privateReplies],
          ["Bài tiếp thị đã đăng lên nhóm hoặc kênh · "+channel.channelPosts.length,channel.channelPosts],
        ]){
          const trigger=reach.getByText(title,{exact:true});
          await trigger.click();
          assert.deepEqual(await trigger.locator("..").locator("li").allTextContents(),refs);
        }
        const reachDir=mkdtempSync(join(tmpdir(),"vp-reach-"));
        console.log(reachDir);
        for(const width of [390,820,1440]){
          await page.setViewportSize({width,height:900});
          assert.equal(await reach.evaluate(el=>[el,...el.querySelectorAll("ul")].some(n=>n.scrollWidth>n.clientWidth)),false);
          await reach.screenshot({path:join(reachDir,"reach-"+width+".png")});
        }
        const costs=page.getByText("Chi phí AI khi lập bản này · 1/2 lượt đã đối soát",{exact:true}).locator("..");
        await costs.locator("summary").click();
        for(const line of ["Đã đối soát · 0,000125 USD","Đang giữ · 0,000300 USD",
          "Chi phí lượt gọi đầu tiên · 0,000125 USD/phiếu AI"]){
          await costs.getByText(line,{exact:true}).waitFor();
        }
        const costText=await costs.innerText();
        for(const call of snapshot.modelCosts.calls)assert.ok(costText.includes(call.request));
        assert.ok(costText.includes(Object.keys(snapshot.verifiedCases)[0]));
        for(const width of [390,820,1440]){
          await page.setViewportSize({width,height:900});
          assert.equal(await costs.evaluate(el=>el.scrollWidth>el.clientWidth),false);
          await costs.screenshot({path:join(reachDir,"costs-"+width+".png")});
        }
        const measure=page.getByText("Xem thời gian xử lý",{exact:true});
        await measure.click();
        const estimate=page.getByText("Tốn thêm 24,5 giây",{exact:true});
        await estimate.waitFor();
        await page.getByText("Đối chiếu 1 phiếu",{exact:true}).click();
        await page.getByText(/Trung vị 75.5 giây · 2 mẫu/).click();
        const evidence=estimate.locator("..");
        for (const seconds of [60,91]) {
          await evidence.getByText(new RegExp("^[0-9]{4}-[0-9]{2}-[0-9]{2} · "+seconds+" giây$")).waitFor();
        }
        assert.ok((await evidence.innerText()).includes(Object.keys(snapshot.verifiedCases)[0]));
        for(const width of [390,820,1440]){
          await page.setViewportSize({width,height:900});
          assert.equal(await evidence.evaluate(el=>el.scrollWidth>el.clientWidth),false);
          await evidence.screenshot({path:join(reachDir,"samples-"+width+".png")});
        }
        actor = other;
        await measure.click();
        await page.getByText("Chỉ chủ CLB có quyền xem báo cáo này.").waitFor();
        assert.equal(await page.getByRole("region",{name:"Hành trình kết hợp"}).count(),0);
        assert.equal(await delivery.count(),0);
        assert.equal(await reach.count(),0);
        assert.equal(await seats.count(),0);
        assert.equal(await costs.count(),0);
        assert.equal(await page.getByText("Tài khoản Telegram tương tác",{exact:true}).count(),0);
        assert.deepEqual(calls,[["assistant_owner_support",200],["assistant_work_report",200],["assistant_work_report",403]]);
        console.log("PASS Ops support, sources, 390/820/1440 and cashier denial");
        return;
      }
      await page.getByText("Xem bản trước").click();
      await page.getByText("Về bản mới nhất").waitFor();
      assert.equal(await seats.count(),0);
      assert.equal(await delivery.count(),0);
      assert.equal(await page.getByRole("region",{name:"Hành trình kết hợp"}).count(),0);
      await page.getByText("Về bản mới nhất").click();
      await page.getByRole("region",{name:"Hành trình kết hợp"}).waitFor();
      actor = other;
      await seats.getByText("Thu đủ trước 06:00 · 2/3 lượt (66,7%)").waitFor();
      await page.getByText("Xem bản trước").click();
      await page.getByText("Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.").waitFor();
      assert.equal(await seats.count(),0);
      assert.equal(await page.getByRole("region",{name:"Hành trình kết hợp"}).count(),0);
      assert.deepEqual(calls,[["assistant_owner_support",200],["assistant_support_version",200],["assistant_owner_support",200],["assistant_support_version",403]]);
      assert.equal(await delivery.count(),0);
      console.log("PASS Owner combined sources, timestamps, 390/820/1440 and cashier denial");
      return;
    }
    await page.getByText(/1 lượt qua bot/).click();
    const fees = page.getByText("Đối soát phí đăng ký qua bot");
    const amount = page.getByText("Rake qua bot · 12 ₫ · Phí dịch vụ · 5 ₫");
    await fees.click();
    await amount.waitFor();
    const detail = page.getByText("Rake từng lượt · 12 ₫ · Phí dịch vụ · 5 ₫");
    await detail.waitFor();
    for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const field of [amount, detail, fees]) {
        await field.scrollIntoViewIfNeeded();
        const box = await field.boundingBox();
        assert.ok(box && box.height > 0 && box.x >= 0 && box.x + box.width <= width,
          "Expected visible fee field at " + width);
      }
    }
    await page.getByText("Xem phí khi đóng đăng ký").click();
    await page.getByText("Rake toàn giải · 52 ₫").waitFor();
    console.log(sql(String.raw`\i tests/assistant/tour-refund.pg17.sql`));
    await fees.click();
    await page.getByText(/^Đã hoàn tiền · /).waitFor();
    assert.equal(await amount.count(), 0);
    assert.equal(await detail.count(), 0);
    assert.equal(await page.getByText(/^Chứng từ · /).count(), 2);
    actor = other;
    await fees.click();
    await page.getByText(/Quyền xem báo cáo đã thay đổi/).waitFor();
    assert.equal(await page.getByText(/Rake toàn giải/).count(), 0);
    assert.equal(await fees.count(), 0);
    assert.equal(await page.getByText(/^Chứng từ · /).count(), 0);
    assert.deepEqual(calls, [
      ["assistant_owner_support", 200], ["assistant_bot_fees", 200],
      ["get_tour_revenue_buy_close_v1", 200], ["assistant_bot_fees", 200],
      ["assistant_bot_fees", 403],
    ]);
    console.log("PASS Chromium, Supabase JS, PostgREST and PG17: bot and event fees, refund refresh, revoked access");
  } finally {
    await browser.close();
  }
}
