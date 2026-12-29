import { verifySchedule } from "./schedule.ts";
import { answerPublic, type Article } from "./publicKnowledge.ts";
const phrases = [
  ["vi", "Hôm nay có giải nào?", "Lịch giải ngày mai?"],
  ["en", "Today's tournament schedule?", "What tournaments are on tomorrow?"],
  ["zh-CN", "今天有哪些比赛？", "明天的赛程？"],
  ["ko", "오늘 대회 일정은?", "내일 어떤 대회가 있나요?"],
  ["ja", "今日の大会予定は？", "明日の大会は？"],
  ["th", "วันนี้มีแข่งอะไรบ้าง", "ตารางแข่งพรุ่งนี้"],
];
const now = Date.parse("2026-12-31T16:40:00Z");
for (const [group, [locale, today, tomorrow]] of phrases.entries()) {
  const article = (id: string, hour: string, offset?: number): Article => ({
    id,
    locale,
    clubId: "TEST",
    version: 1,
    approvedAt: 1,
    validFrom: 1,
    validUntil: now + 86400000,
    topic: "schedule",
    visibility: "public",
    questions: ["Start " + id],
    schedule: { id, startTime: hour, calendar: true, dayOffset: offset },
    answer: "Flight " + id,
  });
  const a = article("A", "2026-12-31T16:59:00Z", 0);
  const b = article("B", "2026-12-31T17:00:00Z", 1);
  const c = article("C", "2026-12-31T16:50:00Z", 0);
  const fee = {
    ...a,
    id: "fee",
    schedule: { ...a.schedule!, calendar: false },
    answer: "PRICE",
  };
  const cases: [string, Article[], string][] = [
    [today, [b, a], "Flight A"],
    [tomorrow, [a, b], "Flight B"],
    [today, [a, b, c, fee], "Flight C\n\nFlight A"],
    [today, [article("D", "2026-12-31T16:39:00Z", 0), b], ""],
    [tomorrow, [article("E", "2026-12-31T18:00:00Z")], ""],
    [today, [{ ...a, clubId: "other" }, { ...c, visibility: "staff" }, b], ""],
  ];
  for (const [n, [text, articles, expected]] of cases.entries()) {
    const ticket = "T" + String(group * 30 + n + 13).padStart(3, "0");
    Deno.test(ticket + " " + locale + " calendar " + n, async () => {
      const result = await answerPublic({
        text,
        articles,
        clubId: "TEST",
        locale,
        now,
        select: () => Promise.resolve({ indexes: [0], needsStaff: false }),
      });
      if (
        expected
          ? result.text !== expected || result.needsStaff
          : !result.needsStaff || result.sources.length
      ) throw Error("wrong calendar selection");
    });
  }

  Deno.test(locale + " rechecks the club day before queueing tomorrow's schedule", async () => {
    const next = article("Late", "2026-12-31T18:00:00Z", 1);
    const input = { text: tomorrow, articles: [next], clubId: "TEST", locale, now };
    const selected = await answerPublic(input);
    if (selected.sources[0]?.dayOffset !== 1) throw Error("missing day reference");
    const read = () => Promise.resolve({
      id: "Late", club_id: "TEST", start_time: next.schedule!.startTime,
      status: "scheduled", deleted_at: null,
    });
    const stable = await verifySchedule(input, selected, read);
    if (stable.needsStaff || stable.text !== next.answer) throw Error("valid schedule lost");
    for (const schedule of [
      { ...next.schedule!, dayOffset: 0 },
      { ...next.schedule!, dayOffset: undefined },
      { ...next.schedule!, calendar: false },
    ]) {
      const checked = await verifySchedule({
        ...input, articles: [{ ...next, schedule }], now: Date.parse("2026-12-31T17:01:00Z"),
      }, selected, read);
      if (!checked.needsStaff || checked.sources.length || checked.text.includes(next.answer) ||
        checked.locale !== locale) throw Error("stale tomorrow reply");
    }
  });
}
