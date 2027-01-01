import { Bot } from "grammy";
import { bindReminders, sendReminder } from "./reminder.ts";

const club = "92000000-0000-4000-8000-000000000001";
const code = "VINREGABCD0123";
const botInfo = {
  id: 111,
  is_bot: true as const,
  first_name: "Fixture",
  username: "fixture_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
};
Deno.test("suppress a reminder if the worker resumes after handoff reservation expiry", async () => {
  const clock = Date.now;
  const bot = new Bot("offline", { botInfo });
  const attempt = crypto.randomUUID();
  let sent = false, finished = false;
  bot.api.config.use(() => {
    sent = true;
    throw Error("late reminder");
  });
  try {
    const state = await sendReminder(bot, club, () => true, (path, init) => {
      if (path.endsWith("_claim")) return Promise.resolve(Response.json({attempt}));
      if (path.endsWith("_authorize")) {
        Date.now = () => clock() + 120000;
        return Promise.resolve(Response.json({chat:81, locale:"vi", start:"2027-02-01 09:00 UTC"}));
      }
      const args = JSON.parse(String(init.body));
      finished = args.p_state === "suppressed" && args.p_message === null;
      return Promise.resolve(Response.json(true));
    });
    check(!sent && finished && state === "suppressed");
  } finally { Date.now = clock; }
});

function check(value: unknown) {
  if (!value) throw Error("reminder invariant");
}
for (const locale of ["vi", "en", "zh-CN", "ko", "ja", "th"]) {
  Deno.test("explicit private reminder and withdrawal " + locale, async () => {
    const bot = new Bot("offline", { botInfo });
    const sent: string[] = [], calls: Record<string, unknown>[] = [];
    let enabled = true, leaked = false;
    bot.api.config.use((_prev, method, p) => {
      check(
        method === "sendMessage" && "protect_content" in p && p.protect_content,
      );
      if ("text" in p) sent.push(String(p.text));
      return Promise.resolve({ ok: true, result: true }) as never;
    });
    bindReminders(bot, club, () => enabled, (path, init) => {
      check(path.endsWith("/assistant_reminder_set"));
      const args = JSON.parse(String(init.body));
      calls.push(args);
      return Promise.resolve(Response.json(args.p_enabled ? "on" : "off"));
    });
    bot.on("message:text", () => {
      leaked = true;
    });
    const update = (text: string, message_id: number, actor = 81) =>
      bot.handleUpdate({
        update_id: message_id,
        message: {
          text,
          message_id,
          date: 1710000000,
          chat: { id: 81, type: "private", first_name: "Test" },
          from: {
            id: actor,
            is_bot: false,
            first_name: "Test",
            language_code: locale,
          },
        },
      });
    await update("/remind30 " + code, 1, 82);
    await update("/remind30 " + code + " " + code, 2);
    enabled = false;
    await update("/remind30 " + code, 3);
    check(calls.length === 0 && !leaked);
    enabled = true;
    await update("/remind30 " + code, 4);
    await update("/unremind " + code, 5);
    check(
      calls.length === 2 && calls[0].p_enabled && !calls[1].p_enabled &&
        calls[0].p_locale === locale && calls[0].p_message === 4 &&
        calls[1].p_message === 5 &&
        calls[0].p_reference === code && calls[0].p_bot === 111 &&
        calls[0].p_club === club &&
        calls[0].p_chat === 81 && calls[0].p_sent === 1710000000 && !leaked,
    );
    check(sent.at(-2)?.includes("/unremind") && sent.at(-1) !== sent.at(-2));
  });
}
for (const [locale, zone, start, expected] of [
  ["vi", "Asia/Ho_Chi_Minh", "2027-12-31 18:05 UTC", "2028-01-01 01:05 GMT+07:00"],
  ["en", "America/New_York", "2027-11-07 05:30 UTC", "2027-11-07 01:30 GMT-04:00"],
  ["zh-CN", "America/New_York", "2027-11-07 06:30 UTC", "2027-11-07 01:30 GMT-05:00"],
  ["ko", "Asia/Kathmandu", "2027-02-01 09:00 UTC", "2027-02-01 14:45 GMT+05:45"],
  ["ja", "Bad/Zone", "2027-02-01 09:00 UTC", "2027-02-01 09:00 UTC"],
  ["th", undefined, "2027-02-01 09:00 UTC", "2027-02-01 09:00 UTC"],
  ["vi", "Asia/Ho_Chi_Minh", "2027-02-29 09:00 UTC", ""],
  ["en", undefined, "2027-01-01 24:00 UTC", ""],
]) {
  Deno.test("reminder clock " + locale + " " + start, async () => {
    const bot = new Bot("offline", { botInfo });
    const calls: string[] = [];
    const sent: string[] = [];
    bot.api.config.use((_prev, _method, payload) => {
      sent.push("text" in payload ? String(payload.text) : "");
      return Promise.resolve({
        ok: true, result: { chat: { id: 81, type: "private" }, message_id: 9 },
      }) as never;
    });
    const result = await sendReminder(bot, club, () => true, (path, init) => {
      const op = path.split("_").pop()!;
      calls.push(op);
      if (op === "claim") return Promise.resolve(Response.json({ attempt: crypto.randomUUID() }));
      if (op === "authorize") return Promise.resolve(Response.json({ chat: 81, locale, start, zone }));
      const receipt = JSON.parse(String(init.body));
      check(receipt.p_state === (expected ? "accepted" : "suppressed"));
      check(receipt.p_message === (expected ? 9 : null));
      return Promise.resolve(Response.json(true));
    });
    check(result === (expected ? "accepted" : "suppressed"));
    check(calls.join() === "claim,authorize,finish");
    check(expected ? sent.length === 1 && sent[0].endsWith(" · " + expected) : sent.length === 0);
  });
}
for (
  const mode of ["ok", "withdrawn", "unknown", "stop", "disabled", "wrongChat"]
) {
  Deno.test("reminder dispatch " + mode, async () => {
    const bot = new Bot("offline", { botInfo });
    let active = mode !== "disabled", sends = 0;
    const calls: string[] = [];
    const attempt = crypto.randomUUID();
    bot.api.config.use((_prev, method, p) => {
      sends++;
      check(
        method === "sendMessage" && "protect_content" in p &&
          p.protect_content &&
          "text" in p && String(p.text).includes("2027-02-01 09:00 UTC"),
      );
      if (mode === "unknown") throw Error("test transport");
      return Promise.resolve({
        ok: true,
        result: {
          chat: { id: mode === "wrongChat" ? 82 : 81, type: "private" },
          message_id: 9,
        },
      }) as never;
    });
    const result = await sendReminder(bot, club, () => active, (path, init) => {
      const op = path.split("_").pop()!;
      calls.push(op);
      const args = JSON.parse(String(init.body));
      check(args.p_club === club && args.p_bot === 111);
      if (op === "claim") return Promise.resolve(Response.json({ attempt }));
      check(args.p_attempt === attempt);
      if (op === "authorize") {
        if (mode === "stop") active = false;
        return Promise.resolve(
          Response.json(
            mode === "withdrawn"
              ? null
              : { chat: 81, locale: "vi", start: "2027-02-01 09:00 UTC" },
          ),
        );
      }
      check(op === "finish" && args.p_message === (mode === "ok" ? 9 : null));
      return Promise.resolve(Response.json(true));
    });
    check(sends === (["ok", "unknown", "wrongChat"].includes(mode) ? 1 : 0));
    check(
      calls.join(",") ===
        (mode === "disabled"
          ? ""
          : mode === "withdrawn"
          ? "claim,authorize"
          : "claim,authorize,finish"),
    );
    check(
      result ===
        ({
          ok: "accepted",
          withdrawn: "suppressed",
          unknown: "unknown",
          stop: "suppressed",
          disabled: "disabled",
          wrongChat: "unknown",
        } as Record<string, string>)[mode],
    );
  });
}
