import { createReplyWorker } from "./replyWorker.ts";
import { createCustomerWebhook } from "./webhook.ts";
import { tournamentReader } from "./tournamentReader.ts";

// Only bind to an authenticated, fixed-origin server transport.
export function createServerWebhook(
  config: Omit<
    Parameters<typeof createCustomerWebhook>[0],
    | "loadArticles"
    | "readSchedule"
    | "enqueueOnce"
    | "readContext"
    | "readPending"
  >,
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  return createCustomerWebhook({
    ...config,
    enqueueOnce:
      createReplyWorker(config.bot, config.clubId, request).enqueueOnce,
    readSchedule: tournamentReader((path) =>
      request(path, { method: "GET", cache: "no-store" })
    ),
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
      if (
        !Array.isArray(rows) ||
        rows.some((row) =>
          row?.clubId !== clubId || row.visibility !== "public"
        )
      ) throw Error("invalid FAQ projection");
      return rows;
    },
  });
}
