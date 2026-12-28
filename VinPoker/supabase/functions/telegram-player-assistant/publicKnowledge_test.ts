import { answerPublic, type Article } from "./publicKnowledge.ts";

const now = Date.parse("2026-12-28T10:00:00+07:00");
const schedule: Article = {
  id: "day1",
  clubId: "alpha",
  version: 2,
  locale: "vi",
  topic: "schedule",
  visibility: "public",
  approvedAt: now - 200,
  validFrom: now,
  validUntil: now + 10000,
  questions: ["Lịch giải hôm nay?"],
  answer: "Main Event · Flight 1A · 19:00",
};
const ask = (text: string, articles: Article[], locale = "vi") =>
  answerPublic({ text, articles, now, clubId: "alpha", locale });
function check(ok: unknown) {
  if (!ok) throw Error("unexpected public response");
}

for (
  const [locale, question] of [
    ["vi", "LICH GIAI HOM NAY"],
    ["en-US", "Today's schedule?"],
    ["zh-CN", "今天的比赛时间？"],
    ["ja", "今日の予定は？"],
    ["ko", "오늘 경기 일정은?"],
    ["th", "วันนี้มีรายการอะไรบ้าง"],
  ]
) {
  Deno.test("approved answer follows Telegram language " + locale, async () => {
    const row = locale === "vi" ? schedule : {
      ...schedule,
      locale: locale.split("-")[0] === "en" ? "en" : locale,
      questions: [question],
    };
    const reply = await ask(question, [row], locale);
    check(reply.text === row.answer && reply.sources[0].version === 2);
  });
}

Deno.test("draft, stale, unapproved, private and cross-club rows are excluded before retrieval", async () => {
  for (
    const changes of [
      { clubId: "beta" },
      { approvedAt: null },
      { approvedAt: now + 1 },
      { validFrom: now + 1 },
      { validUntil: now },
      { visibility: "staff" as const },
      { locale: "ja" },
      { version: 0 },
    ]
  ) {
    const reply = await ask(schedule.questions[0], [{
      ...schedule,
      ...changes,
    }]);
    check(reply.sources.length === 0 && !reply.text.includes("19:00"));
  }
});

Deno.test("expired revision never reactivates superseded pricing", async () => {
  const reply = await ask(schedule.questions[0], [
    { ...schedule, version: 1 },
    { ...schedule, validFrom: now - 10, validUntil: now },
  ]);
  check(reply.sources.length === 0);
});

Deno.test("only validated selections can reach the reply, multiple questions can share a turn", async () => {
  const ride = {
    ...schedule,
    id: "ride",
    topic: "transport" as const,
    answer: "Xe đón lúc 15:00",
    questions: ["Giờ xe?"],
  };
  const reply = await answerPublic({
    text: "Mai tới sân bay có kịp chơi không?",
    clubId: "alpha",
    now,
    locale: "vi",
    articles: [schedule, ride, {
      ...schedule,
      id: "secret",
      visibility: "staff",
    }],
    select: ({ choices }) => {
      check(choices.length === 2);
      return Promise.resolve({ indexes: [1, 0], needsStaff: true });
    },
  });
  check(
    reply.sources.length === 2 && reply.text.includes(ride.answer) &&
      reply.text.includes(schedule.answer) && reply.needsStaff,
  );
});

Deno.test("invalid model selection and provider outage escalate without invented facts", async () => {
  for (
    const select of [
      () => Promise.resolve({ indexes: [9], needsStaff: false }),
      () =>
        Promise.resolve({ indexes: [0], needsStaff: false, answer: "fake" }),
      () => Promise.reject(Error("offline")),
    ]
  ) {
    const reply = await answerPublic({
      text: "Chi phí?",
      clubId: "alpha",
      now,
      locale: "vi",
      articles: [schedule],
      select,
    });
    check(
      reply.needsStaff && reply.sources.length === 0 &&
        !reply.text.includes("fake"),
    );
  }
});
