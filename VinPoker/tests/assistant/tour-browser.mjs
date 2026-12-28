import { chromium } from "playwright";
import { build } from "esbuild";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function tourBrowserTest({ root, sql, owner, other }) {
  const day = sql("SELECT current_date-8;").trim();
  const app = await build({
    stdin: {
      resolveDir: root, loader: "tsx",
      contents: `
        import {createRoot} from "react-dom/client";
        import {MemoryRouter} from "react-router-dom";
        import Dashboard from "./src/ops/digest/OwnerSupportDay";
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
        b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({ path: "local", namespace: "local" }));
        b.onLoad({ filter: /.*/, namespace: "local" }, () => ({
          resolveDir: root, contents: `
            import { createClient } from "@supabase/supabase-js";
            export const supabase = createClient(location.origin, "fixture", {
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
      if (!/^\/rest\/v1\/rpc\/(assistant_owner_support|assistant_bot_fees|get_tour_revenue_buy_close_v1)$/.test(url.pathname)) {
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
