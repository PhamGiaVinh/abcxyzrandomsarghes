import { localSelector } from "./localSelector.ts";
import { answerPublic, type Article } from "./publicKnowledge.ts";

const article: Article = {
  id: "test",
  clubId: "alpha",
  locale: "vi",
  topic: "schedule",
  version: 1,
  visibility: "public",
  approvedAt: 1,
  validFrom: 1,
  validUntil: 4,
  questions: ["Lịch giải hôm nay?"],
  answer: "TEST 19:00",
};

Deno.test("local model can select public facts but never receives answer, identity or unrelated private text", async () => {
  const requests: string[] = [];
  const select = localSelector("fixture-model", (url, init) => {
    if (
      url !== "http://127.0.0.1:8000/v1/chat/completions" ||
      init?.redirect !== "error"
    ) throw Error("wrong destination");
    requests.push(String(init.body));
    return Promise.resolve(
      Response.json({
        choices: [{
          finish_reason: "stop",
          message: {
            content: JSON.stringify({ indexes: [0], needsStaff: false }),
          },
        }],
      }),
    );
  });
  const ask = (text: string) =>
    answerPublic({
      articles: [article],
      now: 2,
      locale: "vi",
      clubId: "alpha",
      text,
      select,
    });
  const answer = await ask("Tối nay có giải nào?");
  if (
    answer.text !== article.answer || requests.length !== 1 ||
    requests[0].includes("alpha") || requests[0].includes("TEST 19:00")
  ) throw Error("bad model context");
  for (
    const text of [
      "Lịch giải hôm nay?",
      "my address is test@example.invalid",
      "123456789012",
      "090 123 4567",
    ]
  ) await ask(text);
  if (requests.length !== 1) throw Error("private or exact query sent");
});

Deno.test("incomplete local inference is never treated as a valid choice", async () => {
  const select = localSelector(
    "fixture-model",
    () =>
      Promise.resolve(Response.json({
        choices: [{
          finish_reason: "length",
          message: { content: '{"indexes":[0],"needsStaff":false}' },
        }],
      })),
  );
  const answer = await answerPublic({
    articles: [article],
    now: 2,
    locale: "vi",
    clubId: "alpha",
    text: "Tối nay?",
    select,
  });
  if (!answer.needsStaff || answer.sources.length) {
    throw Error("truncated inference trusted");
  }
});
