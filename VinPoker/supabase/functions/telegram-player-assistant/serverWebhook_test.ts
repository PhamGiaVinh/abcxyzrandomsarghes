import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
for (const mode of ["staff", "foreign", "unavailable"]) {
  Deno.test("FAQ scope failure offers staff without using any article · " + mode, async () => {
    const bot = new Bot("fixture", { botInfo: {
      id: 12, is_bot: true, first_name: "Fixture", username: "fixture_bot",
      can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
      can_connect_to_business: false, has_main_web_app: false,
    } });
    const publicRow = {
      id: "hours", clubId: "A", locale: "vi", visibility: "public", topic: "policy",
      version: 1, approvedAt: 1, validFrom: 2, validUntil: 200, questions: ["Giờ?"], answer: "TEST",
    };
    const queued: unknown[] = [];
    const handle = createServerWebhook({ bot, clubId: "A", secret: "fixture", now: () => 50 },
      (path, init) => {
        if (path.endsWith("assistant_route_inbound")) return Promise.resolve(Response.json(false));
        if (path.endsWith("assistant_read_faq")) {
          if (mode === "unavailable") return Promise.resolve(new Response(null, { status: 503 }));
          const extra = mode === "foreign" ? { clubId: "B" } : { visibility: "staff" };
          return Promise.resolve(Response.json([publicRow, { ...publicRow, id: "other", ...extra }]));
        }
        if (!path.endsWith("assistant_queue_reply")) throw Error("unexpected RPC");
        queued.push(JSON.parse(String(init.body)));
        return Promise.resolve(new Response(null, { status: 204 }));
      });
    const response = await handle(new Request("http://localhost", {
      method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({ update_id: 1, message: {
        chat: { type: "private", id: 2 }, from: { id: 2, is_bot: false }, text: "Giờ?",
      } }),
    }));
    if (mode === "unavailable") {
      if (response.status !== 503 || queued.length) throw Error("transport failures must remain retryable");
    } else if (!response.ok || JSON.stringify(queued) !== JSON.stringify([{
      p_key: "12:1", p_chat: 2, p_locale: "vi", p_sources: [], p_staff: true, p_club: "A",
    }])) throw Error("expected only a scoped staff offer, HTTP " + response.status);
  });
}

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
    if (path.endsWith("assistant_route_inbound")) {
      return Promise.resolve(Response.json(false));
    }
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

for (const followUp of ["Yes", "Tôi ngồi bàn nào?", "Have I paid?"]) {
Deno.test("assigned case retries without bot interruption: " + followUp, async () => {
  const bot = new Bot("offline", {
    botInfo: {
      id: 11,
      is_bot: true,
      first_name: "Test",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  let calls = 0;
  const handle = createServerWebhook(
    { bot, clubId: "A", secret: "fixture", ticketEnabled: () => true },
    (path, init) => {
      if (!path.endsWith("assistant_route_inbound")) {
        throw Error(
          "unexpected lookup",
        );
      }
      const data = JSON.parse(String(init.body));
      if (
        data.p_key !== "11:8" || data.p_chat !== 77 || data.p_club !== "A" ||
        data.p_text !== followUp
      ) throw Error("wrong scope");
      calls++;
      return Promise.resolve(
        calls === 1 ? new Response(null, { status: 503 }) : Response.json(true),
      );
    },
  );
  const send = () =>
    handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({
          update_id: 8,
          message: {
            message_id: 12,
            chat: { type: "private", id: 77 },
            from: { id: 77, is_bot: false, language_code: "en" },
            text: followUp,
          },
        }),
      }),
    );
  if (
    (await send()).status !== 503 || (await send()).status !== 204 ||
    calls !== 2
  ) throw Error("route not exclusive");
});
}
Deno.test("feedback callback binds original private message and sender", async () => {
  const bot = new Bot("test", {
    botInfo: {
      id: 117,
      is_bot: true,
      first_name: "Bot",
      username: "test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  let calls = 0, acks = 0;
  bot.api.config.use((_prev, method) => {
    if (method === "answerCallbackQuery") acks++;
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  const handle = createServerWebhook(
    { bot, clubId: "a", secret: "test" },
    (path, init) => {
      const b = JSON.parse(String(init.body));
      calls++;
      if (
        !path.endsWith("/assistant_feedback") || b.p_vote !== "yes" ||
        b.p_message !== 99 || b.p_bot !== 117 || b.p_chat !== 77 ||
        b.p_club !== "a"
      ) throw Error("scope");
      return Promise.resolve(Response.json(true));
    },
  );
  for (const [i, id] of [78, 77].entries()) {
    const r = await handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "test" },
        body: JSON.stringify({
          update_id: i,
          callback_query: {
            id: "q",
            data: "vp_feedback:yes",
            from: { id, is_bot: false },
            message: {
              message_id: 99,
              date: 123,
              from: { id: 117 },
              chat: { type: "private", id: 77 },
            },
          },
        }),
      }),
    );
    if (!r.ok) throw Error("callback");
  }
  if (calls !== 1 || acks !== 1) throw Error("invalid vote count");
});
