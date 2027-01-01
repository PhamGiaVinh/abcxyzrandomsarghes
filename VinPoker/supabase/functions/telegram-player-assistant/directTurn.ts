import type { Bot } from "grammy";
import type { createClubTransport } from "./clubTransport.ts";

// Begin before requesting a two-minute lease. Reserve the last 30 seconds
// for the Telegram request (20s timeout) and transport overhead.
export function inSendWindow(started: number) {
  const elapsed = Date.now() - started;
  return elapsed >= 0 && elapsed < 90000;
}

// Only the webhook context is guarded. A staff outbox send uses the bot's
// independent API client and must still work during a takeover.
export function bindDirectTurn(
  bot: Bot, club: string, enabled: () => boolean,
  request: ReturnType<typeof createClubTransport>,
) {
  bot.use(async (ctx, next) => {
    const chat = ctx.chat;
    if (chat?.type !== "private" || chat.id !== ctx.from?.id || ctx.from.is_bot ||
      !Number.isSafeInteger(chat.id) || chat.id <= 0) return next();
    const scope = { p_club: club, p_bot: bot.botInfo.id, p_chat: chat.id };
    const rpc = async (op: "begin" | "end", token?: string) => {
      const r = await request("/rest/v1/rpc/assistant_direct_" + op, {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...scope, p_token: token }),
      });
      if (!r.ok) throw Error("direct turn unavailable");
      return await r.json();
    };
    let lease: string | undefined, started = 0;
    const silent = new Error("staff handling chat");
    async function reserve() {
      if (!enabled()) throw silent;
      if (!lease) {
        started = Date.now();
        const result = await rpc("begin");
        if (result === null) throw silent;
        if (typeof result !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(result)) {
          throw Error("invalid direct turn");
        }
        lease = result;
      }
      if (!enabled() || !inSendWindow(started)) throw silent;
    }
    try {
      // Reserve before handling buttons or private commands. Withdrawal must
      // still be recorded even when its acknowledgement cannot be sent.
      const text = ctx.message?.text?.trim() ?? "";
      const button = ctx.callbackQuery?.data;
      if ((button && !/^vp_(feedback|like):/.test(button)) ||
        (text.startsWith("/") && !/^\/unremind\b/i.test(text))) {
        await reserve();
      }
      ctx.api.config.use(async (prev, method, payload, signal) => {
        await reserve();
        return prev(method, payload, signal);
      });
      await next();
    } catch (err) {
      if (err !== silent) throw err;
    } finally {
      if (lease) {
        // The bounded lease expires independently. Never replay a delivered reply.
        const released = await rpc("end", lease).catch(() => false);
        if (released !== true) console.error("Direct reply release unconfirmed");
      }
    }
  });
}
