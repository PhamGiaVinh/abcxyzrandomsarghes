import { Bot } from "grammy";
import { customerService } from "./customerMain.ts";
const club = crypto.randomUUID();
const settings: Record<string, string> = {
  VP_CUSTOMER_ENABLED: "true",
  VP_CUSTOMER_CLUB: club,
  VP_CUSTOMER_BOT_ID: "12",
  VP_OWNER_BOT_ID: "15",
  VP_CUSTOMER_WEBHOOK_SECRET: "fixture",
  VP_CUSTOMER_BOT_TOKEN: "fixture",
  SUPABASE_URL: "https://fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
};
function fixture() {
  return new Bot("fixture", {
    botInfo: {
      id: 12,
      is_bot: true,
      first_name: "Test",
      username: "test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
}
Deno.test("customer startup defaults off and rejects shared or mismatched bot IDs", async () => {
  if (await customerService(() => undefined, fixture)) throw Error("started");
  for (const id of ["15", "16"]) {
    const [outcome] = await Promise.allSettled([
      customerService(
        (k) => k === "VP_CUSTOMER_BOT_ID" ? id : settings[k],
        fixture,
      ),
    ]);
    if (
      outcome.status !== "rejected" ||
      !String(outcome.reason).includes(
        id === "15" ? "invalid customer configuration" : "wrong customer bot",
      )
    ) throw Error("wrong binding");
  }
});
Deno.test("customer route isolated from worker, staff and private schedule", async () => {
  const service = await customerService((k) => settings[k], fixture);
  if (!service) throw Error("not started");
  const request = (path: string, secret = "fixture") =>
    service.handle(
      new Request("https://fixture.invalid/" + path, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
        body: '{"update_id":1}',
      }),
    );
  for (const path of ["telegram/owner", "dispatch", "telegram/customer/run"]) {
    if ((await request(path)).status !== 404) throw Error("public worker");
  }
  if (
    (await request("telegram/customer", "invalid")).status !== 403 ||
    (await request("telegram/customer")).status !== 204
  ) throw Error("webhook");
  const stop = new AbortController();
  const original = globalThis.fetch;
  const calls: string[] = [];
  try {
    globalThis.fetch = (url, init) => {
      const args = JSON.parse(String((init as RequestInit).body));
      if (args.p_club !== club || args.p_bot !== 12) throw Error("scope");
      calls.push(String(url).split("/").pop()!);
      if (calls.length >= 2) stop.abort();
      return Promise.resolve(Response.json(null));
    };
    await service.run(stop.signal);
    if (calls.join() !== "assistant_claim_reply,assistant_claim_staff_reply") {
      throw Error(calls.join());
    }
  } finally {
    globalThis.fetch = original;
  }
});
const net = await Deno.permissions.query({ name: "net", host: "127.0.0.1" });
Deno.test(
  { ignore: net.state !== "granted" },
  async function loopbackCustomerHTTP() {
    const service = await customerService((k) => settings[k], fixture);
    if (!service) throw Error("not started");
    const server = Deno.serve(
      { hostname: "127.0.0.1", port: 0, onListen() {} },
      service.handle,
    );
    try {
      for (
        const [path, secret, status] of [
          ["owner", "fixture", 404],
          ["customer", "bad", 403],
          ["customer", "fixture", 204],
        ] as const
      ) {
        const response = await fetch(
          "http://127.0.0.1:" + server.addr.port + "/telegram/" + path,
          {
            method: "POST",
            headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
            body: '{"update_id":2}',
          },
        );
        await response.text();
        if (response.status !== status) throw Error("route " + path);
      }
    } finally {
      await server.shutdown();
    }
  },
);
