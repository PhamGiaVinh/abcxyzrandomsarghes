// Exercise the compiled player app, router and login form. No live network.
const { chromium } = require("playwright");
const { mkdtempSync, readFileSync, existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const assert = require("node:assert/strict");
const root = resolve(process.argv[2]);
const out = mkdtempSync(join(tmpdir(), "vp-owner-route-"));
console.log(out);
const origin = "http://127.0.0.1:56485", api = "http://127.0.0.1:56484";
const club = "92000000-0000-4000-8000-000000000001";
const id = "91000000-0000-4000-8000-000000000001";
const ticket = "93000000-0000-4000-8000-000000000001";
const day = "2026-12-01", path = "/club/admin/daily-digest";
const target = path + "?club=" + club + "&date=" + day + "&supportRevision=2";
const user = {
  id,
  email: "owner@example.test",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  role: "authenticated",
  aud: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const snap = {
  revision: 2,
  day,
  timezone: "Asia/Ho_Chi_Minh",
  start: day + "T06:00:00+07:00",
  endExclusive: "2026-12-02T06:00:00+07:00",
  generatedAt: "2026-12-02T07:00:00+07:00",
  opened: 1,
  closed: 0,
  backlog: 1,
  waiting: 1,
  assigned: 0,
  uncertainStaff: 0,
  oldestWaitingSeconds: 3600,
  sources: {
    opened: [ticket],
    closed: [],
    waiting: [ticket],
    assigned: [],
    uncertainStaff: [],
  },
  activity: {
    contacts: [],
    answers: [],
    offers: [],
    clarifications: [],
    decisions: [],
    unconfirmed: [],
  },
  feedback: { resolved: [], unresolved: [], ratings: {}, csat: null },
};
const queue = {
  club,
  asOf: "2026-12-02T08:00:00+07:00",
  pending: [{
    id: ticket,
    dept: "cashier",
    zone: snap.timezone,
    revision: 1,
    opened_at: "2026-12-02T05:00:00+07:00",
    due: "2026-12-02T07:30:00+07:00",
    overdue: true,
    destinations: [],
  }],
};
async function run(browser, width, mode = "owner") {
  const account = mode === "unconfirmed"
    ? { ...user, email_confirmed_at: null }
    : user;
  const destination = mode === "foreign"
    ? target.replace(club, club.slice(0, -1) + "2")
    : target;
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    serviceWorkers: "block",
    locale: "vi-VN",
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const calls = [], errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  let denied = false, logins = 0;
  await context.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url());
    const p = url.pathname;
    if (url.origin === origin) {
      const file = join(
        root,
        req.resourceType() === "document" ? "index.html" : p,
      );
      if (
        !existsSync(file) ||
        !/\.(html|css|js|json|png|svg|woff2?|webp|ico|jpg)$/.test(file)
      ) return route.abort();
      return route.fulfill({ path: file });
    }
    if (url.origin !== api) return route.abort();
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, GET, OPTIONS",
      "access-control-allow-headers":
        req.headers()["access-control-request-headers"] || "*",
    };
    const send = (json, status = 200) =>
      route.fulfill({ headers, json, status });
    if (req.method() === "OPTIONS") {
      return route.fulfill({ headers, status: 204 });
    }
    if (p === "/auth/v1/token") {
      logins++;
      return send({
        user: account,
        access_token: "offline",
        refresh_token: "offline",
        token_type: "bearer",
        expires_in: 3600,
      });
    }
    if (p === "/auth/v1/user") return send(account);
    if (p === "/rest/v1/clubs") return send([{ id: club }]);
    if (p === "/rest/v1/rpc/list_owner_daily_digest_clubs") {
      return send([{ club_id: club, club_name: "VinPoker TEST" }]);
    }
    if (p === "/rest/v1/rpc/get_latest_owner_daily_digest_artifact") {
      return send(null);
    }
    if (p.startsWith("/rest/v1/rpc/assistant_")) {
      const method = p.split("/").pop();
      calls.push([method, req.postDataJSON()]);
      if (method === "assistant_support_version") return send(snap);
      if (method === "assistant_sla_queue") {
        return denied ? send({ code: "42501" }, 403) : send(queue);
      }
      return send({ code: "unexpected" }, 400);
    }
    return send([]);
  });
  try {
    await page.goto(origin + destination + "#support-day");
    await page.locator('input[type="email"]:visible').fill(user.email);
    assert.equal(new URL(page.url()).searchParams.get("next"), destination);
    assert.equal(calls.length, 0);
    await page.locator('input[type="password"]:visible').fill(
      "offline-fixture",
    );
    await page.locator('[role="tabpanel"]:visible button.gradient-gold')
      .click();
    if (mode !== "owner") {
      if (mode === "unconfirmed") {
        await page.waitForURL(origin + "/verify-email");
      } else await page.getByText("Bạn không có quyền xem CLB này").waitFor();
      assert.equal(await page.locator("#support-day").count(), 0);
      assert.equal(logins, 1);
      assert.deepEqual(calls, []);
      console.log("PASS no support read", mode);
      return;
    }
    await page.getByText("Xem báo cáo CSKH · Bản 2", { exact: true }).click();
    await page.getByText(/Asia\/Ho_Chi_Minh · Bản 2 · Lịch sử/).waitFor();
    assert.equal(page.url().split("#")[0], origin + target);
    assert.equal(logins, 1);
    await page.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00").click();
    await page.getByRole("button", {
      name: /Quá hạn lâu nhất · Thu ngân · 30 phút/,
    }).click();
    assert.ok(
      await page.evaluate(
        (t) => document.activeElement.textContent.includes(t),
        ticket,
      ),
    );
    assert.equal(
      await page.evaluate(() =>
        document.documentElement.scrollWidth > innerWidth
      ),
      false,
    );
    assert.ok(
      (await page.locator("body").innerText()).includes(
        "Chờ nhận phiếu lâu nhất lúc 06:00 · 1 giờ 0 phút",
      ),
    );
    await page.getByText("Đăng nhập thành công!", { exact: true }).waitFor({
      state: "hidden",
    });
    await page.screenshot({ path: join(out, "queue-" + width + ".png") });
    denied = true;
    await page.getByText("Xem hạn phản hồi hiện tại").click();
    await page.getByText(
      "Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.",
    ).waitFor();
    await page.locator("#support-day").waitFor({ state: "detached" });
    assert.equal(await page.getByText(ticket, { exact: false }).count(), 0);
    assert.deepEqual(calls, [
      ["assistant_support_version", {
        p_club: club,
        p_day: day,
        p_revision: 2,
      }],
      ["assistant_sla_queue", { p_club: club }],
      ["assistant_sla_queue", { p_club: club }],
    ]);
    assert.deepEqual(errors, []);
    console.log(
      "PASS compiled digest link, sign-in, revision, queue and 403 clearing",
      width,
    );
  } catch (e) {
    console.log(
      "failed stage",
      new URL(page.url()).pathname,
      logins,
      calls.map((c) => c[0]),
      errors,
    );
    await page.screenshot({ path: join(out, "failed.png") });
    throw e;
  } finally {
    await context.close();
  }
}
(async () => {
  assert.match(
    readFileSync(join(root, "index.html"), "utf8"),
    /assets\/player-/,
  );
  const browser = await chromium.launch({ headless: true });
  try {
    await run(browser, 390, "unconfirmed");
    await run(browser, 390, "foreign");
    for (const width of [390, 820, 1440]) await run(browser, width);
  } finally {
    await browser.close();
  }
})();
