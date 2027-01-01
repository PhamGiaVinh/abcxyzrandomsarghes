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
  schedule: {
    id: "main",
    calendar: true,
    startTime: "2026-12-28T19:00:00+07:00",
    dayOffset: 0,
  },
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

Deno.test("service lists preserve named aliases, amounts, pending choices and missing sources", async () => {
  const articles: Article[] = ["Phòng", "Xe", "Món", "Phòng, Xe", "12", "500", "Phí 12,500", "Phí 12"]
    .map((answer, i) => ({
      ...schedule, id: "item" + i, topic: "policy", schedule: undefined, questions: [answer], answer,
    }));
  check((await ask("Phòng, Xe và Món", articles)).text === "Phòng, Xe\n\nMón");
  check((await ask("Món, Phí 12,500 và Xe", articles)).text === "Món\n\nPhí 12,500\n\nXe");
  const plain = articles.filter(a => a.id !== "item3");
  const input = { articles: plain, now, clubId: "alpha", locale: "vi", text: "Phòng, Xe và Món" };
  const pending = { clubId: "alpha", locale: "vi", options: [{ name: "Xe", id: "old", version: 1 }] };
  for (const result of [
    await answerPublic({ ...input, pending }),
    await ask(input.text, plain.filter(a => a.answer !== "Xe")),
    await ask("Phòng, 12,500 và Món", plain),
    await ask("Phòng, Xe và Món và Xe và Phòng và Món", plain),
  ]) check(result.needsStaff && !result.sources.length);
});

Deno.test("split exact FAQs in user order, deduplicate and refer only missing parts", async () => {
  const ride: Article = {
    ...schedule,
    id: "ride",
    topic: "transport",
    answer: "Xe 15:00",
    questions: ["Giờ xe?"],
  };
  for (
    const [text, staff] of [
      ["Giờ xe? Lịch giải hôm nay？Giờ xe?", false],
      ["Giờ xe?\nLịch giải hôm nay? Tôi ngồi đâu?", true],
    ] as const
  ) {
    let calls = 0;
    const result = await answerPublic({
      articles: [schedule, ride],
      text,
      clubId: "alpha",
      locale: "vi",
      now,
      select: () => {
        calls++;
        return Promise.resolve(null);
      },
    });
    check(
      !calls && result.needsStaff === staff && result.sources.map((s) =>
            s.id
          ).join() === "ride,day1" &&
        result.text.startsWith(ride.answer + "\n\n" + schedule.answer),
    );
  }
});

for (const [locale, ride, menu, separator, refund] of [
  ["vi", "Giờ xe", "Thực đơn", ". ", "Hoàn tiền cho tôi"],
  ["en", "Shuttle times", "Menu", "; ", "Refund my payment"],
  ["zh-CN", "班车时间", "菜单", "。", "请退款"],
  ["ja", "送迎時間", "メニュー", "！", "返金してください"],
  ["ko", "셔틀 시간", "메뉴", ". ", "환불해 주세요"],
  ["th", "เวลาเดินรถ", "เมนู", "! ", "ขอคืนเงิน"],
] as const) {
  Deno.test("sentence boundaries retain public answers and flag unresolved work " + locale, async () => {
    const articles: Article[] = [
      { ...schedule, locale, id: "bus", topic: "transport", questions: [ride], answer: "15:00" },
      { ...schedule, locale, id: "food", topic: "menu", questions: [menu], answer: "🍜" },
    ];
    let calls = 0;
    const query = (tail: string) => answerPublic({
      articles, locale, clubId: "alpha", now, text: ride + separator + tail,
      select: () => { calls++; return Promise.resolve(null); },
    });
    const both = await query(menu);
    check(!both.needsStaff && both.text === "15:00\n\n🍜");
    for (const tail of [refund, "XYZ"]) {
      const partial = await query(tail);
      check(partial.needsStaff && partial.text.startsWith("15:00\n\n"));
      check(partial.sources.length === 1 && partial.sources[0].id === "bus");
    }
    check(calls === 0);
  });
}

Deno.test("preserve dotted names and decimals within a multi-question turn", async () => {
  const ride: Article = {
    ...schedule, id: "ride", topic: "transport",
    questions: ["Xe 1.5 tấn tại TP.HCM"], answer: "15:00",
  };
  const result = await ask("Xe 1.5 tấn tại TP.HCM. Lịch giải hôm nay", [schedule, ride]);
  check(!result.needsStaff && result.sources.map(s => s.id).join() === "ride,day1");
});

Deno.test("long multi-intent response keeps only intact articles and offers staff", async () => {
  const first = { ...schedule, answer: "x".repeat(3000) };
  const second = {
    ...schedule,
    id: "ride",
    topic: "transport" as const,
    schedule: undefined,
    questions: ["Giờ xe?"],
    answer: "y".repeat(2000),
  };
  const result = await ask("Lịch giải hôm nay? Giờ xe?", [first, second]);
  check(
    result.text.length <= 4096 && result.needsStaff &&
      result.sources.length === 1 && result.text.startsWith(first.answer) &&
      !result.text.includes("yyyy"),
  );
});

Deno.test("ambiguous follow-up uses only a current single schedule reference", async () => {
  const row = (id: string, event: string, question: string): Article => ({
    ...schedule,
    id,
    schedule: { id: event, startTime: "2099-01-01T10:00:00Z" },
    questions: [question],
    answer: id,
  });
  const start = row("start", "A", "Flight A?");
  const price = row("price", "A", "Giá?");
  const other = row("other", "B", "Giá?");
  const articles = [start, price, other];
  for (
    const [id, version, expected] of [["start", 2, "price"], ["start", 1, ""], [
      "foreign",
      2,
      "",
    ]] as const
  ) {
    const result = await answerPublic({
      articles,
      clubId: "alpha",
      text: "Giá?",
      locale: "vi",
      now,
      previous: { id, version },
    });
    check(
      (result.sources[0]?.id ?? "") === expected &&
        !result.needsStaff &&
        (expected ? !result.clarification : result.clarification === "event"),
    );
  }
});
