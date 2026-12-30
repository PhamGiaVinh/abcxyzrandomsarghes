import { feedbackButtons } from "./feedback.ts";
import { supportText } from "./support.ts";
import { clarificationText } from "./clarification.ts";
import type { Bot } from "grammy";
import type { ReplyJob } from "./webhook.ts";
import { answerPublic } from "./publicKnowledge.ts";

// Dedicated customer bot, no automatic send retries. Request must target the
// trusted server only. Never expose dispatchOne as a public webhook.
export function createReplyWorker(
  bot: Bot,
  clubId: string,
  request: (path: string, init: RequestInit) => Promise<Response>,
  enabled: (lane: "staff" | "auto") => boolean = () => true,
) {
  if (!bot.isInited() || !clubId.trim()) throw Error("missing bot binding");
  const botId = bot.botInfo.id;
  async function rpc(name: string, args: Record<string, unknown>) {
    const response = await request(
      "/rest/v1/rpc/assistant_" + name + "_reply",
      {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...args, p_club: clubId }),
      },
    );
    if (!response.ok) throw Error("reply storage unavailable");
    return response;
  }
  // Start the clock before claim I/O. A suspended process must not start a
  // send after another worker has recovered a five-minute-old attempt.
  function claimWindow() {
    const wall = Date.now(), monotonic = performance.now();
    return () => {
      const age = Date.now() - wall;
      return age >= 0 && age < 90_000 && performance.now() - monotonic < 90_000;
    };
  }
  async function deliver(
    current: () => boolean,
    item: { key: string; chatId: number; attempt: string },
    text: string,
    finish: "finish" | "finish_staff",
    buttons?: ReturnType<typeof feedbackButtons>,
  ) {
    let message: number | null = null;
    try {
      // Close claimed work without a success receipt if disabled during the RPC.
      if (!current() || enabled(finish === "finish_staff" ? "staff" : "auto") !== true) throw Error("dispatch disabled");
      if (finish === "finish_staff") {
        const approved = await rpc("authorize_staff", {
          p_bot: botId, p_chat: item.chatId, p_key: item.key, p_attempt: item.attempt,
        });
        if (await approved.json() !== true || !current() || enabled("staff") !== true) throw Error("staff delivery stopped");
      }
      const receipt = await bot.api.sendMessage(item.chatId, text, {
        ...(buttons ? { reply_markup: buttons } : {}),
        protect_content: true,
        link_preview_options: { is_disabled: true },
      });
      if (
        receipt.chat.type === "private" && receipt.chat.id === item.chatId &&
        Number.isSafeInteger(receipt.message_id) && receipt.message_id > 0
      ) message = receipt.message_id;
    } catch {
      // Transport errors may include sensitive payloads. Never log or replay them.
    }
    await rpc(buttons ? "finish_feedback" : finish, {
      p_key: item.key,
      p_attempt: item.attempt,
      p_message: message,
    });
    return message === null ? "unknown" : "accepted";
  }
  return {
    async dispatchStaffOne() {
      if (enabled("staff") !== true) return "disabled";
      const current = claimWindow();
      const item = await (await rpc("claim_staff", { p_bot: botId })).json();
      if (item === null) return "empty";
      if (item?.state === "suppressed") return "suppressed";
      if (
        item?.state !== "sending" || item.botId !== botId ||
        !Number.isSafeInteger(item.chatId) || item.chatId <= 0 ||
        typeof item.key !== "string" || !item.key ||
        typeof item.attempt !== "string" || !item.attempt ||
        typeof item.text !== "string" || !item.text.trim() ||
        item.text.length > 4096
      ) throw Error("invalid staff claim");
      return deliver(current, item, item.text, "finish_staff");
    },
    async enqueueOnce(job: ReplyJob) {
      if (job.clubId !== clubId || !job.key.startsWith(botId + ":")) {
        throw Error("wrong worker");
      }
      if (job.clarification) {
        if (job.needsStaff || job.sources.length) {
          throw Error("mixed clarification");
        }
        await rpc(job.options ? "options" : "clarify", {
          ...(job.options ? { p_options: job.options } : {}),
          p_key: job.key,
          p_chat: job.chatId,
          p_locale: job.locale,
          p_kind: job.clarification,
        });
        return;
      }
      await rpc("queue", {
        p_key: job.key,
        p_chat: job.chatId,
        p_locale: job.locale,
        p_sources: job.sources,
        p_staff: job.needsStaff,
        ...(job.standalone ? { p_standalone: true } : {}),
        ...(job.thread && !job.standalone
          ? { p_parent_message: job.thread.parent, p_inbound_message: job.thread.message }
          : {}),
      });
    },
    async dispatchOne() {
      if (enabled("auto") !== true) return "disabled";
      const current = claimWindow();
      const item = await (await rpc("claim", { p_bot: botId })).json();
      if (item === null) return "empty";
      if (item?.state === "suppressed") return "suppressed";
      if (
        item?.state !== "sending" || typeof item.key !== "string" ||
        !item.key.startsWith(botId + ":") ||
        !Number.isSafeInteger(item.chatId) || item.chatId <= 0 ||
        typeof item.attempt !== "string" || !item.attempt ||
        !Array.isArray(item.answers) ||
        !item.answers.every((a: unknown) =>
          typeof a === "string" && a.trim()
        ) ||
        typeof item.needsStaff !== "boolean" || typeof item.locale !== "string"
      ) throw Error("invalid claim");
      const fallback = await answerPublic({
        text: "",
        articles: [],
        clubId,
        locale: item.locale,
        now: Date.now(),
      });
      if (
        item.clarification != null && (item.needsStaff || item.answers.length)
      ) throw Error("mixed clarification");
      if (
        item.supportOutcome != null &&
        (item.clarification != null || item.needsStaff || item.answers.length)
      ) throw Error("mixed support response");
      const text = item.supportOutcome != null
        ? supportText(item.supportOutcome, fallback.locale)
        : item.clarification != null
        ? clarificationText(item.clarification, fallback.locale)
        : [
          ...item.answers,
          ...(item.needsStaff ? [fallback.text] : []),
        ].join("\n\n");
      if (fallback.locale !== item.locale || !text || text.length > 4096) {
        throw Error("invalid reply");
      }
      return deliver(
        current,
        item,
        text,
        "finish",
        !item.needsStaff && item.answers.length && !item.clarification &&
          !item.supportOutcome
          ? feedbackButtons(fallback.locale)
          : undefined,
      );
    },
  };
}
