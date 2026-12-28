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
      import Digest from "@/pages/OwnerDailyDigest";
      import { ownerDailyDigestFixtureClubScopeSource as scope } from "@/ops/digest/ownerDailyDigestFixtures";
      const list = scope.listClubs;
      scope.listClubs = async () => sessionStorage.denied ? [] : list();
      window.addEventListener("pageshow", e => {
        if (e.persisted) window.restored = {
          prior: document.body.textContent.includes("CLB thử nghiệm A"),
          support: document.body.textContent.includes("Xem báo cáo CSKH"),
        };
      });
      createRoot(document.getElementById("app")).render(<BrowserRouter><Digest /></BrowserRouter>);
    ` },
    bundle: true, write: false, jsx: "automatic", minify: true,
    alias: { "@": path.resolve("src") },
    define: { "process.env.NODE_ENV": '"production"',
      "import.meta.env": JSON.stringify({ DEV: true, VITE_ASSISTANT_OWNER: "true" }) },
    plugins: [{ name: "fixture", setup(b) {
      b.onResolve({ filter: /^@\/(hooks\/useAuth|integrations\/supabase\/client)$/ },
        () => ({ path: "fixture", namespace: "mock" }));
      b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
        contents: 'export const useAuth=()=>({user:{id:"owner"},isClubOwner:true,loading:false}),supabase={};',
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
    for (const width of [390, 820, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 860 } });
      page.setDefaultTimeout(5000);
      await page.goto(origin + "/?club=10000000-0000-4000-8000-000000000001&date=2026-08-10");
      await page.getByText("Đối chiếu tài chính ngày này").waitFor();
      await page.getByText("Xem báo cáo CSKH").waitFor();
      await page.goto(origin + "/away");
      await page.evaluate(() => history.back());
      await page.getByText("Đối chiếu tài chính ngày này").waitFor();
      assert.deepEqual(await page.evaluate(() => window.restored), { prior: false, support: false });
      await page.evaluate(() => { delete window.restored; });
      await page.goto(origin + "/away");
      await page.evaluate(() => sessionStorage.denied = "1");
      await page.evaluate(() => history.back());
      await page.getByText("Bạn không có quyền xem CLB này").waitFor();
      assert.deepEqual(await page.evaluate(() => window.restored), { prior: false, support: false });
      console.log("PASS persisted restore", width);
      await page.close();
    }
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
