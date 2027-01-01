import { Bot } from "grammy";
import { openDemoOutbox } from "./demoOutbox.ts";
import { createCustomerWebhook } from "./webhook.ts";
import type { Article } from "./publicKnowledge.ts";

const faq = [
  ["vi", "Giải bắt đầu lúc nào?", "Giải bắt đầu lúc"],
  ["en", "When does the tournament start?", "The tournament starts at"],
  ["zh-CN", "比赛几点开始？", "比赛开始时间为"],
  ["ja", "大会は何時からですか？", "大会の開始時刻は"],
  ["ko", "대회는 언제 시작하나요?", "대회 시작 시간은"],
  ["th", "การแข่งขันเริ่มกี่โมง", "การแข่งขันเริ่มเวลา"],
];
const clubs = ["TEST-A", "TEST-B"];
const starts = ["2026-12-28T12:00:00+07:00", "2026-12-28T16:00:00+07:00"];
const articles: Article[] = clubs.flatMap((clubId, i) =>
  faq.map(([locale, question, label]): Article => ({
    id: clubId + "-" + locale,
    clubId,
    locale,
    version: 1,
    topic: "schedule",
    schedule: { id: clubId + "-event", startTime: starts[i] },
    visibility: "public",
    approvedAt: 10,
    validFrom: 20,
    validUntil: 200,
    questions: [question],
    answer: label + " " + (i ? "16:00" : "12:00"),
  }))
);

export async function runDemo(path: string) {
  const outbox = openDemoOutbox(path);
  try {
    for (const [index, clubId] of clubs.entries()) {
      const bot = new Bot("offline-test", {
        botInfo: {
          id: 117 + index,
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
      const handle = createCustomerWebhook({
        bot,
        clubId,
        secret: "test-only",
        now: () => 100,
        readSchedule: () =>
          Promise.resolve({
            id: clubId + "-event",
            club_id: clubId,
            start_time: starts[index],
            status: "scheduled",
            deleted_at: null,
          }),
        loadArticles: () => Promise.resolve(articles),
        enqueueOnce: outbox.enqueueOnce,
      });
      for (
        const [id, [language_code, text]] of [...faq, [
          "vi",
          "Tôi ngồi ghế nào?",
        ]].entries()
      ) {
        const response = await handle(
          new Request("http://localhost", {
            method: "POST",
            headers: {
              "X-Telegram-Bot-Api-Secret-Token": "test-only",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              update_id: id + 1,
              message: {
                message_id: id + 1,
                date: 100,
                chat: { type: "private", id: 77 },
                from: {
                  id: 77,
                  is_bot: false,
                  first_name: "Test",
                  language_code,
                },
                text,
              },
            }),
          }),
        );
        if (!response.ok) throw Error("demo failed " + response.status);
      }
    }
    return clubs.flatMap(outbox.pending);
  } finally {
    outbox.close();
  }
}
if (import.meta.main) {
  for (const job of await runDemo(":memory:")) {
    console.log(job.clubId, job.needsStaff ? "STAFF" : "FAQ", job.text);
  }
}
