const { chromium } = require("playwright");
const { build } = require("esbuild");
const { createServer } = require("node:http");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const path = require("node:path");

async function run() {
  const result = await build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import { BrowserRouter } from "react-router-dom";
      import Primary from "@/pages/OwnerDailyDigest";
      import Ops from "@/ops/digest/OpsOwnerDailyDigest";
      const ops = location.pathname === "/ops";
      const Digest = ops ? Ops : Primary;
      import { ownerDailyDigestFixtureClubScopeSource as scope } from "@/ops/digest/ownerDailyDigestFixtures";
      const list = scope.listClubs;
      scope.listClubs = async () => sessionStorage.denied ? [] : list();
      window.addEventListener("pageshow", e => {
        if (e.persisted) sessionStorage.restored = JSON.stringify({
          prior: document.body.textContent.includes("CLB thử nghiệm A"),
          support: document.body.textContent.includes("Xem báo cáo CSKH") || document.body.textContent.includes("111:81"),
        });
      });
      createRoot(document.getElementById("app")).render(<BrowserRouter>{ops && sessionStorage.denied ? <p>Bạn không có quyền xem CLB này</p> : <Digest />}</BrowserRouter>);
    ` },
    bundle: true, write: false, jsx: "automatic", minify: true,
    alias: { "@": path.resolve("src") },
    define: { "process.env.NODE_ENV": '"production"',
      "import.meta.env": JSON.stringify({ DEV: true, VITE_ASSISTANT_OWNER: "true" }) },
    plugins: [{ name: "fixture", setup(b) {
      b.onResolve({ filter: /^@\/(hooks\/useAuth|ops\/auth\/Ops(Auth|Capability)Provider|ops\/workspace\/OpsWorkspaceProvider|integrations\/supabase\/(opsClient|client))$/ },
        () => ({ path: "fixture", namespace: "mock" }));
      b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
        contents: `
          const id="10000000-0000-4000-8000-000000000001";
          export const useAuth=()=>({user:{id:"owner"},isClubOwner:true,loading:false}),
            supabase={},opsClient={rpc:async(name,args)=>{
              if(name!=="assistant_owner_support" || args.p_club!==id)throw Error("unexpected report");
              return {data:{day:args.p_day,revision:1,timezone:"Asia/Ho_Chi_Minh",
                start:"2026-08-10T06:00:00+07:00",endExclusive:"2026-08-11T06:00:00+07:00",
                opened:1,closed:0,waiting:0,assigned:1,backlog:1,
                sources:{opened:[id],closed:[],waiting:[],assigned:[id]},
                timing:{take:10,reply:65,close:null,cases:[{id,opened:true,closed:false,take_id:"42",
                  take_seconds:10,request_id:"20000000-0000-4000-8000-000000000001",reply_seconds:65,close_seconds:null}]},
                invitations:{sent:["111:81","111:82"],confirmed:[],unresolved:["111:81"],
                  rated:["111:81","111:82"],unknown:["111:83"]},
                feedback:{resolved:[],unresolved:["111:81"],ratings:{"111:81":1,"111:82":4},csat:2.5}}};
            }},useOpsAuth=useAuth,useOpsWorkspace=()=>({selectedClubId:id}),
            useOpsCapabilities=()=>({moduleClubIds:()=>[id],clubs:[{id,name:"CLB thử nghiệm A"}],
              scope:[{club_id:id,can_owner:true}]});
        `,
      }));
    }}],
  });
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html; charset=utf-8");
    if (req.url === "/app.js") return res.end(result.outputFiles[0].contents);
    res.end(req.url === "/away" ? "<p>Away</p>" :
      '<div id="app"></div><script src="/app.js"></script>');
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let browser;
  try {
    browser = await chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
    const origin = "http://127.0.0.1:" + server.address().port;
    for (const route of ["/ops", "/"]) for (const width of [390, 820, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 860 } });
      page.setDefaultTimeout(5000);
      await page.goto(origin + route + "?club=10000000-0000-4000-8000-000000000001&date=2026-08-10");
      await page.getByText("Đối chiếu tài chính ngày này").waitFor();
      await page.getByText("Xem báo cáo CSKH").waitFor();
      if (route === "/ops") {
        await page.getByText("Xem báo cáo CSKH").click();
        await page.getByText("CSAT 2,5/5 · 2 lượt chấm").waitFor();
        await page.getByText("Chưa trả lời về kết quả · 1/2 · 50%").waitFor();
        await page.getByText("Đối chiếu 2 lời mời · 1 tin thiếu bằng chứng").click();
        await page.getByText("111:83 · Chưa xác minh lời mời").waitFor();
        await page.getByText("111:82 · Chưa trả lời · Đã chấm sao").waitFor();
        await page.getByText(/phản hồi đầu có biên nhận · 1 phút 5 giây · 1\/1/).click();
        await page.getByText(/Mã gửi 20000000-0000-4000-8000-000000000001/).waitFor();
        await page.getByText("1 sao · 1 lượt").click();
        await page.getByText("111:81 · Chưa giải quyết", { exact: true }).waitFor();
      }
      await page.goto(origin + "/away");
      await page.evaluate(() => history.back());
      await page.getByText("Đối chiếu tài chính ngày này").waitFor();
      assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.restored || "null")), { prior: false, support: false });
      await page.evaluate(() => { delete sessionStorage.restored; });
      await page.goto(origin + "/away");
      await page.evaluate(() => sessionStorage.denied = "1");
      await page.evaluate(() => history.back());
      await page.getByText("Bạn không có quyền xem CLB này").waitFor();
      assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.restored || "null")), { prior: false, support: false });
      console.log("PASS persisted restore", route, width);
      await page.close();
    }
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
