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
let sends = 0, withdrawn = false;
bot.api.config.use((_prev, method, payload) => {
  sends++;
  if (
    method !== "sendMessage" || !("chat_id" in payload) ||
    payload.chat_id !== 82 ||
    !("text" in payload) || payload.text !== "final" ||
    !("protect_content" in payload) || !payload.protect_content || !withdrawn
  ) throw Error("wrong recipient or body");
  return Promise.resolve({
    ok: true,
    result: { chat: { type: "private", id: 82 }, message_id: 701 },
  }) as never;
});
const original = globalThis.fetch;
try {
  globalThis.fetch = async (input, init) => {
    const res = await original(input, init);
    if (
      String(input) === origin + "/rpc/assistant_private_claim" &&
      mode === "send" && !withdrawn
    ) {
      const job = await res.clone().json();
      if (!res.ok || job.chat !== 81 || !job.attempt) {
        throw Error("first claim");
      }
      const choice = await original(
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
            p_expected: 1,
            p_enabled: false,
          }),
        },
      );
      const state = await choice.json();
      if (!choice.ok || state.enabled !== false || state.revision !== 2) {
        throw Error("withdrawal");
      }
      withdrawn = true;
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
    privateCampaignsEnabled: () => true,
  });
  if (mode === "send") {
    if (
      await app.dispatchPrivateOne(batch) !== "suppressed" || !withdrawn ||
      sends !== 0
    ) throw Error("opt-out failed");
    if (
      await app.dispatchPrivateOne(batch) !== "accepted" || Number(sends) !== 1
    ) throw Error("accepted receipt");
  } else if (
    mode !== "restart" || await app.dispatchPrivateOne(batch) !== "empty" ||
    sends !== 0
  ) throw Error("replay");
} finally {
  globalThis.fetch = original;
}
