import { Bot } from "grammy";
import { ownerService } from "./ownerService.ts";

for (const stage of ["body", "subscribe", "shifts", "claim", "authorize", "send"]) {
  Deno.test("internal shutdown during " + stage, async () => {
    const bot = new Bot("test", { botInfo: {
      id: 117, is_bot: true, first_name: "Test", username: "fixture_bot",
      can_join_groups: false, can_read_all_group_messages: false,
      supports_inline_queries: false, can_connect_to_business: false,
      has_main_web_app: false,
    } });
    const club = crypto.randomUUID(), attempt = crypto.randomUUID();
    const app = ownerService({
      bot, club, secret: "local", origin: "https://fixture.invalid", token: "fixture",
      customerBot: 111, enabled: () => true, shiftsEnabled: () => true,
    });
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const pause = async () => {
      entered.resolve();
      await release.promise;
    };
    const original = globalThis.fetch;
    const operations: string[] = [];
    let sends = 0;
    bot.api.config.use(async () => {
      sends++;
      if (stage === "send") await pause();
      return { ok: true, result: { chat: { type: "private", id: 81 }, message_id: 42 } } as never;
    });
    const request = () => new Request("https://fixture.invalid/telegram/owner", {
      method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
      body: JSON.stringify({ update_id: 1, message: {
        message_id: 2, date: 100, chat: { type: "private", id: 81 },
        from: { id: 81, is_bot: false }, text: stage === "shifts" ? "/shifts" : "/daily_off",
      } }),
    });
    try {
      globalThis.fetch = async (url, init) => {
        const op = String(url).split("_").pop()!;
        operations.push(op);
        if (op === stage) await pause();
        if (op === "claim") return Response.json({
          club, bot: 117, chat: 81, day: "2026-12-01", revision: 1, attempt,
        });
        if (op === "finish") {
          const args = JSON.parse(String((init as RequestInit).body));
          if (args.p_attempt !== attempt || args.p_message !== (stage === "send" ? 42 : null)) {
            throw Error("receipt");
          }
        }
        return Response.json(true);
      };
      const req = request();
      if (stage === "body") {
        const read = req.json.bind(req);
        req.json = async () => { await pause(); return read(); };
      }
      const work = ["claim", "authorize", "send"].includes(stage) ? app.tick() : app.webhook(req);
      await Promise.race([entered.promise, work.then(() => { throw Error("missed stage"); })]);
      let drained = false;
      const done = app.stop().then(() => drained = true);
      if (await app.tick() !== "disabled" || (await app.webhook(request())).status !== 503 ||
        drained) throw Error("admission or early drain");
      release.resolve();
      await Promise.all([work, done]);
      const expected = stage === "body" ? "" : stage === "claim" ? "claim,finish" : ["authorize", "send"].includes(stage) ? "claim,authorize,finish" : stage;
      if (!drained || sends !== Number(stage === "send") || operations.join() !== expected) {
        throw Error("late reply or lost work " + operations);
      }
    } finally {
      release.resolve();
      globalThis.fetch = original;
    }
  });
}
