const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const root = fs.realpathSync(process.env.VP_BUILD);
const out = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "vp-entry-"));
const origin = "http://localhost";
const target = "/club/admin/daily-digest?club=92000000-0000-4000-8000-000000000001&date=2026-12-01&supportRevision=4";
(async () => {
  console.log(out);
  const browser = await chromium.launch();
  try {
    for (const width of [390, 820, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 }, serviceWorkers: "block",
      });
      const errors = [];
      page.on("pageerror", e => errors.push(e.name));
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        const file = path.resolve(root, route.request().isNavigationRequest()
          ? "index.html" : "." + url.pathname);
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file) ||
            !fs.statSync(file).isFile()) return route.abort();
        return route.fulfill({path: file});
      });
      await page.goto(origin + target);
      await page.waitForURL(url => url.pathname === "/auth", {timeout: 8000})
        .catch(() => { throw Error("missing login " + new URL(page.url()).pathname + " " + errors.join()); });
      if (new URL(page.url()).searchParams.get("next") !== target) throw Error("lost scope");
      await page.locator("input").first().waitFor({timeout: 5000});
      await page.locator('a[href="/forgot-password"]').click();
      await page.locator("#reset-email").waitFor({timeout: 5000});
      const back = page.locator('a[href^="/auth"]').first();
      await back.click();
      await page.waitForURL(url => url.pathname === "/auth", {timeout: 5000});
      if (new URL(page.url()).searchParams.get("next") !== target) throw Error("lost scope on return");
      await page.locator("input").first().waitFor({timeout: 5000});
      if (errors.length) throw Error(errors.join());
      await page.screenshot({path: path.join(out, width + ".png")});
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e.message.slice(0, 160)); process.exitCode = 1; });
