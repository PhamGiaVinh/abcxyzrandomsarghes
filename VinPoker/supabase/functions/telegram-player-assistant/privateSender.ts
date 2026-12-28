import { type Bot, GrammyError } from "grammy";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;

// Private server entry only. Never expose batch selection to a Telegram update.
export function createPrivateSender(
  bot: Bot,
  club: string,
  request: (path: string, init: RequestInit) => Promise<Response>,
  enabled: () => boolean,
) {
  async function rpc(name: "claim" | "finish", args: Record<string, unknown>) {
    try {
      const response = await request("/rest/v1/rpc/assistant_private_" + name, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...args, p_club: club }),
      });
      if (response.ok) return await response.json();
    } catch {
      // Transport errors can contain bot credentials or recipient data.
    }
    throw Error("private campaign storage unavailable");
  }
  return async function dispatchPrivateOne(batch: string) {
    if (!enabled()) return "disabled";
    if (
      !uuid.test(batch) || !uuid.test(club) || !bot.isInited() ||
      !positive(bot.botInfo.id)
    ) throw Error("invalid campaign binding");
    const job = await rpc("claim", { p_bot: bot.botInfo.id, p_batch: batch });
    if (job === null) return "empty";
    if (job?.suppressed === true) return "suppressed";
    if (
      typeof job?.attempt !== "string" || !uuid.test(job.attempt) ||
      !positive(job.chat) || typeof job.body !== "string" ||
      !job.body.trim() || job.body.length > 4000
    ) {
      throw Error("invalid private campaign claim");
    }
    let state = "unknown";
    let message: number | null = null;
    if (!enabled()) {
      state = "failed";
    } else {
      try {
        const result = await bot.api.sendMessage(job.chat, job.body, {
          protect_content: true,
          link_preview_options: { is_disabled: true },
        });
        if (
          result.chat.type === "private" && result.chat.id === job.chat &&
          positive(result.message_id)
        ) {
          state = "accepted";
          message = result.message_id;
        }
      } catch (error) {
        if (
          error instanceof GrammyError &&
          [400, 401, 403, 429].includes(error.error_code)
        ) {
          state = "failed";
        }
      }
    }
    // Never retry a send on missing provider or storage acknowledgement.
    if (
      await rpc("finish", {
        p_attempt: job.attempt,
        p_state: state,
        p_message: message,
      }) !== true
    ) throw Error("private campaign outcome unconfirmed");
    return state;
  };
}
