import { answerPublic, type Article, eligiblePublicArticles, renderPublic } from "./publicKnowledge.ts";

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
  if (!answer.sources.length) return answer;
  if (!Number.isFinite(input.now)) return fallback();
  const currentArticles = eligiblePublicArticles(input.articles, input.clubId, answer.locale, input.now);
  if ("independent" in answer && answer.independent) {
    const remaining = answer.sources.flatMap(source => currentArticles.filter(article =>
      article.id === source.id && article.version === source.version && article.topic !== "schedule"
    ));
    if (remaining.length !== answer.sources.length) {
      return { ...answer, ...renderPublic(answer.locale, remaining, true) };
    }
  }
  for (const source of answer.sources) {
    const article = currentArticles.find((a) => a.id === source.id && a.version === source.version);
    if (!article) return fallback();
    if (article.topic !== "schedule") continue;
    const binding = article.schedule;
    if (!read || !binding?.id) return fallback();
    // The club day can roll over between selection and enqueue while the
    // tournament, start time and approved revision all stay unchanged.
    if (binding.calendar
      ? !Number.isSafeInteger(binding.dayOffset) || binding.dayOffset !== source.dayOffset
      : source.dayOffset !== undefined) return fallback();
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
