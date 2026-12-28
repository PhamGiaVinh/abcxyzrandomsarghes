import { createReplyWorker } from "./replyWorker.ts";
import { Bot } from "grammy";

function fixture(outcome: string) {
  const bot = new Bot("test", {
    botInfo: {
      id: 117,
      is_bot: true,
      first_name: "Test",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  const calls: Record<string, unknown>[] = [];
  const sends: unknown[] = [];
  bot.api.config.use((_prev, method, payload) => {
    sends.push({ method, payload });
    if (outcome === "lost") throw Error("interrupted");
    return Promise.resolve({
      ok: true,
      result: { chat: { id: outcome === "wrong" ? 9 : 77 }, message_id: 23 },
    }) as never;
  });
  const worker = createReplyWorker(bot, "A", (path, init) => {
    calls.push({ path, ...JSON.parse(String(init.body)) });
    if (path.endsWith("claim_reply")) {
      return Promise.resolve(Response.json(
        outcome === "empty"
          ? null
          : outcome === "suppressed"
          ? { state: "suppressed" }
          : {
            state: "sending",
            key: "117:1",
            chatId: 77,
            locale: "en",
            answers: ["Current"],
            needsStaff: true,
            attempt: "token",
          },
      ));
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  return { worker, calls, sends };
}
Deno.test("outbox stores references only and dispatches current plain text", async () => {
  const { worker, calls, sends } = fixture("ok");
  await worker.enqueueOnce({
    clubId: "A",
    chatId: 77,
    key: "117:1",
    createdAt: 1,
    locale: "en",
    sources: [{ id: "hours", version: 1 }],
    needsStaff: true,
    text: "stale",
  });
  if (JSON.stringify(calls).includes("stale") || calls[0].p_chat !== 77) {
    throw Error("stored message");
  }
  if (
    await worker.dispatchOne() !== "accepted" || calls[2].p_message !== 23 ||
    calls[2].p_attempt !== "token"
  ) throw Error("receipt");
  if (
    sends.length !== 1 || !JSON.stringify(sends).includes("Current") ||
    !JSON.stringify(sends).includes("front desk")
  ) throw Error("wrong reply");
});
Deno.test("lost and mismatched receipts are unknown without retry", async () => {
  for (const mode of ["lost", "wrong"]) {
    const { worker, calls, sends } = fixture(mode);
    if (
      await worker.dispatchOne() !== "unknown" || sends.length !== 1 ||
      calls[1].p_message !== null
    ) throw Error("wrong outcome");
  }
});
Deno.test("empty and suppressed claims never call Telegram", async () => {
  for (const mode of ["empty", "suppressed"]) {
    const { worker, sends } = fixture(mode);
    if (await worker.dispatchOne() !== mode || sends.length) {
      throw Error("unexpected send");
    }
  }
});
