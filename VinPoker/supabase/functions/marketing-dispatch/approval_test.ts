import { canDeliver } from "./approval.ts";

Deno.test("automated dispatch verifies exact target and payload without passing secrets", async () => {
  const post = {
    source_kind: "auto_event",
    claimed_at: "test",
    id: "p",
    club_id: "a",
    body: "body",
    channels: ["telegram"],
    private_field: "exclude",
  };
  let n = 0;
  const admin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      n++;
      const valid = name === "assistant_campaign_begin_send" &&
        args.p_followup === false && args.p_post === "p" && args.p_claim === "test" &&
        args.p_channel === "telegram" && args.p_target === "A" &&
        JSON.stringify(args.p_content) ===
          JSON.stringify({
            body: "body",
            club_id: "a",
            channels: ["telegram"],
          });
      return { data: valid, error: null };
    },
  };
  if (
    !await canDeliver(admin, post, "telegram", "A") ||
    await canDeliver(admin, post, "telegram", "B") ||
    await canDeliver(admin, { ...post, body: "changed" }, "telegram", "A") ||
    n !== 3
  ) throw Error("binding");
  if (
    await canDeliver(
      {
        rpc: async () => {
          throw Error();
        },
      },
      post,
      "facebook",
      "A",
    ) ||
    await canDeliver(
      { rpc: async () => ({ data: true, error: "failed" }) },
      post,
      "telegram",
      "A",
    ) ||
    await canDeliver(admin, { ...post, source_kind: null }, "telegram", "A") ||
    !await canDeliver(
      admin,
      { ...post, source_kind: "manual" },
      "telegram",
      "A",
    ) || n !== 3
  ) throw Error("fallback");
});

import { sendTelegram, sendTelegramPhoto, sendTelegramMediaGroup } from "./adapters/telegram.ts";
import { sendFacebook } from "./adapters/facebook.ts";

Deno.test("one automated attempt per adapter even on ambiguous transport results", async () => {
  const original = globalThis.fetch;
  try {
    for (const send of [
      () => sendTelegram("fixture","a","test",true),
      () => sendTelegramPhoto("fixture","a","photo","caption",true),
      () => sendTelegramMediaGroup("fixture","a",["one","two"],"caption",true),
      () => sendFacebook("fixture","a","text",null,true),
    ]) {
      for (const failure of ["timeout","server","missing"]) {
        let calls = 0, protectedRequest = false;
        globalThis.fetch = async (_, init) => {
          calls++;
          protectedRequest = !!init && "redirect" in init && init.redirect === "error";
          if (failure === "timeout") throw Error("connection lost");
          return Response.json({}, { status: failure === "server" ? 503 : 200 });
        };
        const result = await send();
        if (!protectedRequest || result.ok || calls !== 1) throw Error(failure);
      }
    }
    globalThis.fetch = async () => Response.json({ok:true,result:{message_id:42}});
    if ((await sendTelegram("fixture","a","test",true)).externalId !== "42") throw Error("receipt");
    globalThis.fetch = async () => Response.json({id:"post"});
    if ((await sendFacebook("fixture","a","test",null,true)).externalId !== "post") throw Error("page receipt");
  } finally {
    globalThis.fetch = original;
  }
});
