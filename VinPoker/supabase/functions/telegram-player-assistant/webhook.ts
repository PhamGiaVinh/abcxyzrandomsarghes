import { supportChoice } from "./support.ts";
import { type ScheduleReader, verifySchedule } from "./schedule.ts";
import type { Bot } from "grammy";
import {
  answerPublic,
  type Article,
  language,
  type Locale,
  type PendingQuestion,
  type Selector,
} from "./publicKnowledge.ts";

export type ReplyJob = Awaited<ReturnType<typeof answerPublic>> & {
  key: string;
  clubId: string;
  chatId: number;
  createdAt: number;
};

type Config = {
  bot: Bot;
  secret: string;
  clubId: string;
  loadArticles: (clubId: string) => Promise<Article[]>;
  enqueueOnce: (job: ReplyJob) => Promise<void>;
  routeInbound?: (key: string, chat: number, text: string) => Promise<boolean>;
  decideSupport?: (
    choice: {
      key: string;
      chat: number;
      message: number;
      parent: number | null;
      locale: Locale;
      accept: boolean;
    },
  ) => Promise<void>;
  readPending?: (
    chat: number,
    message: number,
    parent: number | null,
  ) => Promise<PendingQuestion | undefined>;
  readContext?: (
    chat: number,
    message: number,
  ) => Promise<Pick<Article, "id" | "version"> | undefined>;
  readSchedule?: ScheduleReader;
  select?: Selector;
  now?: () => number;
};

// Bind one dedicated, initialized bot to one server-selected club. The
// transport may acknowledge a message only after the outbox commit.
export function createCustomerWebhook(config: Config) {
  const { bot, clubId, secret, now = Date.now } = config;
  if (!secret.trim() || !clubId.trim() || !bot.isInited()) {
    throw Error("customer bot not configured");
  }
  bot.on("message:text", async (ctx) => {
    const { chat, from, text } = ctx.message;
    if (
      chat.type !== "private" || !Number.isSafeInteger(chat.id) ||
      chat.id <= 0 ||
      from?.id !== chat.id || from.is_bot !== false ||
      typeof text !== "string" ||
      !text.trim() || text.length > 4096 || ctx.message.forward_origin
    ) return;
    const key = String(ctx.me.id) + ":" + ctx.update.update_id;
    if (await config.routeInbound?.(key, chat.id, text)) return;
    const parent = ctx.message.reply_to_message;
    const locale = language(
      typeof from.language_code === "string" ? from.language_code : "vi",
    );
    const accept = supportChoice(text, locale);
    if (
      config.decideSupport && accept !== undefined &&
      Number.isSafeInteger(ctx.message.message_id) &&
      ctx.message.message_id > 0 &&
      (!parent ||
        (parent.from?.id === ctx.me.id && parent.chat?.id === chat.id &&
          Number.isSafeInteger(parent.message_id) && parent.message_id > 0))
    ) {
      await config.decideSupport({
        key,
        chat: chat.id,
        message: ctx.message.message_id,
        parent: parent?.message_id ?? null,
        locale,
        accept,
      });
      return;
    }
    const articles = await config.loadArticles(clubId);
    const previous =
      parent?.from?.id === ctx.me.id && parent.chat?.id === chat.id &&
        Number.isSafeInteger(parent.message_id) && parent.message_id > 0
        ? await config.readContext?.(chat.id, parent.message_id)
        : undefined;
    const messageId = ctx.message.message_id;
    const pending =
      !previous && Number.isSafeInteger(messageId) && messageId > 0 &&
        (!parent ||
          (parent.from?.id === ctx.me.id && parent.chat?.id === chat.id &&
            Number.isSafeInteger(parent.message_id) && parent.message_id > 0))
        ? await config.readPending?.(
          chat.id,
          messageId,
          parent?.message_id ?? null,
        )
        : undefined;
    const createdAt = now();
    const selected = await answerPublic({
      articles,
      text,
      clubId,
      now: createdAt,
      locale,
      previous,
      pending,
      select: config.select,
    });
    const current = selected.sources.length
      ? await config.loadArticles(clubId)
      : [];
    const answer = await verifySchedule(
      { articles: current, clubId, now: now() },
      selected,
      config.readSchedule,
    );
    if (answer.text.length > 4096) {
      throw Error("public reply exceeds transport limit");
    }
    await config.enqueueOnce({
      ...answer,
      key,
      clubId,
      chatId: chat.id,
      createdAt,
    });
  });

  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    if (req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) {
      return new Response(null, { status: 403 });
    }
    const update = await req.json().catch(() => null);
    if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0) {
      return new Response(null, { status: 400 });
    }
    if (!update.message?.chat || !update.message.from) {
      return new Response(null, { status: 204 });
    }
    try {
      await bot.handleUpdate(update);
      return new Response(null, { status: 204 });
    } catch {
      // Bot errors may contain the original update. Do not log them.
      return new Response(null, { status: 503 });
    }
  };
}
