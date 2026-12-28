import { chromium } from "playwright";
import { build } from "esbuild";
import { join } from "node:path";
import assert from "node:assert/strict";

import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";

async function checkBundles(page, root, evidence) {
  const require = createRequire(import.meta.url);
  const config = require("tailwindcss/loadConfig")(join(root, "tailwind.config.ts"));
  config.content = ["src/ops/digest/OwnerSupportDay*.tsx","src/ops/digest/OpsSupportDay.tsx"];
  const css = await require("postcss")([require("tailwindcss")(config)])
    .process(readFileSync(join(root, "src/index.css"), "utf8"), { from: "src/index.css" });
  await page.addStyleTag({content:css.css});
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

export async function tourBrowserTest({ root, sql, owner, other, bundles=false }) {
  const ops = bundles && process.env.VINPOKER_OPS_BROWSER === "1";
  const snapshot = bundles ? JSON.parse(sql("SELECT report FROM public.assistant_owner_support_days WHERE club_id='92000000-0000-4000-8000-000000000001' AND revision=4;")) : null;
  const day = bundles ? snapshot.day : sql("SELECT current_date-8;").trim();
  const app = await build({
    stdin: {
      resolveDir: root, loader: "tsx",
      contents: `
        import {createRoot} from "react-dom/client";
        import {MemoryRouter} from "react-router-dom";
        import Dashboard from "./src/ops/digest/${ops ? "OpsSupportDay" : "OwnerSupportDay"}";
        createRoot(document.getElementById("root")).render(<MemoryRouter>
          <Dashboard club="92000000-0000-4000-8000-000000000001" day="${day}"/>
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
      if (!/^\/rest\/v1\/rpc\/(assistant_work_report|assistant_owner_support|assistant_support_version|assistant_bot_fees|get_tour_revenue_buy_close_v1)$/.test(url.pathname)) {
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
    await page.getByText("Xem báo cáo CSKH").click();
    if(bundles) {
      await checkBundles(page, root, snapshot.bundles);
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
        assert.ok((await evidence.innerText()).includes(Object.keys(snapshot.verifiedCases)[0]));
        for(const width of [390,820,1440]){
          await page.setViewportSize({width,height:900});
          assert.equal(await evidence.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        }
        actor = other;
        await measure.click();
        await page.getByText("Chỉ chủ CLB có quyền xem báo cáo này.").waitFor();
        assert.equal(await page.getByRole("region",{name:"Hành trình kết hợp"}).count(),0);
        assert.equal(await delivery.count(),0);
        assert.equal(await reach.count(),0);
        assert.equal(await costs.count(),0);
        assert.equal(await page.getByText("Tài khoản Telegram tương tác",{exact:true}).count(),0);
        assert.deepEqual(calls,[["assistant_owner_support",200],["assistant_work_report",200],["assistant_work_report",403]]);
        console.log("PASS Ops support, sources, 390/820/1440 and cashier denial");
        return;
      }
      await page.getByText("Xem bản trước").click();
      await page.getByText("Về bản mới nhất").waitFor();
      assert.equal(await delivery.count(),0);
      assert.equal(await page.getByRole("region",{name:"Hành trình kết hợp"}).count(),0);
      await page.getByText("Về bản mới nhất").click();
      await page.getByRole("region",{name:"Hành trình kết hợp"}).waitFor();
      actor = other;
      await page.getByText("Xem bản trước").click();
      await page.getByText("Chỉ chủ CLB có quyền xem báo cáo này.").waitFor();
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
