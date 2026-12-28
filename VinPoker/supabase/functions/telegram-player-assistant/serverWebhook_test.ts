import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("server uses scoped RPC twice and live schedule reader before enqueue", async () => {
  const paths: string[] = [];
  let reply = "";
  const bot = new Bot("fixture", {
    botInfo: {
      id: 12,
      is_bot: true,
      first_name: "Fixture",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  const start = "2027-01-01T12:00:00Z";
  const handle = createServerWebhook({
    bot,
    clubId: "A",
    secret: "fixture",
    now: () => 100,
  }, (path, init) => {
    paths.push(path);
    if (path === "/rest/v1/rpc/assistant_queue_reply") {
      const body = JSON.parse(String(init.body));
      if (
        body.p_club !== "A" || body.p_key !== "12:1" || body.p_chat !== 2 ||
        body.p_sources[0].version !== 1
      ) throw Error("scope");
      reply = body.p_sources[0].id;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (path.startsWith("/rest/v1/tournaments?")) {
      return Promise.resolve(
        Response.json([{
          id: "t",
          club_id: "A",
          deleted_at: null,
          start_time: start,
          status: "scheduled",
        }]),
      );
    }
    if (
      path !== "/rest/v1/rpc/assistant_read_faq" || init.method !== "POST" ||
      init.body !== JSON.stringify({ p_club: "A" })
    ) throw Error("scope");
    return Promise.resolve(Response.json([{
      id: "x",
      version: 1,
      clubId: "A",
      locale: "vi",
      topic: "schedule",
      schedule: { id: "t", startTime: start },
      visibility: "public",
      questions: ["Giờ?"],
      answer: "12:00 UTC",
      approvedAt: 1,
      validFrom: 1,
      validUntil: 200,
    }]));
  });
  const res = await handle(
    new Request("http://localhost", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({
        update_id: 1,
        message: {
          chat: { type: "private", id: 2 },
          from: { id: 2, is_bot: false },
          text: "Giờ?",
        },
      }),
    }),
  );
  if (!res.ok || reply !== "x" || paths.length !== 4) {
    throw Error("server reply");
  }
});
