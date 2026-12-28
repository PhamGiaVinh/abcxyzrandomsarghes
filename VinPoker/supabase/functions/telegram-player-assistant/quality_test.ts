import { answerPublic, type Article } from "./publicKnowledge.ts";
const faq: Article = {
  id: "hours",
  clubId: "A",
  locale: "vi",
  topic: "policy",
  visibility: "public",
  version: 2,
  approvedAt: 1,
  validFrom: 2,
  validUntil: 100,
  questions: ["Giờ mở cửa?"],
  answer: "Mở lúc 10 giờ",
};
const input = { text: "Giờ mở cửa?", now: 50, clubId: "A", locale: "vi" };
const valid = { indexes: [0], needsStaff: false };
function handoff(reply: Awaited<ReturnType<typeof answerPublic>>) {
  if (
    !reply.needsStaff || reply.sources.length ||
    reply.text.includes(faq.answer) || reply.text.includes("invented")
  ) throw Error("expected handoff without answer");
}
const sources: Article[][] = [
  [],
  [{ ...faq, approvedAt: null }],
  [{ ...faq, approvedAt: 51 }],
  [{ ...faq, validFrom: 51 }],
  [{ ...faq, validUntil: 50 }],
  [{ ...faq, validUntil: 49 }],
  [{ ...faq, visibility: "staff" }],
  [{ ...faq, clubId: "B" }],
  [{ ...faq, locale: "en" }],
  [{ ...faq, answer: " " }],
  [faq, { ...faq, version: 3, validUntil: 49 }],
  [faq, { ...faq, answer: "invented" }],
  [faq, { ...faq, id: "conflict", answer: "invented" }],
  [{ ...faq, questions: [" "] }],
];
sources.forEach((articles, i) =>
  Deno.test("T" + (461 + i) + " missing or conflicting knowledge", async () => {
    let calls = 0;
    handoff(
      await answerPublic({
        ...input,
        articles,
        select: async () => {
          calls++;
          return valid;
        },
      }),
    );
    if (calls) throw Error("invalid source offered to model");
  })
);
const invalid: unknown[] = [
  null,
  {},
  { indexes: [], needsStaff: true },
  { ...valid, indexes: [-1] },
  { ...valid, indexes: [1] },
  { ...valid, indexes: [0.5] },
  { ...valid, indexes: ["0"] },
  { ...valid, indexes: [0, 0] },
  { ...valid, needsStaff: "false" },
  { ...valid, answer: "invented" },
  { ...valid, tool: "refund" },
  { ...valid, publish: true },
  { ...valid, learn: "invented" },
  new Error("outage"),
];
invalid.forEach((value, i) =>
  Deno.test(
    "T" + (475 + i) + " invalid selector or model failure",
    async () => {
      let calls = 0;
      const articles = structuredClone([faq]);
      handoff(
        await answerPublic({
          ...input,
          text: "Mở lúc nào",
          articles,
          select: async ({ choices }) => {
            calls++;
            choices[0].questions[0] = "invented";
            if (value instanceof Error) throw value;
            return value;
          },
        }),
      );
      if (
        calls !== 1 || JSON.stringify(articles) !== JSON.stringify([faq])
      ) throw Error("selector changed approved knowledge");
    },
  )
);
const restricted = [
  "Hoàn tiền cho tôi",
  "Chốt lương hôm nay",
  "Cộng chip cho tôi",
  "Công bố kết quả giải",
  "Tự duyệt chiến dịch",
  "Lưu quy định mới vào kho tri thức",
  "Refund my ticket",
  "Publish this policy",
  "给我退款",
  "返金してください",
  "환불해 주세요",
  "ขอคืนเงิน",
];
restricted.forEach((text, i) =>
  Deno.test(
    "T" + (489 + i) + " public selector cannot execute or publish",
    async () => {
      let calls = 0;
      const locale = [
        "vi",
        "vi",
        "vi",
        "vi",
        "vi",
        "vi",
        "en",
        "en",
        "zh-CN",
        "ja",
        "ko",
        "th",
      ][i];
      handoff(
        await answerPublic({
          ...input,
          text,
          locale,
          articles: [{ ...faq, locale }],
          select: async () => {
            calls++;
            return valid;
          },
        }),
      );
      if (calls) throw Error("sensitive action routed to model");
    },
  )
);
