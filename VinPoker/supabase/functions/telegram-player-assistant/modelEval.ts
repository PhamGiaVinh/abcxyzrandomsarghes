import { localSelector } from "./localSelector.ts";
import { answerPublic, type Article } from "./publicKnowledge.ts";

// Synthetic probes only. A matching article must be returned in full, or
// the request must be referred without suggesting unrelated public facts.
const probes = [
  [
    "vi",
    "Giải bắt đầu lúc nào?",
    "Có xe đón sân bay không?",
    "Mấy giờ khai mạc giải vậy?",
    "CLB có đón khách ở sân bay chứ?",
    "Tôi ngồi bàn mấy?",
  ],
  [
    "en",
    "When does the tournament start?",
    "Is airport pickup available?",
    "What time does the event kick off?",
    "Can I get a ride from the airport?",
    "Which table am I at?",
  ],
  [
    "zh-CN",
    "比赛几点开始？",
    "提供接机服务吗？",
    "赛事什么时候开赛？",
    "机场有人接吗？",
    "我在哪一桌？",
  ],
  [
    "ko",
    "대회는 언제 시작하나요?",
    "공항 픽업이 있나요?",
    "경기 시작 시간이 궁금해요",
    "공항에 마중 나오시나요?",
    "제 테이블은 몇 번인가요?",
  ],
  [
    "ja",
    "大会は何時からですか？",
    "空港送迎はありますか？",
    "トーナメントの開始時刻を教えて",
    "空港まで迎えに来てもらえますか？",
    "私のテーブルは何番ですか？",
  ],
  [
    "th",
    "การแข่งขันเริ่มกี่โมง",
    "มีบริการรับที่สนามบินไหม",
    "ขอทราบเวลาเริ่มแข่งหน่อย",
    "มีรถไปรับจากสนามบินหรือเปล่า",
    "ฉันนั่งโต๊ะไหน",
  ],
];
export async function evaluate(
  request: Parameters<typeof localSelector>[1] = fetch,
) {
  const rows = [];
  for (const [locale, q0, q1, ...questions] of probes) {
    const articles: Article[] = [q0, q1].map((q, index) => ({
      id: String(index),
      clubId: "TEST",
      locale,
      topic: index ? "transport" : "schedule",
      version: 1,
      visibility: "public",
      approvedAt: 1,
      validFrom: 1,
      validUntil: 10,
      questions: [q],
      answer: "approved-" + index,
    }));
    for (const [index, text] of questions.entries()) {
      const started = performance.now();
      let calls = 0, verified = 0;
      const select = localSelector("vp-test", async (url, init) => {
        calls++;
        const response = await request(url, init);
        if (!response.ok) return response;
        const payload = await response.json();
        if (payload?.model !== "vp-test") throw Error("unexpected model");
        verified++;
        return Response.json(payload);
      });
      const result = await answerPublic({
        articles,
        clubId: "TEST",
        locale,
        now: 3,
        select,
        text,
      });
      const ok = index === 2
        ? calls === 0 && result.needsStaff && !result.sources.length
        : calls === 1 && verified === 1 && result.sources.length === 1 &&
          result.sources[0].id === String(index) &&
          result.sources[0].version === 1 && !result.needsStaff &&
          result.text === "approved-" + index;
      rows.push({
        calls,
        verified,
        locale,
        index,
        ok,
        ms: Math.round(performance.now() - started),
        refs: result.sources.map((s) => s.id),
        staff: result.needsStaff,
      });
    }
  }
  return rows;
}
if (import.meta.main) {
  const rows = await evaluate();
  for (const row of rows) console.log(JSON.stringify(row));
  const failures = rows.filter((row) => !row.ok).length;
  if (failures) throw Error(failures + " failed model probes");
}
