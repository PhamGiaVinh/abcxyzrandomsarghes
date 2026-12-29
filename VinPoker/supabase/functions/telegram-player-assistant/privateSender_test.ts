import { createPrivateSender, pollPrivateSchedule } from "./privateSender.ts";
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
      payload.text !== "approved" ||
      (outcome === "reaction"
        ? !("reply_markup" in payload) ||
          JSON.stringify(payload.reply_markup) !== JSON.stringify({
            inline_keyboard: [[{ text: "👍", callback_data: "vp_like:" + attempt }]],
          })
        : "reply_markup" in payload)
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
    if (
      path.endsWith("/assistant_private_claim") ||
      path.endsWith("/assistant_private_claim_due")
    ) {
      if (
        args.p_bot !== 117 ||
        args.p_batch !== (outcome === "due" ? undefined : batch)
      ) throw Error();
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
              ...(outcome === "reaction" ? { reaction: true } : {}),
            },
        ),
      );
    }
    if (path.endsWith("/assistant_private_authorize")) {
      if (outcome === "expired") {
        const resumed = Date.now() + 120000;
        Date.now = () => resumed;
      }
      if (
        args.p_bot !== 117 || args.p_attempt !== attempt ||
        args.p_chat !== 77 || args.p_body !== "approved"
      ) throw Error("scope");
      return Promise.resolve(
        Response.json(
          outcome === "late" ? false : outcome === "invalid" ? null : true,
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
  return {
    run: () => outcome === "due" ? send() : send(batch),
    check: () => ({ sent, claimed, finish }),
  };
}
for (
  const [mode, expected] of Object.entries({
    off: "disabled",
    withdrawn: "suppressed",
    late: "suppressed",
    invalid: "private campaign authorization unavailable",
    stop: "failed",
    ok: "accepted",
    reaction: "accepted",
    due: "accepted",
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
      sent !==
        Number(
          !["group", "stop", "off", "withdrawn", "late", "invalid"].includes(
            mode,
          ),
        ) ||
      claimed !== (mode === "off" ? 0 : mode === "stop" ? 1 : 2) ||
      finish !==
        (mode === "storage"
          ? "accepted"
          : ["stop", "ok", "reaction", "due", "denied", "wrong", "timeout"].includes(mode)
          ? expected
          : "")
    ) {
      throw Error("incorrect send or receipt count");
    }
  });
}
Deno.test("do not dispatch a campaign after sleeping through its handoff reservation", async () => {
  const clock = Date.now;
  const f = fixture("expired");
  try {
    if (await f.run() !== "failed" || f.check().sent || f.check().finish !== "failed") {
      throw Error("campaign sent after reservation expired");
    }
  } finally { Date.now = clock; }
});

Deno.test("schedule spaces consecutive claims and exits on disable", async () => {
  const states = [
    "accepted",
    "suppressed",
    "empty",
    "failed",
    "unknown",
    "disabled",
  ];
  const delays: number[] = [];
  await pollPrivateSchedule(
    async () => states.shift()!,
    new AbortController().signal,
    async (ms) => {
      delays.push(ms);
    },
  );
  if (states.length || delays.join() !== "1000,1000,30000,60000,60000") {
    throw Error("schedule cadence");
  }
});
Deno.test("schedule abort interrupts idle wait", async () => {
  const controller = new AbortController();
  let calls = 0;
  const done = pollPrivateSchedule(async () => {
    calls++;
    return "empty";
  }, controller.signal);
  await Promise.resolve();
  controller.abort();
  await done;
  if (calls !== 1) throw Error("unexpected poll");
});

Deno.test("a stopped claim does not halt the next scheduled delivery", async () => {
  const stopped = fixture("late"), next = fixture("due");
  const work = [stopped, next];
  const results: string[] = [];
  await pollPrivateSchedule(async () => {
    const task = work.shift();
    if (!task) return "disabled";
    const result = await task.run();
    results.push(result);
    return result;
  }, new AbortController().signal, () => Promise.resolve());
  if (results.join() !== "suppressed,accepted" || stopped.check().sent ||
    stopped.check().finish || next.check().sent !== 1 || next.check().finish !== "accepted") {
    throw Error("stop affected another delivery");
  }
});
