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
const postgrest = Deno.env.get("VP_STOP_POSTGREST") === "1";
async function fixtureRpc(path, init) {
  const response = await localFetch("http://127.0.0.1:56484" + path.slice("/rest/v1".length), {
    ...init, redirect: "error",
  });
  if (!response.ok) throw Error("fixture RPC " + path + " " + response.status);
  return response;
}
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
            message_id: 2, date: Math.floor(Date.now() / 1000),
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
  const target = new URL(url instanceof Request ? url.url : url);
  const path = target.pathname;
  if (target.origin !== "https://fixture.invalid" || !path.startsWith("/rest/v1/rpc/")) {
    throw Error("unexpected RPC origin");
  }
  if (
    path.endsWith(
      internal ? "/assistant_owner_subscribe" : "/assistant_claim_reply",
    )
  ) {
    // Pause only after the local RPC commits. The service does not see
    // its response until after the real console break.
    const result = postgrest ? await (await fixtureRpc(path, init)).json() : null;
    if (postgrest && (internal ? result !== true :
      result?.state !== "sending" || result.key !== "12:1" || result.answers?.[0] !== "Test")) {
      throw Error("wrong fixture claim");
    }
    console.log("READY");
    await release.promise;
    if (postgrest) return Response.json(result);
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
    const response = postgrest ? await fixtureRpc(path, init) : new Response(null, { status: 204 });
    console.log("DRAINED");
    return response;
  }
  console.log("UNEXPECTED");
  throw Error("unexpected transport");
};
