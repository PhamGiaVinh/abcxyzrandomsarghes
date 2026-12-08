import { expect, it, vi } from "vitest";
import { createDigestAiHandler } from "./handler.ts";
import type { DigestAiProvider } from "./provider.ts";

const clubId = "10000000-0000-4000-8000-000000000001", artifactId = "a0000000-0000-4000-8000-000000000001";
const actorId = "c0000000-0000-4000-8000-000000000001", jobId = "d0000000-0000-4000-8000-000000000001", attemptId = "e0000000-0000-4000-8000-000000000001";
const intent = { version: "owner-digest-ai-request-v1", action: "generate", requestId: "b0000000-0000-4000-8000-000000000001",
  clubId, artifactId, businessDate: "2026-12-06", sourceSha256: "a".repeat(64), locale: "vi" };
const narrative = { version: "owner-digest-ai-narrative-v1" as const, humanReviewRequired: true as const,
  observations: [{ text: "Nguồn ghi nhận {{metric:registrations}} lượt đăng ký.", metricRefs: ["registrations" as const] }] };
const receipt = { provider: "gemini" as const, modelId: "test-pinned-model", promptVersion: "owner-digest-ai-policy-v1" as const,
  sourceSha256: intent.sourceSha256, validation: "accepted" as const, latencyMs: 10, inputTokens: 10, outputTokens: 20 };
const env = { supabaseUrl: "http://127.0.0.1:5620", supabaseAnonKey: "UNIT_ANON", supabaseServiceRoleKey: "UNIT_SERVER", geminiApiKey: "UNIT_PROVIDER", modelId: "test-pinned-model" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
function request(value: unknown = intent, auth: string | null = "Bearer UNIT_CALLER") {
  return new Request("http://127.0.0.1/owner-daily-digest-ai", { method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify(value) });
}
function harness() {
  const state = { status: "absent", beginStatus: "reserved", revoked: false, authActive: true, changedActor: false, lostAck: false,
    missingBackend: false, commitDenied: false, malformedState: false, rateLimited: false,
    canonical: null as unknown, canonicalDenied: false, canonicalMissing: false,
    providerError: null as Error | null, onGenerate: null as null | (() => void), onCommit: null as null | (() => void),
    row: { artifact_id: artifactId, club_id: clubId, business_date: intent.businessDate, generated_at: "2026-12-06T12:00:00Z", content_sha256: intent.sourceSha256,
      money_state: "PROVISIONAL", freshness_state: "PARTIAL", registrations: 12, attendance: 10, entries: 11, staff_count: 2,
      rake_retained_vnd: 100000, fnb_net_revenue_vnd: 0, pending_liabilities_vnd: 500000, payroll_provisional_vnd: 300000,
      warning_codes: ["MONEY_PROVISIONAL"], action_codes: ["REVIEW_DAILY_CLOSE"] } };
  const calls: { path: string; body: Record<string, unknown>; auth: string }[] = [];
  const payload = (status = state.status) => ({ ok: true, version: state.malformedState ? "invalid" : "owner-digest-ai-state-v1", status,
    artifactId, sourceSha256: intent.sourceSha256, locale: "vi", promptVersion: "owner-digest-ai-policy-v1", jobId, attemptId,
    leaseUntil: "2026-12-07T12:00:00Z", finishedAt: "2026-12-06T12:01:00Z", errorCode: status === "failed" ? "DIGEST_AI_PROVIDER_TIMEOUT" : null,
    narrative: status === "ready" ? narrative : null, providerReceipt: status === "ready" ? receipt : null });
  const fetchImpl: typeof fetch = async (input, options) => {
    const url = new URL(String(input)), path = url.pathname;
    const body = options?.body ? JSON.parse(String(options.body)) : {};
    calls.push({ path, body, auth: new Headers(options?.headers).get("Authorization") ?? "" });
    if (path === "/auth/v1/user") return state.authActive ? json({ id: state.changedActor ? jobId : actorId }) : json({}, 401);
    if (path.endsWith("/get_owner_daily_digest_v3")) {
      if (state.canonicalDenied) return json({}, 403);
      if (state.canonicalMissing) return json({ code: "PGRST202" }, 404);
      return json({ version: "owner-digest-read-v3", artifact: state.canonical, latestRun: null });
    }
    if (path === "/rest/v1/owner_daily_digest_reports") return json(state.revoked ? [] : [state.row]);
    if (path.endsWith("/get_owner_daily_digest_ai_v1")) return state.missingBackend ? json({}, 404) : json(payload());
    if (path.endsWith("/begin_owner_daily_digest_ai_v1")) {
      if (state.rateLimited) return json({ ok: false, error: "rate_limited", retryAfterSeconds: 600 });
      state.status = "running"; return json(payload(state.beginStatus));
    }
    if (path.endsWith("/finish_owner_daily_digest_ai_v1")) {
      if (state.commitDenied) return json({ ok: false, error: "actor_not_allowed" });
      state.status = body.p_error_code ? "failed" : "ready"; state.onCommit?.();
      if (state.lostAck && !body.p_error_code) { state.lostAck = false; throw new Error("UNIT_CONNECTION_LOST"); }
      return json(payload());
    }
    return json({}, 500);
  };
  const generate = vi.fn(async (_context: unknown) => {
    if (state.providerError) throw state.providerError;
    state.onGenerate?.(); return { narrative, receipt };
  });
  const provider: DigestAiProvider = { generate };
  const providerFactory = vi.fn(() => provider);
  const handler = createDigestAiHandler({ env, fetchImpl, providerFactory });
  const mutations = () => calls.filter(call => /\/(begin|finish)_owner_daily_digest_ai_v1$/.test(call.path));
  return { state, calls, payload, fetchImpl, generate, providerFactory, handler, mutations };
}
it("uses the exact authenticated V3 artifact and gives the provider no invented unknown value", async () => {
  const h = harness(), metrics = Object.fromEntries(Object.entries({
    registrations: 12, attendance: 10, entries: 11, staff: 2, rake_retained_vnd: 100000, service_fee_vnd: 2000,
    fnb_net_revenue_vnd: 0, pending_liabilities_vnd: 500000, payroll_provisional_vnd: 300000,
  }).map(([key, value]) => [key, { state: "AVAILABLE", value: value as number | null, reasonCodes: [] as string[] }]));
  metrics.rake_retained_vnd = { state: "UNAVAILABLE", value: null, reasonCodes: ["UNVERIFIED_REGISTRATION_PRICE"] };
  h.state.canonical = { artifact_type: "OWNER_DAILY_DIGEST", schema_version: 3, artifact_id: artifactId, club_id: clubId,
    generated_at: h.state.row.generated_at, content_sha256: intent.sourceSha256, content_payload: {
      version: "owner-digest-source-facts-v3", clubId, businessDate: intent.businessDate, moneyState: "PROVISIONAL", freshnessState: "PARTIAL",
      sourceAsOf: "2026-12-06T11:59:00Z", windowStartUtc: "2026-12-05T23:00:00Z", windowEndUtc: "2026-12-06T23:00:00Z",
      effectiveTimezone: "Asia/Ho_Chi_Minh", metrics,
    } };
  expect((await h.handler(request())).status).toBe(200);
  expect(h.generate.mock.calls[0][0]).toMatchObject({ provider: { metrics: { service_fee_vnd: 2000 }, unavailableMetrics: { rake_retained_vnd: ["UNVERIFIED_REGISTRATION_PRICE"] } } });
  expect(JSON.stringify(h.generate.mock.calls[0][0])).not.toContain('"rake_retained_vnd":100000');
  expect(h.calls.filter(x => x.path === "/rest/v1/owner_daily_digest_reports")).toHaveLength(0);
  for (const call of h.calls.filter(x => x.path.endsWith("/get_owner_daily_digest_v3"))) {
    expect(call.auth).toBe("Bearer UNIT_CALLER");
    expect(call.body).toEqual({ p_club_id: clubId, p_business_date: intent.businessDate, p_artifact_id: artifactId });
  }
});
it("does not fall back to legacy facts after canonical permission denial", async () => {
  const h = harness(); h.state.canonicalDenied = true;
  expect((await h.handler(request())).status).toBe(403);
  expect(h.calls.filter(x => x.path === "/rest/v1/owner_daily_digest_reports")).toHaveLength(0);
  expect(h.generate).not.toHaveBeenCalled();
});
it("supports the legacy artifact when the canonical RPC is genuinely absent", async () => {
  const h = harness(); h.state.canonicalMissing = true;
  expect((await h.handler(request())).status).toBe(200);
  expect(h.generate).toHaveBeenCalledOnce();
});
it("serves preflight and rejects other methods without backend calls", async () => {
  const h = harness(); expect((await h.handler(new Request("http://localhost", { method: "OPTIONS" }))).status).toBe(204);
  expect((await h.handler(new Request("http://localhost"))).status).toBe(405); expect(h.calls).toHaveLength(0);
});
it("requires genuine authentication rather than a caller-supplied actor", async () => {
  const h = harness(); expect((await h.handler(request(intent, null))).status).toBe(401);
  expect((await h.handler(request({ ...intent, actorId }))).status).toBe(400); expect(h.calls).toHaveLength(0);
});
it("bounds the request body before authentication or model work", async () => {
  const h = harness(); expect((await h.handler(request({ ...intent, padding: "x".repeat(5000) }))).status).toBe(400); expect(h.calls).toHaveLength(0);
});
it("reads absent state without starting a paid inference or reservation", async () => {
  const h = harness(), response = await h.handler(request({ ...intent, action: "read" }));
  expect(response.status).toBe(200); expect((await response.json()).status).toBe("absent");
  expect(h.mutations()).toHaveLength(0); expect(h.providerFactory).not.toHaveBeenCalled();
});
it.each(["ready", "running"])("returns existing %s without a second provider call", async status => {
  const h = harness(); h.state.status = status;
  const response = await h.handler(request()); expect(response.status).toBe(200);
  const body = await response.json(); expect(body.status).toBe(status);
  if (status === "ready") expect(body.observations[0].text).toBe("Nguồn ghi nhận 12 lượt đăng ký.");
  expect(h.providerFactory).not.toHaveBeenCalled(); expect(h.mutations()).toHaveLength(0);
});
it("generates once, commits with server identity and only then returns source-rendered observations", async () => {
  const h = harness(), response = await h.handler(request()); expect(response.status).toBe(200);
  const body = await response.json(); expect(body.status).toBe("ready"); expect(body.humanReviewRequired).toBe(true);
  expect(body.observations[0].citations[0].artifactId).toBe(artifactId); expect(h.generate).toHaveBeenCalledTimes(1);
  const finish = h.mutations().find(call => call.path.includes("finish"));
  expect(finish?.auth).toBe("Bearer UNIT_SERVER"); expect(finish?.body.p_actor_id).toBe(actorId);
});
it("does not infer when another request won the reservation race", async () => {
  const h = harness(); h.state.beginStatus = "running";
  expect((await h.handler(request())).status).toBe(200); expect(h.generate).not.toHaveBeenCalled();
});
it("preserves the durable retry delay instead of fabricating a successful report", async () => {
  const h = harness(); h.state.rateLimited = true; const response = await h.handler(request());
  expect(response.status).toBe(429); expect((await response.json()).retryAfterSeconds).toBe(600); expect(h.generate).not.toHaveBeenCalled();
});
it("fails closed when the storage migration is unavailable", async () => {
  const h = harness(); h.state.missingBackend = true;
  expect((await h.handler(request())).status).toBe(503); expect(h.providerFactory).not.toHaveBeenCalled();
});
it("rejects a changed source before reservation", async () => {
  const h = harness(); h.state.row.content_sha256 = "b".repeat(64);
  expect((await h.handler(request())).status).toBe(409); expect(h.mutations()).toHaveLength(0);
});
it("does not return another subject's cached state", async () => {
  const h = harness(); h.state.malformedState = true;
  expect((await h.handler(request())).status).toBe(502); expect(h.generate).not.toHaveBeenCalled();
});
it("rejects source reads outside the owner's current RLS scope", async () => {
  const h = harness(); h.state.revoked = true;
  expect((await h.handler(request())).status).toBe(403); expect(h.providerFactory).not.toHaveBeenCalled();
});
it("rechecks scope after inference and stores no successful result if it was revoked", async () => {
  const h = harness(); h.state.onGenerate = () => { h.state.revoked = true; };
  expect((await h.handler(request())).status).toBe(403);
  expect(h.mutations().filter(call => call.path.includes("finish") && call.body.p_narrative !== null)).toHaveLength(0);
  expect(h.state.status).toBe("failed");
});
it("does not return a result when the authenticated identity changed", async () => {
  const h = harness(); h.state.onGenerate = () => { h.state.changedActor = true; };
  expect((await h.handler(request())).status).toBe(401);
  expect(h.mutations().filter(call => call.path.includes("finish") && call.body.p_narrative !== null)).toHaveLength(0);
});
it("respects a DB final-commit denial after a row-lock wait", async () => {
  const h = harness(); h.state.commitDenied = true;
  const response = await h.handler(request()); expect(response.status).toBe(403); expect(await response.json()).not.toHaveProperty("observations");
});
it("recovers an unknown commit ACK by reading the saved result without another inference", async () => {
  const h = harness(); h.state.lostAck = true;
  expect((await h.handler(request())).status).toBe(503);
  const recovered = await h.handler(request({ ...intent, action: "read" }));
  expect(recovered.status).toBe(200); expect((await recovered.json()).status).toBe("ready"); expect(h.generate).toHaveBeenCalledTimes(1);
  expect(h.mutations().filter(call => call.path.includes("finish"))).toHaveLength(1);
});
it("rechecks current access before returning even an accepted commit", async () => {
  const h = harness(); h.state.onCommit = () => { h.state.revoked = true; };
  expect((await h.handler(request())).status).toBe(403); expect(h.state.status).toBe("ready");
});
it("records provider failure with a stable code and does not expose private upstream details", async () => {
  const h = harness(); h.state.providerError = new Error("PRIVATE_UPSTREAM_DETAIL");
  const response = await h.handler(request()); expect(response.status).toBe(503); expect(await response.text()).not.toContain("PRIVATE_UPSTREAM_DETAIL");
  expect(h.state.status).toBe("failed");
});
it("rejects an invalid provider result again before storage", async () => {
  const h = harness(); h.generate.mockResolvedValueOnce({ narrative: { ...narrative, observations: [{ text: "Đã thu 999 đồng.", metricRefs: ["registrations"] }] }, receipt });
  expect((await h.handler(request())).status).toBe(502);
  expect(h.mutations().filter(call => call.path.includes("finish") && call.body.p_narrative !== null)).toHaveLength(0);
});
it("stores only the safe provider receipt projection", async () => {
  const h = harness(); h.generate.mockResolvedValueOnce({ narrative, receipt: { ...receipt, internal: "PRIVATE_RECEIPT_FIELD" } } as { narrative: typeof narrative; receipt: typeof receipt });
  expect((await h.handler(request())).status).toBe(200);
  expect(JSON.stringify(h.mutations())).not.toContain("PRIVATE_RECEIPT_FIELD");
});
it("does not reserve when provider configuration is missing", async () => {
  const h = harness(), handler = createDigestAiHandler({ env: { ...env, geminiApiKey: "", modelId: "" }, fetchImpl: h.fetchImpl });
  expect((await handler(request())).status).toBe(503); expect(h.mutations()).toHaveLength(0);
});
it("can read an accepted result without a provider or commit key", async () => {
  const h = harness(); h.state.status = "ready";
  const handler = createDigestAiHandler({ env: { ...env, geminiApiKey: "", modelId: "", supabaseServiceRoleKey: "" }, fetchImpl: h.fetchImpl });
  expect((await handler(request({ ...intent, action: "read" }))).status).toBe(200); expect(h.mutations()).toHaveLength(0);
});
