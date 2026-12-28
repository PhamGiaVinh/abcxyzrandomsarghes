import { createPrivateSender } from "./privateSender.ts";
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
  const club = "92000000-0000-4000-8000-000000000001";
  const batch = "93000000-0000-4000-8000-000000000001";
  const attempt = "94000000-0000-4000-8000-000000000001";
  let sent = 0, claimed = 0, finish = "";
  bot.api.config.use((_prev, method, payload) => {
    sent++;
    if (
      method !== "sendMessage" || !("text" in payload) ||
      payload.text !== "approved"
    ) throw Error();
    if (outcome === "timeout") throw Error("private");
    if (outcome === "denied") {
      return Promise.resolve({
        ok: false,
        error_code: 403,
        description: "denied",
      }) as never;
    }
    return Promise.resolve({
      ok: true,
      result: {
        chat: { id: outcome === "wrong" ? 78 : 77, type: "private" },
        message_id: 23,
      },
    }) as never;
  });
  const send = createPrivateSender(bot, club, (path, init) => {
    const args = JSON.parse(String(init.body));
    if (args.p_club !== club) throw Error();
    if (path.endsWith("/assistant_private_claim")) {
      if (args.p_bot !== 117 || args.p_batch !== batch) throw Error();
      claimed++;
      return Promise.resolve(
        Response.json(
          claimed > 1
            ? null
            : outcome === "withdrawn"
            ? { suppressed: true }
            : {
              attempt,
              chat: outcome === "group" ? -77 : 77,
              body: "approved",
            },
        ),
      );
    }
    if (
      !path.endsWith("/assistant_private_finish") ||
      args.p_attempt !== attempt ||
      args.p_message !== (args.p_state === "accepted" ? 23 : null)
    ) throw Error();
    finish = args.p_state;
    return Promise.resolve(Response.json(outcome !== "storage"));
  }, () => outcome !== "off" && !(outcome === "stop" && claimed > 0));
  return { run: () => send(batch), check: () => ({ sent, claimed, finish }) };
}
for (
  const [mode, expected] of Object.entries({
    off: "disabled",
    withdrawn: "suppressed",
    stop: "failed",
    ok: "accepted",
    denied: "failed",
    wrong: "unknown",
    timeout: "unknown",
    group: "invalid private campaign claim",
    storage: "private campaign outcome unconfirmed",
  })
) {
  Deno.test("private sender " + mode, async () => {
    const f = fixture(mode);
    const result = await f.run().catch((e) => e.message);
    if (result !== expected) throw Error("unexpected outcome");
    if (
      await f.run() !== (["off", "stop"].includes(mode) ? "disabled" : "empty")
    ) throw Error("replay");
    const { sent, claimed, finish } = f.check();
    if (
      sent !== Number(!["group", "stop", "off", "withdrawn"].includes(mode)) ||
      claimed !== (mode === "off" ? 0 : mode === "stop" ? 1 : 2) ||
      finish !==
        (mode === "storage"
          ? "accepted"
          : ["stop", "ok", "denied", "wrong", "timeout"].includes(mode)
          ? expected
          : "")
    ) {
      throw Error("incorrect send or receipt count");
    }
  });
}
