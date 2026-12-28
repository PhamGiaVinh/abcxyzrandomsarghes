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
      const valid = name === "assistant_campaign_can_send" &&
        args.p_post === "p" && args.p_claim === "test" &&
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
