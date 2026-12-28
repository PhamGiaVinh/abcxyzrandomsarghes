import { Bot } from "grammy";
import { createServerWebhook } from "./serverWebhook.ts";

const cases = [
  ["vi", "Có", "Không", "Đồng ý!", "Không cần.", "Có?", "Có nếu miễn phí"],
  ["en", "Yes", "No", "Yes please!", "No thanks.", "Yes?", "Yes if it's free"],
  ["zh-CN", "是的", "不用", "好的！", "不需要。", "好的？", "如果免费就好"],
  ["ko", "네", "아니요", "좋아요!", "괜찮습니다.", "네?", "무료라면 좋아요"],
  [
    "ja",
    "はい",
    "いいえ",
    "お願いします！",
    "結構です。",
    "はい？",
    "無料ならお願いします",
  ],
  ["th", "ใช่", "ไม่", "ตกลง!", "ไม่ต้องค่ะ", "ใช่ไหม", "ถ้าฟรีก็ตกลง"],
];
for (const [group, [locale, ...answers]] of cases.entries()) {
  for (const [n, text] of answers.entries()) {
    const id = "T" + String(group * 30 + n + 19).padStart(3, "0");
    Deno.test(id + " support consent " + locale + " " + text, async () => {
      const bot = new Bot("offline", {
        botInfo: {
          id: 117,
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
      const calls: { path: string; data: Record<string, unknown> }[] = [];
      const handle = createServerWebhook(
        { bot, clubId: "A", secret: "demo" },
        (path, init) => {
          if (path.endsWith("assistant_route_inbound")) {
            return Promise.resolve(Response.json(false));
          }
          calls.push({ path, data: JSON.parse(String(init.body)) });
          if (path.endsWith("read_faq")) {
            return Promise.resolve(Response.json([]));
          }
          if (path.endsWith("pending_question")) {
            return Promise.resolve(Response.json(null));
          }
          return Promise.resolve(new Response(null, { status: 204 }));
        },
      );
      const result = await handle(
        new Request("http://localhost", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "demo" },
          body: JSON.stringify({
            update_id: 17,
            message: {
              message_id: 30,
              chat: { type: "private", id: 77 },
              from: { id: 77, is_bot: false, language_code: locale },
              text,
            },
          }),
        }),
      );
      if (!result.ok) throw Error("webhook");
      const decisions = calls.filter((c) =>
        c.path.endsWith("assistant_support_decision")
      );
      if (n < 4) {
        const data = decisions[0]?.data;
        if (
          calls.length !== 1 || data?.p_accept !== (n % 2 === 0) ||
          data.p_club !== "A" || data.p_chat !== 77 || data.p_message !== 30 ||
          data.p_key !== "117:17" || data.p_locale !== locale
        ) throw Error("wrong decision");
      } else if (
        decisions.length ||
        !calls.some((c) =>
          c.path.endsWith("queue_reply") && c.data.p_staff === true
        )
      ) throw Error("ambiguous consent");
    });
  }
}
