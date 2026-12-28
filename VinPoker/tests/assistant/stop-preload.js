// Only loaded by stop-process.py with synthetic environment and loopback network.
const lane = Deno.env.get("VP_STOP_FIXTURE");
if (
  !["owner", "customer"].includes(lane) ||
  Deno.env.get("SUPABASE_URL") !== "https://fixture.invalid"
) {
  throw Error("isolated test only");
}
const internal = lane === "owner";
import { Bot } from "npm:grammy@1.38.3";
const initBot = Bot.prototype.init;
Bot.prototype.init = function () {
  this.api.config.use(async (_prev, method) => {
    if (method !== "getMe") {
      console.log("UNEXPECTED");
      throw Error("late Telegram request");
    }
    return {
      ok: true,
      result: {
        id: internal ? 15 : 12,
        is_bot: true,
        first_name: "Test",
        username: "test_bot",
      },
    };
  });
  return initBot.call(this).then(() => {
    if (internal) exerciseOwner(8091);
  });
};
const localFetch = globalThis.fetch;
const release = Promise.withResolvers();
Deno.addSignalListener("SIGBREAK", () => {
  console.log("BREAK");
  setTimeout(release.resolve, 100);
});
async function exerciseOwner(port) {
  if (!internal) return;
  setTimeout(async () => {
    const response = await localFetch(
      "http://127.0.0.1:" + port + "/telegram/owner",
      {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({
          update_id: 1,
          message: {
            message_id: 2,
            chat: { id: 81, type: "private" },
            from: { id: 81, is_bot: false },
            text: "/daily_off",
          },
        }),
      },
    );
    if (response.status !== 204) throw Error("unfinished request");
    console.log("DRAINED");
  }, 20);
}

globalThis.fetch = async (url, init) => {
  const path = new URL(url instanceof Request ? url.url : url).pathname;
  if (
    path.endsWith(
      internal ? "/assistant_owner_subscribe" : "/assistant_claim_reply",
    )
  ) {
    console.log("READY");
    await release.promise;
    return Response.json(
      internal ? true : {
        state: "sending",
        attempt: crypto.randomUUID(),
        botId: 12,
        key: "12:1",
        chatId: 81,
        locale: "vi",
        answers: ["fixture"],
        needsStaff: false,
      },
    );
  }
  if (
    !internal && path.endsWith("/assistant_finish_feedback_reply") &&
    JSON.parse(init.body).p_message === null
  ) {
    console.log("DRAINED");
    return new Response(null, { status: 204 });
  }
  console.log("UNEXPECTED");
  throw Error("unexpected transport");
};
