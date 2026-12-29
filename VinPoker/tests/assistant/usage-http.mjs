import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";

export async function usageHttp({ sql, root, owner, other }) {
  const club = "92000000-0000-4000-8000-000000000001";
  const slots = JSON.parse(
    sql(
      "SELECT to_json(slots) FROM public.assistant_journeys WHERE request_id=990",
    ),
  );
  const call = (rpc, body, user = owner) =>
    fetch("http://127.0.0.1:56484/rpc/" + rpc, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + user,
      },
      body: JSON.stringify(body),
    });
  const scope = (index) => ({ p_club: club, p_slot: slots[index] });
  assert.equal(
    (await call("assistant_usage_orders", scope(4), other)).status,
    403,
  );
  for (const n of [2, 3]) {
    assert.deepEqual(
      await (await call("assistant_usage_orders", scope(n))).json(),
      [],
    );
  }
  const [row] = await (await call("assistant_usage_orders", scope(4))).json();
  assert.equal(row.used, null);
  const bundle = await build({
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
      import {createRoot} from "react-dom/client";
      import Inventory from "./src/ops/digest/OwnerSupportDayInventory";
      createRoot(document.getElementById("root")).render(<Inventory club="${club}" />);
    `,
    },
    write: false,
    bundle: true,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "local-client",
      setup(b) {
        b.onResolve(
          { filter: /^@\/integrations\/supabase\/client$/ },
          () => ({ path: "client", namespace: "fixture" }),
        );
        b.onLoad(
          { filter: /.*/, namespace: "fixture" },
          () => ({
            resolveDir: root,
            contents: `
        import { createClient } from "@supabase/supabase-js";
        export const supabase=createClient(location.origin,"local-only",{
          auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      `,
          }),
        );
      },
    }],
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(5000);
    let writes = 0, lost = false, rejected = 0, nightWrites = 0;
    await page.route("**/*", async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== "http://127.0.0.1:56484") return route.abort();
      if (request.isNavigationRequest()) {
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div>',
        });
      }
      const rpc = url.pathname.split("/").at(-1);
      if (
        ![
          "assistant_usage_orders",
          "assistant_verify_usage",
          "assistant_room_night_orders",
          "assistant_verify_room_night",
          "assistant_inventory_list",
        ].includes(rpc)
      ) return route.abort();
      const response = await call(rpc, request.postDataJSON());
      const body = await response.text();
      if (rpc === "assistant_verify_room_night") {
        nightWrites++;
        if (response.ok) return route.abort("connectionreset");
      }
      if (rpc === "assistant_verify_usage") {
        writes++;
        if (!response.ok) rejected++;
        if (writes === 2 && response.ok) {
          lost = true;
          return route.abort("connectionreset");
        }
      }
      return route.fulfill({
        status: response.status,
        contentType: "application/json",
        body,
      });
    });
    await page.goto("http://127.0.0.1:56484/");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByLabel("Từ ngày (UTC)").fill("2024-10-30");
    await page.getByRole("button", { name: "Xem 7 ngày" }).click();
    const load = page.getByRole("button", { name: "Đối chiếu lên xe" });
    await load.first().waitFor();
    for (const btn of await load.all()) await btn.click();
    const article = page.locator("article").filter({ hasText: row.order });
    const submit = async () => {
      await article.getByLabel("Giờ thực tế (UTC)").fill("2024-11-02T11:30");
      await article.getByLabel("Mã chứng từ nội bộ").fill("TEST-LOST-5");
      page.once("dialog", (dialog) => dialog.accept());
      await article.getByRole("button", { name: "Xác nhận khách đã lên xe" })
        .click();
      await page.getByText(/Chưa xác minh được kết quả/).waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Xác nhận khách đã lên xe" })
          .count(),
        0,
        "stale form after unknown result",
      );
    };
    const reload = page.getByRole("button", {
      name: "Tải lại danh sách",
      exact: true,
    });
    // Simulate a previously submitted cancellation reaching the operator after listing.
    sql(
      `INSERT INTO public.assistant_service_cancellations(order_id,journey,requested_at)
      SELECT (o->>'id')::uuid,j.id,i.starts_at-interval '1 hour'
      FROM public.assistant_journeys j CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
      JOIN public.assistant_inventory i ON i.id=(o#>>'{slots,0,id}')::uuid
      WHERE j.request_id=990 AND i.id=j.slots[5];`,
    );
    await submit();
    assert.equal(rejected, 1);
    assert.deepEqual(
      await (await call("assistant_usage_orders", scope(4))).json(),
      [],
    );
    assert.equal(
      sql(
        "SELECT count(*) FROM public.assistant_service_usage WHERE receipt='TEST-LOST-5'",
      ).trim(),
      "0",
    );
    const decision = await call("assistant_service_cancel_decide", {
      p_club: club,
      p_order: row.order,
      p_approve: false,
      p_clearance_ref: null,
    });
    assert.equal(await decision.json(), "DECLINED");
    await reload.click();
    await submit();
    assert.ok(lost);
    await reload.click();
    await page.getByText(/Đã lên xe · 2024-11-02 11:30 UTC · TEST-LOST-5/)
      .waitFor();
    for (const width of [820, 1440]) {
      await page.setViewportSize({ width, height: 960 });
      await page.reload();
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.getByLabel("Từ ngày (UTC)").fill("2024-10-30");
      await page.getByRole("button", { name: "Xem 7 ngày" }).click();
      await load.first().waitFor();
      for (const btn of await load.all()) await btn.click();
      await article.getByText(/Đã lên xe · 2024-11-02 11:30 UTC · TEST-LOST-5/)
        .waitFor();
      assert.equal(await article.locator("form").count(), 0);
    }
    const [night] = await (await call("assistant_room_night_orders", scope(5))).json();
    assert.equal(night.ready, true);
    assert.equal(night.proof, null);
    const proofArgs = { ...scope(5), p_order: night.order, p_receipt: "TEST-NIGHT-LOST" };
    assert.equal((await call("assistant_room_night_orders", scope(5), other)).status, 403);
    assert.equal((await call("assistant_verify_room_night", proofArgs, other)).status, 403);
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const date = new Date(night.start).toISOString();
      await page.getByLabel("Từ ngày (UTC)").fill(date.slice(0, 10));
      await page.getByRole("button", { name: "Xem 7 ngày" }).click();
      const selected = page.locator("article").filter({ hasText: "Phòng · " + date.slice(0, 16).replace("T", " ") + " UTC" });
      const inspect = selected.getByRole("button", { name: "Đối chiếu đêm lưu trú" });
      await inspect.click();
      if (width === 390) {
        await page.getByLabel("Mã chứng từ cho đêm này").fill("test-night-lost");
        page.once("dialog", dialog => dialog.accept());
        await page.getByRole("button", { name: "Xác nhận khách đã lưu trú" }).click();
        await page.getByText(/Chưa xác minh được đêm lưu trú/).waitFor();
        assert.equal(await page.getByLabel("Mã chứng từ cho đêm này").count(), 0);
        await inspect.click();
      }
      await page.getByText("Đã xác minh · TEST-NIGHT-LOST").waitFor();
      const [saved] = await (await call("assistant_room_night_orders", scope(5))).json();
      assert.equal(saved.order, night.order);
      assert.equal(saved.slot, slots[5]);
      assert.ok(saved.proof);
      await page.getByText("Mã xác nhận " + saved.proof).waitFor();
      assert.equal(await page.getByLabel("Mã chứng từ cho đêm này").count(), 0);
    }
    assert.equal(nightWrites, 1);
    assert.equal(sql("SELECT count(*) FROM public.assistant_room_nights WHERE receipt='TEST-NIGHT-LOST'").trim(), "1");
    console.log("PASS owner-only second night, committed response loss, one write, same proof at 390/820/1440");
    assert.equal(writes, 2);
    assert.equal(rejected, 1);
    assert.equal(
      sql(
        "SELECT count(*) FROM public.assistant_service_usage WHERE receipt='TEST-LOST-5'",
      ).trim(),
      "1",
    );
    console.log(
      "PASS owner inventory via Supabase JS, PostgREST, blocked orders and committed response loss",
    );
  } finally {
    await browser.close();
  }
}
