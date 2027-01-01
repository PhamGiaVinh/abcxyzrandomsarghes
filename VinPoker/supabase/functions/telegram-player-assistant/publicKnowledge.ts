import { isTicketQuestion } from "./ticket.ts";
import { calendarMatches } from "./calendar.ts";
import { type Clarification, clarificationText } from "./clarification.ts";
const handoff = {
  vi: "Mình cần lễ tân kiểm tra thêm. Bạn muốn gặp lễ tân không?",
  en: "The front desk needs to check this. Would you like to talk to them?",
  "zh-CN": "还需要前台核实。需要联系前台吗？",
  ja: "フロントで確認が必要です。担当者におつなぎしますか？",
  ko: "프런트 확인이 필요합니다. 담당자에게 연결해 드릴까요?",
  th: "ต้องให้เจ้าหน้าที่ตรวจสอบเพิ่มเติม ต้องการติดต่อเจ้าหน้าที่ไหมคะ",
};
export type Locale = keyof typeof handoff;
export type Article = {
  id: string;
  clubId: string;
  version: number;
  locale: string;
  topic: "schedule" | "transport" | "menu" | "policy" | "room";
  visibility: "public" | "staff";
  approvedAt: number | null;
  validFrom: number;
  validUntil: number;
  questions: string[];
  schedule?: {
    id: string;
    startTime: string;
    calendar?: boolean;
    dayOffset?: number;
  };
  answer: string;
};

export type PendingQuestion = {
  clubId: string;
  locale: string;
  options: Array<{ id: string; version: number; name: string }>;
};
export type Selector = (input: {
  text: string;
  locale: Locale;
  choices: Array<Pick<Article, "questions" | "topic">>;
}) => Promise<unknown>;

export function language(code: string): Locale {
  const tag = code.toLowerCase().split("-")[0];
  if (tag === "zh") return "zh-CN";
  return Object.hasOwn(handoff, tag) ? tag as Locale : "vi";
}

// Applied to normalized questions only after the whole alias has been checked.
const conjunction: Record<Locale, RegExp> = {
  vi: / va /u,
  en: / and /u,
  "zh-CN": /还有/u,
  ko: / 그리고 /u,
  ja: /、それと/u,
  th: / และ /u,
};

function normalize(text: string, locale: Locale) {
  let key = text.normalize("NFC").trim().toLowerCase().replace(
    /[?？!！.。]+$/u,
    "",
  ).replace(/\s+/gu, " ");
  if (locale === "vi") {
    key = key.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
  }
  return key;
}

export function eligiblePublicArticles(
  rows: Article[],
  clubId: string,
  locale: Locale,
  now: number,
) {
  const latest = new Map<string, Article>();
  for (const row of rows) {
    if (
      !clubId || row.clubId !== clubId || row.locale !== locale ||
      !row.id || !Number.isSafeInteger(row.version) || row.version < 1 ||
      !Number.isFinite(row.approvedAt) || row.approvedAt === null ||
      row.approvedAt > now || !Number.isFinite(row.validFrom) ||
      row.validFrom > now
    ) continue;
    const previous = latest.get(row.id);
    if (previous?.version === row.version) return [];
    if (!previous || previous.version < row.version) latest.set(row.id, row);
  }
  return [...latest.values()].filter((row) =>
    row.visibility === "public" && Number.isFinite(row.validUntil) &&
    row.validUntil > now &&
    typeof row.answer === "string" && row.answer.trim() &&
    Array.isArray(row.questions) && row.questions.length > 0 &&
    row.questions.every((q) =>
      typeof q === "string" && normalize(q, locale).length > 0
    )
  );
}

// Public article ranking cannot resolve privileged operations.
// Knowledge edits must go to staff even if an article repeats the command.
// Authorization and approvals remain enforced separately by each server RPC.
function requestsKnowledgeChange(text: string) {
  const clean = text.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase();
  const key = normalize(clean, "vi").replace(/[\p{P}\s]+/gu, " ");
  const compact = clean.replace(/[\p{P}\s]+/gu, "");
  return /\b(?:hoc tu (?:cuoc )?(?:hoi thoai|tro chuyen|doan chat)|(?:sua|thay doi|cap nhat) (?:noi quy|chinh sach)|them .{0,60}vao (?:faq|kho tri thuc))\b/u.test(key) ||
    /\b(?:learn from (?:this|our|the) (?:chat|conversation)|(?:change|edit|update) (?:the )?(?:club rules|policy|faq)|add .{0,60}to (?:the )?(?:faq|knowledge base))\b/u.test(key) ||
    /从(?:这段)?(?:对话|聊天)中?学习|修改(?:俱乐部)?规则|加入(?:常见问题|faq)/u.test(compact) ||
    /대화에서학습|규칙을변경|faq에추가/u.test(compact) ||
    /会話から学習|ルールを変更|faqに追加/u.test(compact) ||
    /เรียนรู้จากบทสนทนา|แก้ไขกฎ|เพิ่มลงในคําถามที่พบบ่อย/u.test(compact);
}

function requiresOperator(text: string) {
  const clean = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  const key = normalize(clean, "vi").replace(/[\p{P}\s]+/gu, " ");
  const compact = clean.replace(/[\p{P}\s]+/gu, "");
  return /\b(?:hoan tien|chot luong|tra luong|(?:cong|tru|cap|doi) chip|cong bo|duyet chien dich|kho tri thuc|payout|refund|payroll|publish|approve|(?:add|remove|issue) chips|update (?:the )?policy)\b/u
    .test(key) ||
    /\b(?:hoan lai tien|tra thuong|chuyen khoan|duyet giup chien dich|(?:cong|tru|cap|doi)(?: them)?(?: [0-9 ]+)? chips?)\b/u
      .test(key) ||
    /\b(?:pay out|reverse (?:my |the )?payment|send (?:the |this )?campaign|(?:give me|add|remove|issue)(?: [0-9 ]+)? chips?)\b/u
      .test(key) ||
    /退款|退钱|审批|发布|(?:发放|加|增加)筹码|发放奖金|支付工资/u.test(
      compact,
    ) ||
    /返金|払い戻|承認|公開|チップを追加|(?:賞金|給与)を支払/u.test(compact) ||
    /환불|환급|승인|게시|칩을추가|(?:상금|급여)을지급|급여를지급/u.test(
      compact,
    ) ||
    /คืนเงิน|เงินคืน|เพิ่มชิป|จ่ายรางวัล|จ่ายเงินเดือน|อนุมัติ|เผยแพร่/u
      .test(compact);
}

// A public policy question may contain the same words as an instruction.
// Keep these read-only forms eligible for exact lookup only. Check the
// entire segment so a policy prefix cannot hide an action in the same turn.
function operatorAction(text: string) {
  if (!requiresOperator(text)) return false;
  const key = normalize(text.normalize("NFKC").replace(/\p{Cf}/gu, ""), "vi");
  if (/^(?:cho (?:toi|minh) hoi )?(?:chinh sach|quy dinh|dieu kien|thu tuc|quy trinh) (?:hoan (?:lai )?tien(?: ve)?|tra thuong|chuyen khoan|doi chip)(?: la gi| nhu the nao)?$/u.test(key) ||
    /^(?:(?:what is|what's) (?:the |your )?)?(?:ticket refund|refund|payout|chip exchange) (?:policy|rules|procedure|structure)$/u.test(key)) return false;
  const compact = normalize(text, "en").replace(/\s+/gu, "");
  return !/^(?:(?:退款|退钱)(?:政策|规则|流程)(?:是什么)?|(?:返金|払い戻し)(?:ポリシー|規定|手続き)(?:は何ですか|は)?|(?:환불|환급)(?:규정|정책|절차)(?:은무엇인가요|은|이뭔가요)?|(?:นโยบาย|เงื่อนไข|ขั้นตอน)(?:การ)?คืนเงิน(?:คืออะไร)?)$/u.test(compact);
}

// Server-supplied articles only. A selector may rank approved questions but
// cannot supply answer text, amounts, dates, executable commands or identifiers.
// Also used when an independent service disappears during the second read.
export function renderPublic(locale: Locale, rows: Article[], needsStaff: boolean) {
  const included = rows.slice();
  const render = () => [
    ...included.map(row => row.answer),
    ...(needsStaff ? [handoff[locale]] : []),
  ].join("\n\n");
  while (included.length && render().length > 4096) {
    included.pop();
    needsStaff = true;
  }
  return {
    locale, needsStaff, text: render(),
    sources: included.map(({ id, version, schedule, topic }) => ({
      id,
      version,
      ...(topic === "schedule" && schedule?.calendar
        ? { dayOffset: schedule.dayOffset }
        : {}),
    })),
  };
}

export async function answerPublic(input: {
  text: string;
  articles: Article[];
  clubId: string;
  locale: string;
  now: number;
  pending?: PendingQuestion;
  previous?: Pick<Article, "id" | "version">;
  select?: Selector;
}) {
  const locale = language(input.locale);
  const reply = (
    rows: Article[],
    needsStaff: boolean,
    clarification?: Clarification,
    candidates: Article[] = [],
  ) => {
    return {
      ...renderPublic(locale, rows, needsStaff),
      ...(candidates.length >= 2 && candidates.length <= 20
        ? { options: candidates.map(({ id, version }) => ({ id, version })) }
        : {}),
      ...(clarification ? { clarification, text: clarificationText(clarification, locale) } : {}),
    };
  };
  const key = normalize(input.text, locale);
  if (!key || !Number.isFinite(input.now) || input.text.length > 4096) {
    return reply([], true);
  }
  // Only the public parts may match approved articles. Never rank a mixed
  // request with the model, even when none of its public questions match.
  // Keep decimals and dotted names intact. A CJK full stop needs no space.
  const segments = input.text.split(/[?？!！。;；\r\n]+|\.(?=\s)/u)
    .filter(part => part.trim());
  const publicParts = segments.filter((part) =>
    !isTicketQuestion(part) && !requestsKnowledgeChange(part) && !operatorAction(part)
  );
  const excludedPart = publicParts.length !== segments.length;
  if (excludedPart && !publicParts.length) return reply([], true);
  const rows = eligiblePublicArticles(input.articles, input.clubId, locale, input.now);
  const calendar = excludedPart ? undefined : calendarMatches(key, locale, rows, input.now);
  const exact = (question: string) => rows.filter((row) =>
    row.questions.some((q) => normalize(q, locale) === question)
  );
  // Normalization joins line breaks. Never let a multi-line instruction
  // become an exact FAQ alias or a pending tournament choice that way.
  const joinedAction = segments.length > 1 &&
    (operatorAction(input.text) || requestsKnowledgeChange(input.text) || isTicketQuestion(input.text));
  const matches = excludedPart || joinedAction ? [] : exact(key);
  const pending = input.pending;
  const sameContext = pending?.clubId === input.clubId && pending.locale === locale;
  const choicesFor = (question: string) => sameContext && !excludedPart && !joinedAction
    ? pending.options.filter(option => normalize(option.name, locale) === question)
    : [];
  // A tournament name may itself be an approved question. Never let the
  // alias silently override a different choice, stale revision or duplicate.
  const resolveChoice = (choices: PendingQuestion["options"], aliases: Article[]) => {
    if (choices.length !== 1) return [];
    const choice = choices[0];
    const selected = rows.find(row =>
      row.topic === "schedule" && row.schedule?.id && row.id === choice.id &&
      row.version === choice.version
    );
    return selected && aliases.every(row => row === selected) ? [selected] : [];
  };
  const choices = choicesFor(key);
  if (calendar !== undefined) {
    if (choices.length) return reply([], true);
    return reply(calendar.slice(0, 5), !calendar.length || calendar.length > 5);
  }
  if (choices.length) {
    const selected = resolveChoice(choices, matches);
    return reply(selected, !selected.length);
  }
  // Only a fully answered, unrelated public question can start a new
  // intake while a tournament choice is pending. Never infer it from ranking.
  const direct = (hits: Article[], missing: boolean) => {
    const answer = reply(hits, missing);
    if (sameContext && !answer.needsStaff && hits.length &&
      hits.every(row => row.topic !== "schedule" && !pending.options.some(option => option.id === row.id))) {
      return { ...answer, newTopic: true as const };
    }
    return answer;
  };
  if (matches.length === 1) return direct(matches, false);
  const parent = input.previous && rows.find((row) =>
    row.id === input.previous?.id && row.version === input.previous.version
  );
  const eventId = parent?.topic === "schedule" ? parent.schedule?.id : undefined;
  const scoped = (hits: Article[]) =>
    eventId && hits.every(row => row.topic === "schedule")
      ? hits.filter(row => row.schedule?.id === eventId)
      : [];
  if (matches.length > 1) {
    const related = scoped(matches);
    if (related.length === 1) return reply(related, false);
  }
  if (matches.length > 1 && matches.some((row) => row.topic === "schedule")) {
    if (matches.every((row) => row.topic === "schedule")) {
      return reply([], false, "event", matches);
    }
    if (
      matches.every((row) =>
        row.topic === "schedule" || row.topic === "transport"
      )
    ) return reply([], false, "flight");
  }
  if (matches.length || !rows.length) return reply([], true);
  const splitLists = !excludedPart && !joinedAction && !requiresOperator(input.text);
  const parts = publicParts.map(part => normalize(part, locale)).filter(Boolean).flatMap(question => {
    // Prefer a complete approved alias. Commas in amounts, names and pending
    // choices are not a reason to infer extra requests.
    if (!splitLists || exact(question).length || choicesFor(question).length) return [question];
    const clauses = question.split(conjunction[locale]);
    if (clauses.length > 5) return [question];
    const list = clauses.flatMap(clause => {
      const text = clause.trim();
      if (clauses.length > 1 && (exact(text).length || choicesFor(text).length)) return [text];
      return text.split(/(?<!\d)[,，]|[,，](?!\d)|、/u).map(item => item.trim());
    });
    return list.length >= 2 && list.length <= 5 && list.every(item =>
      item && !choicesFor(item).length && !isTicketQuestion(item) &&
      !requestsKnowledgeChange(item) && !operatorAction(item) && exact(item).length > 0
    ) ? list : [question];
  });
  if (parts.length > 1 || excludedPart) {
    const picked = new Set<Article>();
    let missing = excludedPart;
    let dated = false;
    const options = parts.map(choicesFor);
    const optionCount = options.filter(group => group.length).length;
    const questions = parts.map((part, index) => {
      const events = calendarMatches(part, locale, rows, input.now);
      const hits = exact(part);
      if (!options[index].length) return { events, hits };
      // Answer independent parts even when the chosen tournament is ambiguous.
      return { events: undefined, hits: optionCount === 1 && events === undefined
        ? resolveChoice(options[index], hits) : [] };
    });
    // Inspect the entire turn first. A later event switch also invalidates an
    // earlier ambiguous price. Never infer the event for a calendar request.
    const keepContext = eventId && questions.every(({ events, hits }) =>
      events === undefined && (hits.length === 1
        ? hits[0].topic !== "schedule" || hits[0].schedule?.id === eventId
        : scoped(hits).length === 1)
    );
    for (const { events, hits: candidates } of questions) {
      if (events !== undefined) {
        dated = true;
        if (!events.length) missing = true;
        for (const event of events) {
          if (picked.size < 5 || picked.has(event)) picked.add(event);
          else missing = true;
        }
        continue;
      }
      const hits = keepContext && candidates.length > 1 ? scoped(candidates) : candidates;
      if (hits.length !== 1) missing = true;
      else if (picked.size < 5 || picked.has(hits[0])) picked.add(hits[0]);
      else missing = true;
    }
    if (optionCount) return reply([...picked], missing);
    // Only exact, independent, non-tournament answers may survive a partial recheck.
    if (!missing && picked.size > 1 && !sameContext && !dated &&
      questions.every(({ hits }) => hits.length === 1 && hits[0].topic !== "schedule")) {
      return { ...direct([...picked], false), independent: true as const };
    }
    if (picked.size || dated || excludedPart || segments.length === 1) return direct([...picked], missing);
  }
  if (joinedAction || !input.select || requiresOperator(input.text)) return reply([], true);
  try {
    const result = await input.select({
      text: input.text,
      locale,
      choices: rows.map(({ questions, topic }) => ({
        questions: [...questions],
        topic,
      })),
    });
    if (
      !result || typeof result !== "object" ||
      Object.keys(result).length !== 2 ||
      !("indexes" in result) || !Array.isArray(result.indexes) ||
      !("needsStaff" in result) || typeof result.needsStaff !== "boolean"
    ) return reply([], true);
    const indexes = result.indexes;
    if (
      !indexes.length || indexes.length > 5 ||
      new Set(indexes).size !== indexes.length ||
      !indexes.every((i) =>
        Number.isSafeInteger(i) && i >= 0 && i < rows.length
      )
    ) return reply([], true);
    return reply(indexes.map((i) => rows[i]), result.needsStaff);
  } catch {
    return reply([], true);
  }
}
