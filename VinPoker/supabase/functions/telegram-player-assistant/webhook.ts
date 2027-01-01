import { mealButton, ticketButtons, ticketRefresh, expiredTicketButton, ticketPayment, paymentButtons, paymentChoice, ambiguousPayment, paymentScope, protectedReceipt, containsTicketMaterial, isPaymentQuestion, isRefundQuestion, isTicketQuestion, receiptReference, ticketReference, ticketText, ticketUnavailable } from "./ticket.ts";
import { feedbackAck } from "./feedback.ts";
import { supportChoice } from "./support.ts";
import { type ScheduleReader, verifySchedule } from "./schedule.ts";
import type { Bot, Context } from "grammy";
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
  standalone?: true;
  thread?: { parent: number; message: number };
  createdAt: number;
};

export type LookupRecorder = (ctx: Context, kind: "ticket" | "food" | "journey",
  response: { message_id: number; chat: { id: number; type: string } }, callbackStartedAt?: number) => Promise<void>;

type Config = {
  recordLookup?: LookupRecorder;
  bot: Bot;
  secret: string;
  clubId: string;
  loadArticles: (clubId: string) => Promise<Article[]>;
  enqueueOnce: (job: ReplyJob) => Promise<void>;
  campaignTrackingEnabled?: () => boolean;
  campaignReaction?: (chat: number, parent: number, attempt: string, update: number) => Promise<boolean>;
  campaignResponse?: (
    chat: number,
    parent: number,
    reply: number,
  ) => Promise<void>;
  feedbackEnabled?: () => boolean;
  feedback?: (chat: number, message: number, vote: string) => Promise<boolean>;
  menuEnabled?: () => boolean;
  mealReceipt?: (chat: number, quote: string, locale: Locale) => Promise<{ text: string; recorded: boolean; retry?: boolean }>;
  ticketEnabled?: () => boolean;
  pairEnabled?: () => boolean;
  ticket?: (chat: number, reference: string, sent: number) => Promise<unknown>;
  pair?: (chat: number, token: string) => Promise<unknown>;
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
  selectForEvent?: (key: string) => Selector;
  now?: () => number;
};

// Bind one dedicated, initialized bot to one server-selected club. The
// transport may acknowledge a message only after the outbox commit.
export function createCustomerWebhook(config: Config) {
  const { bot, clubId, secret, now = Date.now } = config;
  if (!secret.trim() || !clubId.trim() || !bot.isInited()) {
    throw Error("customer bot not configured");
  }
  function hasRegistration(value: unknown) {
    return !!value && typeof value === "object" && "registration" in value &&
      (value.registration === "confirmed" || value.registration === "pending" || value.registration === "cancelled");
  }
  async function answerReceiptChoice(ctx: Context) {
    const tap = ctx.callbackQuery?.data?.startsWith("vp_ticket:") ? ticketRefresh(ctx) : undefined;
    const choice = tap ? { ...tap, kind: "ticket" } : paymentChoice(ctx);
    if (!choice) return false;
    const { chat, kind, id, sent } = choice;
    const enabled = kind === "ticket" ? config.ticketEnabled : config.menuEnabled;
    if (enabled?.() !== true || typeof sent !== "number" || !Number.isSafeInteger(sent)) return true;
    const locale = language(ctx.from?.language_code || "vi");
    const mealTap = kind === "food" && ctx.callbackQuery ? Math.floor(now() / 1000) : undefined;
    let answer: string, found = false, retryMeal = false;
    if (kind === "ticket" && config.ticket) {
      // The ticket RPC checks the original Telegram timestamp. Never refresh it on a tap.
      if (ctx.callbackQuery && Math.floor(now() / 1000) - sent >= 120) {
        const hint = expiredTicketButton(locale, "label" in choice ? choice.label : undefined);
        await ctx.reply(hint, { protect_content: true, disable_notification: true });
        return true;
      }
      try {
        const value = await config.ticket(chat, id, sent);
        found = hasRegistration(value);
        answer = tap && !tap.payment ? ticketText(locale, value) : ticketPayment(locale, value);
      } catch {
        answer = ticketUnavailable[locale];
      }
    } else if (kind === "food" && config.mealReceipt) {
      const meal = await config.mealReceipt(chat, id, locale);
      answer = meal.text;
      retryMeal = meal.retry === true;
      found = meal.recorded && !retryMeal;
    } else return true;
    if (enabled()) {
      const response = await ctx.reply(answer, { protect_content: true, disable_notification: true,
        reply_markup: !found && !retryMeal ? undefined : kind === "ticket" ? ticketButtons(locale, id) : mealButton(locale, id) });
      if (found) await config.recordLookup?.(ctx, kind === "ticket" ? "ticket" : "food", response, mealTap);
    }
    return true;
  }
  bot.on("callback_query:data", async (ctx) => {
    const q = ctx.callbackQuery, m = q.message;
    if (q.data.startsWith("vp_meal:") || q.data.startsWith("vp_bill:") || q.data.startsWith("vp_ticket:")) {
      try { await ctx.answerCallbackQuery(); } catch { /* Acknowledgement may expire. */ }
      await answerReceiptChoice(ctx);
      return;
    }
    if (q.data.startsWith("vp_like:")) {
      if (
        config.campaignTrackingEnabled?.() !== true || !config.campaignReaction ||
        !m || m.chat.type !== "private" || m.from?.id !== ctx.me.id || !m.from.is_bot ||
        q.from.is_bot !== false || q.from.id !== m.chat.id || m.forward_origin ||
        m.has_protected_content !== true || !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0 ||
        !Number.isSafeInteger(m.message_id) || m.message_id <= 0 ||
        !/^vp_like:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(q.data)
      ) return;
      const saved = await config.campaignReaction(
        m.chat.id, m.message_id, q.data.slice(8), ctx.update.update_id,
      );
      if (config.campaignTrackingEnabled() !== true) return;
      try {
        await ctx.answerCallbackQuery({
          text: feedbackAck(language(q.from.language_code || "vi"), saved),
        });
      } catch { /* The first interaction is already durable. */ }
      return;
    }
    if (
      config.feedbackEnabled?.() === false ||
      !config.feedback || !m || m.chat.type !== "private" ||
      m.from?.id !== ctx.me.id || q.from.is_bot !== false ||
      q.from.id !== m.chat.id || !Number.isSafeInteger(m.chat.id) ||
      m.chat.id <= 0 || !Number.isSafeInteger(m.message_id) ||
      m.message_id <= 0 || !/^vp_feedback:(yes|no|[1-5])$/.test(q.data)
    ) return;
    const saved = await config.feedback(
      m.chat.id,
      m.message_id,
      q.data.slice(12),
    );
    try {
      if (config.feedbackEnabled?.() === false) return;
      await ctx.answerCallbackQuery({
        text: feedbackAck(language(q.from.language_code || "vi"), saved),
      });
    } catch {
      /* Acknowledgement expiry cannot invalidate the recorded vote. */
    }
  });
  bot.on("message:text", async (ctx) => {
    const { chat, from } = ctx.message;
    let text = ctx.message.text;
    if (
      chat.type !== "private" || !Number.isSafeInteger(chat.id) ||
      chat.id <= 0 ||
      from?.id !== chat.id || from.is_bot !== false ||
      typeof text !== "string" ||
      !text.trim() || text.length > 4096 || ctx.message.forward_origin
    ) return;
    // Never send link material through staff routing, model selection or the FAQ outbox.
    const uuid =
      /[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/i;
    const command = text.trim();
    if (/^\/start\s+vp_/i.test(command)) {
      const token = command.slice(10);
      if (
        config.pairEnabled?.() !== true || !config.pair ||
        !command.startsWith("/start vp_") ||
        token.length !== 36 || !uuid.test(token)
      ) return;
      const code = await config.pair(chat.id, token);
      if (code === null || config.pairEnabled?.() !== true) return;
      if (typeof code !== "string" || code.length !== 36 || !uuid.test(code)) {
        throw Error("invalid proof");
      }
      const prompt = {
        vi:
          "Chỉ nhập mã trên trang VinPoker nơi bạn vừa yêu cầu liên kết. Không chia sẻ mã.",
        en:
          "Enter only on the VinPoker page where you requested linking. Never share this code.",
        ja:
          "連携を開始したVinPoker画面にのみ入力してください。共有しないでください。",
        ko:
          "연결을 요청한 VinPoker 화면에만 입력하세요. 코드를 공유하지 마세요.",
        th: "ป้อนรหัสเฉพาะหน้า VinPoker ที่คุณขอเชื่อมบัญชี ห้ามแชร์รหัส",
        "zh-CN": "仅在您发起绑定的 VinPoker 页面输入，请勿分享验证码。",
      }[
        language(
          typeof from.language_code === "string" ? from.language_code : "vi",
        )
      ];
      await ctx.reply(prompt + "\n" + code, {
        protect_content: true,
        disable_notification: true,
      });
      return;
    }
    if (await answerReceiptChoice(ctx)) return;
    const parent = ctx.message.reply_to_message;
    const statusQuestion = isTicketQuestion(command);
    const followUp = statusQuestion && config.ticketEnabled?.() === true;
    const source = followUp || (statusQuestion && config.menuEnabled?.())
      ? protectedReceipt(ctx) : undefined;
    if (source && ambiguousPayment(source, command)) {
      const locale = language(from.language_code || "vi");
      await ctx.reply(paymentScope[locale], {
        reply_markup: isRefundQuestion(command) ? undefined : paymentButtons(source, locale,
          config.ticketEnabled?.() === true, config.menuEnabled?.() === true),
        protect_content: true, disable_notification: true,
      });
      return;
    }
    const receipt = source ? receiptReference(source) ?? ticketRefresh(ctx)?.id : undefined;
    if (
      receipt || /^\/ticket\b/i.test(command) ||
      containsTicketMaterial(command)
    ) {
      if (config.ticketEnabled?.() !== true) return;
      const ref = receipt ?? ticketReference(command);
      const locale = language(
        typeof from.language_code === "string" ? from.language_code : "vi",
      );
      let answer = ticketText(locale, undefined), found = false;
      if (ref && config.ticket && Number.isSafeInteger(ctx.message.date)) {
        try {
          const status = await config.ticket(chat.id, ref, ctx.message.date);
          found = hasRegistration(status);
          const question = receipt ? command : command.replace(new RegExp(ref, "i"), " ");
          answer = isPaymentQuestion(question)
            ? ticketPayment(locale, status)
            : ticketText(locale, status, isRefundQuestion(question));
        } catch {
          answer = ticketUnavailable[locale];
        }
      }
      if (config.ticketEnabled?.() !== true) return;
      const response = await ctx.reply(answer, {
        reply_markup: found && ref ? ticketButtons(locale, ref) : undefined,
        protect_content: true,
        disable_notification: true,
      });
      if (found) await config.recordLookup?.(ctx, "ticket", response);
      return;
    }
    if (uuid.test(command) && command.length === 36) return;
    text = text.replace(new RegExp(uuid.source, "gi"), "[***]");
    const key = String(ctx.me.id) + ":" + ctx.update.update_id;
    if (
      config.campaignTrackingEnabled?.() === true && config.campaignResponse &&
      parent?.from?.id === ctx.me.id && parent.from.is_bot === true &&
      parent.has_protected_content === true && !parent.forward_origin &&
      parent.chat?.id === chat.id && parent.chat.type === "private" &&
      Number.isSafeInteger(parent.message_id) && parent.message_id > 0 &&
      Number.isSafeInteger(ctx.message.message_id) &&
      ctx.message.message_id > parent.message_id
    ) {
      // Analytics failure must not interrupt support routing.
      try {
        await config.campaignResponse(
          chat.id,
          parent.message_id,
          ctx.message.message_id,
        );
      } catch { /* No message content in analytics logs. */ }
    }
    if (await config.routeInbound?.(key, chat.id, text)) return;

    const locale = language(
      typeof from.language_code === "string" ? from.language_code : "vi",
    );
    // Let the assigned agent answer unscoped questions. Never pass receipt text to the inbox.
    if (followUp) {
      if (config.ticketEnabled?.() === true) {
        await ctx.reply(ticketText(locale, undefined), {
          protect_content: true,
          disable_notification: true,
        });
      }
      return;
    }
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
      select: config.selectForEvent?.(key) ?? config.select,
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
      ...(previous && parent?.from?.is_bot === true && !parent.forward_origin &&
          parent.has_protected_content === true && parent.chat.type === "private" &&
          Number.isSafeInteger(messageId) && messageId > parent.message_id &&
          !answer.needsStaff && answer.sources.length === 1 &&
          answer.sources[0].id === previous.id && answer.sources[0].version === previous.version
        ? { thread: { parent: parent.message_id, message: messageId } }
        : {}),
      ...(!parent && (!pending || ("newTopic" in answer && answer.newTopic === true)) && !answer.clarification &&
          Number.isSafeInteger(messageId) && messageId > 0
        ? { standalone: true as const }
        : {}),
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
    if (
      !update.callback_query?.from &&
      (!update.message?.chat || !update.message.from)
    ) {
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
