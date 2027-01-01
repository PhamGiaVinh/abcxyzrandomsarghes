import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync("supabase/functions/send-shift-reminders/index.ts", "utf8")
  .replace(/^import .*from "https:.*";$/m, "");
const script = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

async function invoke({ authorized = true, sent = false, recipients = 1 } = {}) {
  let handler!: (req: Request) => Promise<Response>;
  const rows: Record<string, unknown> = {
    dealer_shift_reminder_config: { enabled: true, pre_shift_minutes: 30, confirm_nudge_enabled: true, confirm_nudge_hours: 1 },
    dealer_shift_assignments: [{ id: "shift", dealer_id: "d", scheduled_start_at: "2030-01-01T03:37:00Z",
      dealer_shift_templates: [{ label: "PRIVATE_GUEST" }] }],
    dealer_shift_notifications: sent ? [{ assignment_id: "shift", channel: "push" }] : [],
    dealers: [{ id: "d", user_id: "recipient", telegram_user_id: 123 }],
  };
  const insert = vi.fn();
  const from = vi.fn((table: string) => {
    const query = { data: rows[table], select: () => query, eq: () => query, in: () => query,
      gte: () => query, lte: () => query, maybeSingle: () => query, insert };
    return query;
  });
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    return Response.json({ recipients });
  });
  runInNewContext(script, {
    createClient: () => ({ from }), fetch, Response,
    Deno: { env: { get: () => "LOCAL" }, serve: (fn: typeof handler) => { handler = fn; } },
  });
  const response = await handler(new Request("https://local.invalid", { method: "POST",
    headers: { Authorization: authorized ? "Bearer LOCAL" : "" } }));
  const payloads = (host: string) => fetch.mock.calls.filter(([url]) => new URL(url).hostname === host)
    .map(([, init]) => JSON.parse(String(init.body)));
  return { response, insert, from, pushes: payloads("onesignal.com"), telegram: payloads("api.telegram.org") };
}

describe("dealer shift reminder handler with isolated transports", () => {
  it("keeps the schedule in direct messages and only sends localized, fixed push copy", async () => {
    const { response, pushes, telegram, insert } = await invoke();
    expect(response.status).toBe(200);
    expect(pushes).toHaveLength(2);
    expect(telegram).toHaveLength(2);
    for (const message of telegram) expect(message.text).toMatch(/PRIVATE_GUEST.*10:37/);
    for (const push of pushes) {
      expect(JSON.stringify(push)).not.toMatch(/PRIVATE_GUEST|10:37|2030/);
      expect(push).toMatchObject({ headings: { en: "VBacker" }, url: "/dealer", include_external_user_ids: ["recipient"] });
      expect(Object.keys(push.contents).sort()).toEqual(["en", "ja", "ko", "th", "vi", "zh-Hans"]);
    }
    expect(pushes[0].contents.vi).toContain("sắp bắt đầu");
    expect(pushes[1].contents.vi).toContain("xác nhận");
    expect(insert).toHaveBeenCalledTimes(4);
  });

  it("skips previously delivered push independently of Telegram", async () => {
    const { pushes, telegram } = await invoke({ sent: true });
    expect(pushes).toHaveLength(0);
    expect(telegram).toHaveLength(2);
  });

  it("does not record a push when no device received it", async () => {
    const { insert, pushes } = await invoke({ recipients: 0 });
    expect(pushes).toHaveLength(2);
    expect(insert.mock.calls.map(([row]) => row.channel)).toEqual(["telegram", "telegram"]);
  });

  it("rejects unauthorized requests before querying or sending", async () => {
    const { response, from, pushes, telegram } = await invoke({ authorized: false });
    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
    expect([...pushes, ...telegram]).toEqual([]);
  });
});
