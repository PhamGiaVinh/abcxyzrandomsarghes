import { budgetSelector, type LocalTariff } from "./budgetSelector.ts";
import { bindServiceCancellation } from "./serviceCancellation.ts";
import { bindArrival } from "./arrival.ts";
import { bindJourneyHelp } from "./journeyHelp.ts";
import { bindBundle } from "./bundle.ts";
import { bindMenu, readFoodStatus } from "./menu.ts";
import { bindBooking } from "./booking.ts";
import { bindRegistration } from "./registration.ts";
import { bindReminders } from "./reminder.ts";
import { createReplyWorker } from "./replyWorker.ts";
import { createCustomerWebhook, type LookupRecorder } from "./webhook.ts";
import { tournamentReader } from "./tournamentReader.ts";

// Only bind to an authenticated, fixed-origin server transport.
export function createServerWebhook(
  config:
    & Omit<
      Parameters<typeof createCustomerWebhook>[0],
      | "select"
      | "selectForEvent"
      | "loadArticles"
      | "readSchedule"
      | "enqueueOnce"
      | "readContext"
      | "readPending"
      | "decideSupport"
      | "routeInbound"
      | "pair"
      | "feedback"
      | "campaignReaction"
      | "ticket"
      | "mealReceipt"
      | "recordLookup"
    >
    & {
      lookupMetricsEnabled?: () => boolean;
      localTariff?: LocalTariff;
      modelEnabled?: () => boolean;
      registrationEnabled?: () => boolean;
      remindersEnabled?: () => boolean;
      reminderEnrollmentEnabled?: () => boolean;
      reentryEnabled?: () => boolean;
      foodOrdersEnabled?: () => boolean;
      bundleEnabled?: () => boolean;
      journeyEnabled?: () => boolean;
      serviceZone?: import("./clubTime.ts").ServiceZone;
    },
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  const recordLookup: LookupRecorder = async (ctx, kind, response, callbackStartedAt) => {
    if (config.lookupMetricsEnabled?.() !== true) return;
    const sent = ctx.message?.date ?? callbackStartedAt ?? ctx.callbackQuery?.message?.date;
    if (!Number.isSafeInteger(sent) || !Number.isSafeInteger(ctx.update.update_id) ||
      response?.chat?.type !== "private" || response.chat.id !== ctx.from?.id ||
      !Number.isSafeInteger(response.message_id) || response.message_id < 1) return;
    try {
      await request("/rest/v1/rpc/assistant_lookup_accepted", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId, p_bot: config.bot.botInfo.id, p_chat: response.chat.id,
          p_sent: sent, p_update: ctx.update.update_id, p_message: response.message_id, p_kind: kind,
        }),
      });
    } catch { /* Never resend an accepted Telegram reply on a metrics failure. */ }
  };
  const remindersOn = config.remindersEnabled ?? (() => false);
  const allowEnrollment = () => remindersOn() && (config.reminderEnrollmentEnabled?.() ?? true);
  bindReminders(config.bot, config.clubId, remindersOn, request, allowEnrollment);
  bindRegistration(
    config.bot,
    config.clubId,
    config.registrationEnabled ?? (() => false),
    request,
    "register",
    config.now,
    config.ticketEnabled,
    allowEnrollment,
    recordLookup,
  );
  bindRegistration(
    config.bot,
    config.clubId,
    config.reentryEnabled ?? (() => false),
    request,
    "reentry",
    config.now,
    config.ticketEnabled,
    allowEnrollment,
    recordLookup,
  );
  bindMenu(
    config.bot,
    config.clubId,
    config.menuEnabled ?? (() => false),
    config.foodOrdersEnabled ?? (() => false),
    request, recordLookup,
  );
  bindServiceCancellation(
    config.bot,
    config.clubId,
    config.journeyEnabled ?? (() => false),
    request, config.serviceZone,
  );
  bindArrival(
    config.bot,
    config.clubId,
    config.journeyEnabled ?? (() => false),
    request, config.serviceZone,
  );
  bindJourneyHelp(
    config.bot,
    config.clubId,
    config.journeyEnabled ?? (() => false),
    request,
  );
  bindBundle(config.bot, config.clubId, config, request, recordLookup, config.serviceZone);
  bindBooking(
    config.bot,
    config.clubId,
    config.journeyEnabled ?? (() => false),
    request,
    config.bundleEnabled, recordLookup, config.serviceZone,
  );
  return createCustomerWebhook({
    ...config,
    recordLookup,
    select: undefined,
    selectForEvent: config.localTariff
      ? (key) =>
        budgetSelector(
          config.clubId,
          key,
          config.localTariff!,
          request,
          undefined,
          config.modelEnabled,
        )
      : undefined,
    enqueueOnce:
      createReplyWorker(config.bot, config.clubId, request).enqueueOnce,
    readSchedule: tournamentReader((path) =>
      request(path, { method: "GET", cache: "no-store" })
    ),
    mealReceipt: (chat, quote, locale) =>
      readFoodStatus(request, config.clubId, config.bot.botInfo.id, chat, quote, locale),
    async ticket(chat, reference, sent) {
      const r = await request("/rest/v1/rpc/assistant_ticket", {
        signal: AbortSignal.timeout(5000),
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId,
          p_bot: config.bot.botInfo.id,
          p_chat: chat,
          p_reference: reference,
          p_sent: sent,
        }),
      });
      if (!r.ok) throw Error("ticket unavailable");
      return r.json();
    },
    async campaignReaction(chat, parent, attempt, update) {
      const response = await request("/rest/v1/rpc/assistant_private_react", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId, p_bot: config.bot.botInfo.id, p_chat: chat,
          p_parent: parent, p_attempt: attempt, p_update: update,
        }),
      });
      if (!response.ok) throw Error("reaction unavailable");
      return (await response.json()) === true;
    },
    async campaignResponse(chat, parent, reply) {
      const response = await request(
        "/rest/v1/rpc/assistant_private_response",
        {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(1500),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            p_club: config.clubId,
            p_bot: config.bot.botInfo.id,
            p_chat: chat,
            p_parent: parent,
            p_reply: reply,
          }),
        },
      );
      await response.body?.cancel();
    },
    async feedback(chat, message, vote) {
      const response = await request("/rest/v1/rpc/assistant_feedback", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId,
          p_bot: config.bot.botInfo.id,
          p_chat: chat,
          p_message: message,
          p_vote: vote,
        }),
      });
      if (!response.ok) throw Error("feedback unavailable");
      const saved = await response.json();
      if (typeof saved !== "boolean") throw Error("invalid receipt");
      return saved;
    },
    async pair(chat, token) {
      const response = await request("/rest/v1/rpc/assistant_pair", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId,
          p_bot: config.bot.botInfo.id,
          p_chat: chat,
          p_token: token,
        }),
      });
      if (!response.ok) throw Error("pair unavailable");
      return await response.json();
    },
    async routeInbound(key, chat, text) {
      const response = await request("/rest/v1/rpc/assistant_route_inbound", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId,
          p_key: key,
          p_chat: chat,
          p_text: text,
        }),
      });
      if (!response.ok) throw Error("route unavailable");
      const routed = await response.json();
      if (typeof routed !== "boolean") throw Error("invalid route");
      return routed;
    },
    async decideSupport({ key, chat, message, parent, locale, accept }) {
      const response = await request(
        "/rest/v1/rpc/assistant_support_decision",
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            p_club: config.clubId,
            p_key: key,
            p_chat: chat,
            p_message: message,
            p_parent: parent,
            p_locale: locale,
            p_accept: accept,
          }),
        },
      );
      if (!response.ok) throw Error("support decision unavailable");
    },
    async readPending(chat, message, parent) {
      const response = await request(
        "/rest/v1/rpc/assistant_pending_question",
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            p_club: config.clubId,
            p_bot: config.bot.botInfo.id,
            p_chat: chat,
            p_message: message,
            p_parent: parent,
          }),
        },
      );
      if (!response.ok) throw Error("context unavailable");
      const value = await response.json();
      return value?.clubId === config.clubId && Array.isArray(value.options)
        ? value
        : undefined;
    },
    async readContext(chat, message) {
      const response = await request("/rest/v1/rpc/assistant_reply_context", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_club: config.clubId,
          p_bot: config.bot.botInfo.id,
          p_chat: chat,
          p_message: message,
        }),
      });
      if (!response.ok) return undefined;
      const source = await response.json();
      return typeof source?.id === "string" &&
          Number.isSafeInteger(source.version)
        ? source
        : undefined;
    },
    async loadArticles(clubId) {
      const response = await request("/rest/v1/rpc/assistant_read_faq", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ p_club: clubId }),
      });
      if (!response.ok) throw Error("FAQ unavailable");
      const rows = await response.json();
      if (!Array.isArray(rows)) throw Error("invalid FAQ projection");
      // Discard the entire mixed projection. An empty catalog offers a handoff
      // without ranking, citing, or forwarding any article from the response.
      if (rows.some((row) => row?.clubId !== clubId || row.visibility !== "public")) return [];
      return rows;
    },
  });
}
