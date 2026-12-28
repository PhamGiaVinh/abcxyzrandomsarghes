import { openDemoOutbox } from "./demoOutbox.ts";
import type { ReplyJob } from "./webhook.ts";

Deno.test("reopening a demo outbox preserves first response and rejects recipient substitution", async () => {
  const file = await Deno.makeTempFile({ suffix: ".sqlite" });
  const job: ReplyJob = {
    key: "117:200",
    clubId: "alpha",
    chatId: 77,
    locale: "vi",
    text: "TEST",
    sources: [{ id: "schedule", version: 2 }],
    needsStaff: false,
    createdAt: 100,
  };
  const first = openDemoOutbox(file);
  try {
    await first.enqueueOnce(job);
  } finally {
    first.close();
  }
  const second = openDemoOutbox(file);
  try {
    await second.enqueueOnce({ ...job, createdAt: 101, text: "different" });
    for (const changed of [{ clubId: "beta" }, { chatId: 78 }]) {
      let refused = false;
      try {
        await second.enqueueOnce({ ...job, ...changed });
      } catch {
        refused = true;
      }
      if (!refused) throw Error("recipient changed");
    }
    const rows = second.pending("alpha");
    if (
      rows.length !== 1 || rows[0].text !== "TEST" ||
      second.pending("beta").length
    ) throw Error("replay changed original response");
  } finally {
    second.close();
    await Deno.remove(file);
  }
});
