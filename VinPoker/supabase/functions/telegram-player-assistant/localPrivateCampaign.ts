import { Bot } from "grammy";
import { createCustomerRuntime } from "./customerRuntime.ts";

const token = Deno.env.get("FIXTURE_TOKEN");
const actor = Deno.env.get("FIXTURE_PLAYER");
if (!token || !actor) throw Error("isolated fixture only");
const origin = "http://127.0.0.1:56484";
const clubId = "92000000-0000-4000-8000-000000000001";
const [batch, mode] = Deno.args;
const bot = new Bot("fixture", {
  botInfo: {
    id: 411,
    is_bot: true,
    first_name: "Fixture",
    username: "fixture_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  },
});
let sends = 0, withdrawn = false, dropped = false;
const acks: string[] = [];
let button = "";
bot.api.config.use((_prev, method, payload) => {
  if (method === "answerCallbackQuery" && "text" in payload) {
    acks.push(String(payload.text));
    return Promise.resolve({ ok: true, result: true }) as never;
  }
  if (method === "sendMessage" && "reply_markup" in payload && payload.reply_markup &&
      "inline_keyboard" in payload.reply_markup && !sends) {
    const key = payload.reply_markup.inline_keyboard[0][0];
    if (key.text === "👍" && "callback_data" in key) button = key.callback_data;
  }
  sends++;
  if (
    method !== "sendMessage" || !("chat_id" in payload) ||
    payload.chat_id !== 81 + sends ||
    !("text" in payload) || payload.text !== "final" ||
    !("protect_content" in payload) || !payload.protect_content || !withdrawn
  ) throw Error("wrong recipient or body");
  if (payload.chat_id === 83) throw Error("provider timeout");
  if (payload.chat_id === 84) {
    return Promise.resolve({
      ok: false,
      error_code: 403,
      description: "refused",
    }) as never;
  }
  return Promise.resolve({
    ok: true,
    result: { chat: { type: "private", id: 82 }, message_id: 701 },
  }) as never;
});
const original = globalThis.fetch;
let track = true, unlinked = false;
const attribution: boolean[] = [];
let routed = 0;
try {
  globalThis.fetch = async (input, init) => {
    const res = await original(input, init);
    if (String(input) === origin + "/rpc/assistant_private_response") {
      if (!res.ok) throw Error("attribution unavailable");
      attribution.push(await res.clone().json());
    }
    if (String(input) === origin + "/rpc/assistant_route_inbound" && res.ok) routed++;
    if (
      String(input) === origin + "/rpc/assistant_private_authorize" &&
      init && "body" in init && JSON.parse(String(init.body)).p_chat === 85 &&
      res.ok &&
      await res.json() === true
    ) {
      dropped = true;
      throw Error("lost authorization response");
    }
    if (
      String(input) === origin + "/rpc/assistant_private_claim" &&
      mode === "send" && !withdrawn
    ) {
      const job = await res.clone().json();
      if (!res.ok || job.chat !== 81 || !job.attempt) {
        throw Error("first claim");
      }
      const change = (expected: number, enabled: boolean) => original(
        origin + "/rpc/assistant_marketing_choice",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + actor,
          },
          body: JSON.stringify({
            p_club: clubId,
            p_binding: "93000000-0000-4000-8000-000000000001",
            p_expected: expected,
            p_enabled: enabled,
          }),
        },
      );
      const choice = await change(1, false);
      const state = await choice.json();
      if (!choice.ok || state.enabled !== false || state.revision !== 2) {
        throw Error("withdrawal");
      }
      // The old audience was approved at revision 1. A fresh opt-in only
      // applies to future campaigns, even before this job is authorized.
      const stale = await change(1, true);
      if (stale.status !== 409 || (await stale.json()).code !== "PT409") {
        throw Error("stale marketing choice");
      }
      const renewed = await change(2, true);
      const current = await renewed.json();
      if (!renewed.ok || current.enabled !== true || current.revision !== 3) {
        throw Error("new consent");
      }
      withdrawn = true;
    }
    if (mode === "send" && dropped && !unlinked &&
      String(input) === origin + "/rpc/assistant_private_claim") {
      const job = await res.clone().json();
      const recipient = Deno.env.get("FIXTURE_RECIPIENT");
      if (!recipient || !res.ok || job.chat !== 86 || !job.attempt) throw Error("unlink claim");
      const unlink = async () => {
        const result = await original(origin + "/rpc/assistant_unlink", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + recipient,
          },
          body: JSON.stringify({
            p_club: clubId,
            p_binding: "93000000-0000-4000-8000-000000000006",
          }),
        });
        if (!result.ok) throw Error("unlink unavailable");
        return result.json();
      };
      if (await unlink() !== true || await unlink() !== false) throw Error("unlink replay");
      unlinked = true;
    }
    return res;
  };
  const app = createCustomerRuntime({
    bot,
    token,
    origin,
    clubId,
    secret: "fixture",
    enabled: () => true,
    privateCampaignsEnabled: () => track,
  });
  if (mode === "send") {
    if (
      await app.dispatchPrivateOne(batch) !== "suppressed" || !withdrawn ||
      sends !== 0
    ) throw Error("opt-out failed");
    if (
      await app.dispatchPrivateOne(batch) !== "accepted" || Number(sends) !== 1
    ) throw Error("accepted receipt");
    if (
      await app.dispatchPrivateOne(batch) !== "unknown" || Number(sends) !== 2
    ) throw Error("timeout");
    if (
      await app.dispatchPrivateOne(batch) !== "failed" || Number(sends) !== 3
    ) throw Error("refused");
    const lost = await app.dispatchPrivateOne(batch).catch((e) => e.message);
    if (
      !dropped || lost !== "private campaign storage unavailable" ||
      Number(sends) !== 3
    ) throw Error("authorization loss");
    if (await app.dispatchPrivateOne(batch) !== "suppressed" || !unlinked ||
      Number(sends) !== 3) throw Error("unlinked recipient");
    const summary = async () => {
      const res = await original(origin + "/rpc/assistant_private_summary", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + actor,
        },
        body: JSON.stringify({ p_club: clubId, p_batch: batch }),
      });
      if (!res.ok) throw Error("summary unavailable");
      return res.json();
    };
    const reply = async (id: number, update: number) => {
      const chat = { type: "private", id };
      const response = await app.webhook(
        new Request("http://localhost", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
          body: JSON.stringify({
            update_id: update,
            message: {
              message_id: 702,
              date: Math.floor(Date.now() / 1000),
              text: "Không cần",
              chat,
              from: { id, is_bot: false, language_code: "vi" },
              reply_to_message: {
                message_id: 701,
                has_protected_content: true,
                chat,
                from: { id: 411, is_bot: true },
              },
            },
          }),
        }),
      );
      if (!response.ok) throw Error("private response failed");
    };
    const history = await original(origin + "/rpc/assistant_private_history", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + actor,
      },
      body: JSON.stringify({ p_club: clubId, p_batch: batch }),
    });
    const rows = await history.json();
    if (
      !history.ok || !Array.isArray(rows) || rows.map((row) =>
          row.state
        ).join() !== "suppressed,accepted,unknown,failed,sending,suppressed" ||
      new Set(rows.map((row) => row.attempt)).size !== 6 || rows.some((row) =>
        !row.attempt || row.chat || row.body || row.actor ||
        (row.state === "accepted"
          ? row.message_id !== 701
          : row.message_id !== null)
      )
    ) {
      throw Error("owner delivery history");
    }
    if (button !== "vp_like:" + rows[1].attempt) throw Error("missing approved reaction");
    const click = async (update: number, id = 82, parent = 701, sender = id, data = button) => {
      const response = await app.webhook(new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({
          update_id: update,
          callback_query: {
            id: String(update), data, chat_instance: "test",
            from: { id: sender, is_bot: false, language_code: "vi" },
            message: {
              chat: { type: "private", id }, message_id: parent, has_protected_content: true,
              from: { id: 411, is_bot: true }, date: Math.floor(Date.now()/1000),
            },
          },
        }),
      }));
      if (!response.ok) throw Error("reaction failed");
    };
    await click(820, 81);
    await click(821, 82, 700);
    await click(822, 82, 701, 81);
    await click(823, 82, 701, 82, "vp_like:" + rows[2].attempt);
    if (acks.length !== 3 || acks.some(a => a !== "Đã gửi hoặc hết hạn")) throw Error("wrong attribution");
    await reply(81, 810);
    await reply(83, 830);
    await reply(84, 840);
    await reply(85, 850);
    const before = await summary();
    if (
      before.total !== 6 || before.accepted !== 1 || before.responded !== 0 ||
      before.evidence.length !== 0
    ) {
      throw Error("unrelated response attributed");
    }
    await click(824);
    await click(824);
    if (acks[3] !== "Đã ghi nhận" || acks[4] !== "Đã gửi hoặc hết hạn" ||
        (await summary()).responded !== 1) throw Error("reaction receipt");
    const routedBefore = routed;
    track = false;
    await reply(82, 829);
    if (routed <= routedBefore || attribution.length !== 4) throw Error("tracking off interrupted support");
    track = true;
    await reply(82, 825);
    await reply(82, 825);
    if (attribution.join() !== "false,false,false,false,true,true") {
      throw Error("missing or unscoped direct text receipts");
    }
    const after = await summary();
    if (
      after.batch !== batch || after.total !== 6 || after.accepted !== 1 ||
      after.responded !== 1 || after.evidence.length !== 1 ||
      Number(sends) !== 3 || after.evidence[0] !== rows[1].attempt
    ) {
      throw Error("response duplicated");
    }
  } else if (
    mode !== "restart" || await app.dispatchPrivateOne(batch) !== "empty" ||
    sends !== 0
  ) throw Error("replay");
} finally {
  globalThis.fetch = original;
}
