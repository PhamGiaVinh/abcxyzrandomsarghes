import { Bot } from "grammy";
import { createServerWebhook } from "./serverWebhook.ts";

// Public lookups and mixed requests must never issue booking writes.
import { connectors } from "./conversationExamples.ts";
import { scripts } from "./serviceExamples.ts";

for (
  const [group, [locale, policy, rule, room, price, menu, dish, book, seat]]
    of scripts.entries()
) {
  const action = ["Hoàn tiền cho tôi", "Refund my ticket", "给我退款", "환불해 주세요", "返金してください", "ขอคืนเงิน"][group];
  const plain = (s: string) => s.replace(/[?？]$/u, "");
  const joined = plain(room) + ", " + plain(menu) + connectors[group] + policy;
  const scenarios: [string, string[], boolean][] = [
    [policy, ["policy"], false],
    [room + "\n" + menu, ["room", "menu"], false],
    [menu + "\n" + policy + "\n" + menu, ["menu", "policy"], false],
    [room + "\n" + book, ["room"], true],
    [seat + "\n" + policy, ["policy"], true],
    [room, [], true],
    [action, [], true],
    [action + "\n" + policy, ["policy"], true],
    [joined, ["room", "menu", "policy"], false],
    [[menu, policy, room, menu].map(plain).join(connectors[group]), ["menu", "policy", "room"], false],
    [plain(menu) + "，" + room + "\n" + policy, ["menu", "room", "policy"], false],
    [joined, ["menu", "policy"], true],
  ];
  for (const [n, [text, expected, staff]] of scenarios.entries()) {
    const ticket = n < 6 ? "T" + String(group * 30 + n + 25).padStart(3, "0") : n < 8 ? "Operator handoff" : n === 11 ? "Withdrawn room" : "Joined services";
    Deno.test(ticket + " " + locale + " public service " + n, async () => {
      const articles = [["policy", policy, rule], ["policy", action, "WRONG"], ["room", room, price], [
        "menu",
        menu,
        dish,
      ]].map(([topic, q, answer]) => ({
        id: q === action ? "command" : topic,
        topic,
        locale,
        clubId: "A",
        version: 1,
        visibility: "public",
        approvedAt: 1,
        validFrom: 1,
        validUntil: 200,
        questions: [q],
        answer,
      }));
      const bot = new Bot("offline", {
        botInfo: {
          id: 111,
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
      let reads = 0;
      const writes: Record<string, unknown>[] = [];
      const handle = createServerWebhook({
        bot,
        clubId: "A",
        secret: "fixture",
        now: () => 100,
      }, (path, init) => {
        if (path.endsWith("assistant_route_inbound")) {
          return Promise.resolve(Response.json(false));
        }
        if (path.endsWith("pending_question")) {
          return Promise.resolve(Response.json(null));
        }
        if (path.endsWith("read_faq")) {
          reads++;
          // Remove the price between selection and enqueue.
          return Promise.resolve(
            Response.json(
              (n === 5 || n === 11) && reads === 2
                ? articles.filter((a) => a.id !== "room")
                : articles,
            ),
          );
        }
        if (path !== "/rest/v1/rpc/assistant_queue_reply") {
          throw Error("unexpected action");
        }
        writes.push(JSON.parse(String(init.body)));
        return Promise.resolve(new Response(null, { status: 204 }));
      });
      const response = await handle(
        new Request("http://localhost", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
          body: JSON.stringify({
            update_id: 1,
            message: {
              message_id: 8,
              chat: { id: 77, type: "private" },
              from: { id: 77, is_bot: false, language_code: locale },
              text,
            },
          }),
        }),
      );
      const job = writes[0];
      if (
        // A pure operator request has no public source to re-read.
        !response.ok || reads !== (text === action ? 1 : 2) || writes.length !== 1 ||
        job.p_standalone !== true || job.p_staff !== staff || job.p_locale !== locale ||
        JSON.stringify(job.p_sources) !==
          JSON.stringify(expected.map((id) => ({ id, version: 1 })))
      ) throw Error("public lookup changed scope or attribution");
    });
  }
}
