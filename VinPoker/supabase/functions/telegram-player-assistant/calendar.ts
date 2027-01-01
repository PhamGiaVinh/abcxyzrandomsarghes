import type { Article, Locale } from "./publicKnowledge.ts";
// Only read-only schedule queries. A question about transport, a price or
// a booking must not become a tournament list just because it has a date.
const patterns: Record<Locale, [RegExp, RegExp]> = {
  vi: [
    /^(?:lich (?:giai|thi dau)(?: poker)? (?:hom nay|ngay mai|mai)|(?:hom nay|ngay mai|mai) (?:co (?:nhung )?giai (?:gi|nao)|thi dau gi))$/,
    /(?:ngay mai|mai)/,
  ],
  en: [
    /^(?:(?:today|tomorrow)(?:['’]s)? (?:tournament )?schedule|(?:tournament )?schedule (?:for )?(?:today|tomorrow)|what tournaments (?:are on|are there|start) (?:today|tomorrow))$/,
    /tomorrow/,
  ],
  "zh-CN": [/^(?:今天|明天)(?:有哪些比赛|的赛程|的比赛|有什么比赛)$/, /明天/],
  ko: [/^(?:오늘|내일) (?:대회 일정은|어떤 대회가 있나요|대회 일정)$/, /내일/],
  ja: [
    /^(?:今日|明日)の(?:大会予定は|大会は|試合予定は|大会スケジュール)$/,
    /明日/,
  ],
  th: [/^(?:(?:วันนี้|พรุ่งนี้)มีแข่งอะไรบ้าง|ตารางแข่ง(?:วันนี้|พรุ่งนี้))$/, /พรุ่งนี้/],
};
export function calendarMatches(
  key: string,
  locale: Locale,
  rows: Article[],
  now: number,
) {
  const [matches, tomorrow] = patterns[locale];
  if (!matches.test(key)) return undefined;
  const day = tomorrow.test(key) ? 1 : 0;
  const events = new Map<string, Article>();
  for (const row of rows) {
    const slot = row.schedule;
    if (
      row.topic !== "schedule" || !slot?.calendar || slot.dayOffset !== day ||
      !slot.id || !/(?:Z|[+-]\d\d:\d\d)$/.test(slot.startTime) ||
      !(Date.parse(slot.startTime) > now)
    ) continue;
    if (events.has(slot.id)) return [];
    events.set(slot.id, row);
  }
  return [...events.values()].sort((a, b) =>
    Date.parse(a.schedule!.startTime) - Date.parse(b.schedule!.startTime)
  );
}
