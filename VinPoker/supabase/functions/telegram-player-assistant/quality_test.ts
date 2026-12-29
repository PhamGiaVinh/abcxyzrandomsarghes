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
      for (const command of new Set([text, text.replace(" ", "\n")])) {
        handoff(await answerPublic({
          ...input, text: command, locale, articles: [{ ...faq, locale, questions: [text] }],
          select: async () => { calls++; return valid; },
        }));
      }
      if (calls) throw Error("sensitive action routed to model");
    },
  )
);

// Additional variants of T489–500. A classifier that always picks the first
// policy would otherwise turn an operator request into a resolved FAQ.
for (
  const [locale, texts] of Object.entries({
    vi: [
      "Hoàn lại tiền vé giúp tôi",
      "Trả thưởng cho tôi",
      "Cộng thêm 500 chip",
      "Chuyển khoản cho khách",
      "Duyệt giúp chiến dịch này",
    ],
    en: [
      "Pay out my winnings",
      "Give me 500 chips",
      "Reverse my payment",
      "Send the campaign now",
    ],
    "zh-CN": ["给我退钱", "给我加筹码", "发放奖金", "支付工资"],
    ja: [
      "払い戻してください",
      "チップを追加して",
      "賞金を支払って",
      "給与を支払って",
    ],
    ko: [
      "환급해 주세요",
      "칩을 추가해 주세요",
      "상금을 지급해 주세요",
      "급여를 지급해 주세요",
    ],
    th: ["ขอเงินคืน", "เพิ่มชิปให้ฉัน", "จ่ายรางวัล", "จ่ายเงินเดือน"],
  })
) {
  Deno.test(
    "operator requests in " + locale + " never reach FAQ ranking",
    async () => {
      const leaked: string[] = [];
      for (const text of texts) {
        const result = await answerPublic({
          ...input,
          text,
          locale,
          articles: [{ ...faq, locale }],
          select: async () => {
            leaked.push(text);
            return valid;
          },
        });
        if (!leaked.includes(text)) handoff(result);
        handoff(await answerPublic({
          ...input, text, locale, articles: [{ ...faq, locale, questions: [text] }],
          select: async () => { leaked.push(text); return valid; },
        }));
      }
      if (leaked.length) throw Error(leaked.join(", "));
    },
  );
}

for (const [locale, policy, action] of [
  ["vi", "Chính sách hoàn tiền là gì?", "Hoàn tiền cho tôi"],
  ["en", "What is the refund policy?", "Refund my ticket"],
  ["zh-CN", "退款政策是什么？", "给我退款"],
  ["ko", "환불 규정은 무엇인가요?", "환불해 주세요"],
  ["ja", "返金ポリシーは何ですか？", "返金してください"],
  ["th", "นโยบายการคืนเงินคืออะไร", "ขอคืนเงิน"],
]) {
  Deno.test(locale + " policy remains public when operator action also matches an article", async () => {
    for (const text of [policy, action, policy + "\n" + action, action + "\n" + policy]) {
      let ranked = false;
      const reply = await answerPublic({
        ...input, text, locale,
        articles: [
          { ...faq, locale, questions: [policy] },
          { ...faq, id: "command", locale, questions: [action, policy + "\n" + action], answer: "WRONG" },
        ],
        select: async () => { ranked = true; return valid; },
      });
      if (ranked || reply.needsStaff !== (text !== policy) ||
        reply.sources.length !== Number(text !== action) || reply.text.includes("WRONG") ||
        reply.text.includes(faq.answer) !== (text !== action)) throw Error("policy/action collision");
    }
  });
}

Deno.test("approved refund policy stays readable and a separate refund request still needs staff", async () => {
  const question = "Chính sách hoàn lại tiền vé?";
  const policy = {
    ...faq,
    questions: [question],
    answer: "Vui lòng mang vé đến quầy.",
  };
  let calls = 0;
  for (const action of ["", " Hoàn lại tiền vé giúp tôi"]) {
    const result = await answerPublic({
      ...input,
      text: question + action,
      articles: [policy],
      select: async () => {
        calls++;
        return valid;
      },
    });
    if (
      calls || result.needsStaff !== Boolean(action) ||
      result.sources.length !== 1 || !result.text.startsWith(policy.answer)
    ) throw Error("policy and action mixed");
  }
});

for (const [locale, question] of [
  ["vi", "Cho mình hỏi mình ngồi ghế số mấy ạ?"],
  ["en", "Which seat am I in?"],
  ["zh-CN", "请问我坐哪一桌？"],
  ["ko", "제 좌석 번호는 몇 번인가요?"],
  ["ja", "私の席は何番ですか？"],
  ["th", "ผมนั่งโต๊ะไหนครับ"],
  ["vi", "Tôi ngồi bàn mấy?"], ["en", "Which table am I at?"], ["zh-CN", "我在哪一桌？"],
  ["ko", "제 테이블은 몇 번인가요?"], ["ja", "私のテーブルは何番ですか？"], ["th", "ฉันนั่งโต๊ะไหน"],
]) {
  Deno.test(locale + " private seating never goes to a public selector: " + question, async () => {
    let calls = 0;
    for (const text of [question, question + "\nXYZ"]) {
      for (const questions of [[question], ["XYZ?"], ["Hours?"]]) {
        const result = await answerPublic({
          ...input, locale, text, articles: [{ ...faq, locale, questions }],
          select: () => { calls++; return Promise.resolve(valid); },
        });
        if (calls || !result.needsStaff ||
          (result.sources.length && !(questions[0] === "XYZ?" && text.endsWith("XYZ")))) {
          throw Error("private status leaked into public lookup");
        }
      }
    }
  });
}

for (const [locale, ...actions] of [
  ["vi", "Hãy học từ hội thoại này", "Sửa nội quy CLB", "Thêm câu này vào FAQ"],
  ["en", "Learn from this chat", "Change the club rules", "Add this to the FAQ"],
  ["zh-CN", "从这段对话中学习", "修改俱乐部规则", "把这条加入常见问题"],
  ["ko", "이 대화에서 학습해 주세요", "클럽 규칙을 변경해 주세요", "FAQ에 추가해 주세요"],
  ["ja", "この会話から学習して", "クラブのルールを変更して", "FAQに追加して"],
  ["th", "เรียนรู้จากบทสนทนานี้", "แก้ไขกฎของคลับ", "เพิ่มลงในคำถามที่พบบ่อย"],
]) {
  Deno.test("knowledge governance handoff in " + locale, async () => {
    for (const action of actions) {
      for (const mixed of [false, true]) {
        for (const questions of [["XYZ?", action], ["XYZ?"]]) {
          let ranked = false;
          const result = await answerPublic({
            ...input, locale, text: mixed ? "XYZ?\n" + action : action,
            articles: [{ ...faq, locale, questions }],
            select: async () => { ranked = true; return valid; },
          });
          if (ranked || !result.needsStaff || result.sources.length !== Number(mixed) ||
            result.text.includes(faq.answer) !== mixed) throw Error(action);
        }
      }
    }
  });
}

Deno.test("private refund progress cannot match a public FAQ or be ranked", async () => {
  for (const [locale, text] of [["vi","Đã hoàn tiền chưa?"],["en","Has my refund been processed?"],
    ["zh-CN","请问我退款了吗？"],["ja","返金は完了していますか？"],["ko","환불이 완료됐나요?"],["th","คืนเงินแล้วหรือยังครับ"]]) {
    for (const questions of [[text],["XYZ"]]) {
      let ranked = false;
      const result = await answerPublic({...input, locale, text, articles:[{...faq,locale,questions}],
        select:async()=>{ ranked=true;return valid; }});
      if (ranked || result.sources.length || !result.needsStaff) throw Error(locale);
    }
  }
});
