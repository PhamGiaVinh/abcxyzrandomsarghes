import { answerPublic, type Article } from "./publicKnowledge.ts";

export const calendarStatuses = ["scheduled", "upcoming", "registering"] as const;

export type ScheduleReader = (clubId: string, id: string) => Promise<
  {
    id: string;
    club_id: string;
    start_time: string | null;
    status: string;
    deleted_at: string | null;
  } | null
>;

function instant(value: string | null) {
  return value && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
}

export async function verifySchedule(
  input: { articles: Article[]; clubId: string; now: number },
  answer: Awaited<ReturnType<typeof answerPublic>>,
  read?: ScheduleReader,
) {
  const fallback = () =>
    answerPublic({ ...input, articles: [], locale: answer.locale, text: "" });
  for (const source of answer.sources) {
    const matches = input.articles.filter((a) =>
      a.clubId === input.clubId && a.locale === answer.locale &&
      a.id === source.id && a.version === source.version
    );
    const article = matches[0];
    if (
      matches.length !== 1 || !Number.isFinite(input.now) ||
      article.validUntil <= input.now
    ) return fallback();
    if (article.topic !== "schedule") continue;
    const binding = article.schedule;
    if (!read || !binding?.id) return fallback();
    const start = instant(binding.startTime);
    if (!(start > input.now)) return fallback();
    try {
      const current = await read(input.clubId, binding.id);
      if (
        !current || current.club_id !== input.clubId ||
        current.id !== binding.id || current.deleted_at !== null ||
        !calendarStatuses.some((status) => status === current.status) ||
        instant(current.start_time) !== start
      ) return fallback();
    } catch {
      return fallback();
    }
  }
  return answer;
}
