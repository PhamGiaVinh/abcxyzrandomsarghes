import { createReplyWorker } from "./replyWorker.ts";
import { Bot } from "grammy";

function fixture(outcome: string, locale = "en", supportOutcome?: string) {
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
      result: {
        chat: {
          type: outcome === "missing" ? undefined : outcome === "group" ? "group" : "private",
          id: outcome === "wrong" ? 9 : 77,
        },
        message_id: 23,
      },
    }) as never;
  });
  let enabled = true;
  const worker = createReplyWorker(bot, "A", (path, init) => {
    if ((outcome === "late" && path.includes("claim")) ||
      (outcome === "late-auth" && path.includes("authorize_staff"))) {
      const expired = Date.now() + 90_000;
      Date.now = () => expired;
    }
    if (outcome === "halt") enabled = false;
    calls.push({ path, ...JSON.parse(String(init.body)) });
    if (path.endsWith("authorize_staff_reply")) {
      if (outcome === "offline") throw Error("offline");
      if (outcome === "halt-check") enabled = false;
      return Promise.resolve(Response.json(outcome === "revoked" ? false : outcome === "invalid" ? "true" : true));
    }
    if (path.endsWith("claim_staff_reply")) {
      return Promise.resolve(
        Response.json({
          state: "sending",
          key: "10000000-0000-4000-8000-000000000001",
          botId: outcome === "foreign" ? 11 : 117,
          chatId: 77,
          text: "Staff <reply>",
          attempt: "staff-token",
        }),
      );
    }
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
            locale,
            supportOutcome,
            answers: supportOutcome ? [] : ["Current"],
            needsStaff: !supportOutcome && outcome !== "faq",
            attempt: "token",
          },
      ));
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  }, () => enabled);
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
    !JSON.stringify(sends).includes('"protect_content":true') ||
    !JSON.stringify(sends).includes("front desk")
  ) throw Error("wrong reply");
});
Deno.test("lost and mismatched receipts are unknown without retry", async () => {
  for (const mode of ["lost", "wrong", "group", "missing"]) {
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

Deno.test("staff reply uses plain text and its own receipt, never retries uncertain sends", async () => {
  for (const outcome of ["ok", "wrong", "lost", "group", "missing"]) {
    const { worker, calls, sends } = fixture(outcome);
    const result = await worker.dispatchStaffOne();
    const payload = JSON.stringify(sends);
    if (
      result !== (outcome === "ok" ? "accepted" : "unknown") ||
      sends.length !== 1 || !payload.includes("Staff <reply>") ||
      !payload.includes('"protect_content":true') ||
      payload.includes("parse_mode") ||
      calls[1].path !== "/rest/v1/rpc/assistant_authorize_staff_reply" ||
      calls[1].p_chat !== 77 || calls[1].p_bot !== 117 || calls[1].p_attempt !== "staff-token" ||
      calls[2].path !== "/rest/v1/rpc/assistant_finish_staff_reply" ||
      calls[2].p_attempt !== "staff-token" || calls[2].p_key !== calls[1].p_key ||
      calls[2].p_message !== (outcome === "ok" ? 23 : null)
    ) throw Error("invalid staff receipt");
  }
});
Deno.test("reject wrong staff bot binding before sending", async () => {
  const { worker, sends } = fixture("foreign");
  let rejected = false;
  try {
    await worker.dispatchStaffOne();
  } catch {
    rejected = true;
  }
  if (!rejected || sends.length) throw Error("wrong bot");
});

Deno.test("only direct FAQ answers offer separate resolution and rating controls", async () => {
  for (const mode of ["faq", "ok"]) {
    const { worker, sends } = fixture(mode);
    await worker.dispatchOne();
    for (const vote of ["yes", "no", "1", "2", "3", "4", "5"]) {
      if (
        JSON.stringify(sends).includes("vp_feedback:" + vote) !==
          (mode === "faq")
      ) throw Error("feedback controls");
    }
  }
});

Deno.test("disable after claim closes customer and staff attempts without sending", async () => {
  for (const method of ["dispatchOne", "dispatchStaffOne"] as const) {
    const { worker, calls, sends } = fixture("halt");
    if (
      await worker[method]() !== "unknown" || sends.length ||
      calls.length !== 2 || calls[1].p_message !== null
    ) throw Error(method);
  }
});

for (const [locale, guidance] of [
  ["vi", "Khi nhân viên nhắn cho bạn"],
  ["en", "Once a staff member messages you"],
  ["zh-CN", "收到工作人员的消息后"],
  ["ko", "직원에게 메시지가 오면"],
  ["ja", "スタッフからメッセージが届いたら"],
  ["th", "เมื่อเจ้าหน้าที่ส่งข้อความมา"],
]) {
  Deno.test("handoff timing only on confirmed requests " + locale, async () => {
    for (const state of ["waiting", "declined", "unbound"]) {
      const { worker, sends } = fixture("ok", locale, state);
      if (await worker.dispatchOne() !== "accepted" || sends.length !== 1) {
        throw Error("delivery");
      }
      const [send] = sends as { payload: { text: string; protect_content: boolean; reply_markup?: unknown } }[];
      if (!send.payload.protect_content || send.payload.reply_markup ||
        send.payload.text.includes(guidance) !== (state === "waiting")) {
        throw Error(state + " guidance");
      }
    }
  });
}

Deno.test("declined, unavailable or interrupted staff check closes without sending", async () => {
  for (const outcome of ["revoked", "offline", "invalid", "halt-check"]) {
    const { worker, calls, sends } = fixture(outcome);
    if (await worker.dispatchStaffOne() !== "unknown" || sends.length || calls.length !== 3 ||
      calls[2].path !== "/rest/v1/rpc/assistant_finish_staff_reply" || calls[2].p_message !== null) throw Error(outcome);
  }
});

Deno.test("a suspended worker cannot start a send after its claim window", async () => {
  const now = Date.now;
  for (const method of ["dispatchOne", "dispatchStaffOne"] as const) {
    for (const mode of method === "dispatchOne" ? ["late"] : ["late", "late-auth"]) {
      const { worker, calls, sends } = fixture(mode);
      try {
        if (await worker[method]() !== "unknown" || sends.length ||
          calls.at(-1)?.p_message !== null || calls.at(-1)?.p_attempt !==
            (method === "dispatchOne" ? "token" : "staff-token")) throw Error(method + mode);
      } finally {
        Date.now = now;
      }
    }
  }
});
