import { expect, it, vi } from "vitest";
import { buildDigestAiContext, parseDigestAiRequest } from "./contracts.ts";
import { createDigestAiProvider } from "./provider.ts";

const clubId = "10000000-0000-4000-8000-000000000001", artifactId = "a0000000-0000-4000-8000-000000000001";
const context = () => buildDigestAiContext({ artifact_type: "OWNER_DAILY_DIGEST", schema_version: 1, artifact_id: artifactId,
  club_id: clubId, content_sha256: "a".repeat(64), generated_at: "2026-12-06T12:00:00Z", content_payload: {
    business_date: "2026-12-06", money_state: "PROVISIONAL", freshness_state: "PARTIAL", warning_codes: [], action_codes: [],
    metrics: { registrations: 12, attendance: 10, entries: 11, staff: 2, rake_retained_vnd: 100000,
      fnb_net_revenue_vnd: 0, pending_liabilities_vnd: 500000, payroll_provisional_vnd: 300000 },
  } }, parseDigestAiRequest({ version: "owner-digest-ai-request-v1", action: "generate", sourceSha256: "a".repeat(64), requestId: "b0000000-0000-4000-8000-000000000001",
    clubId, artifactId, businessDate: "2026-12-06", locale: "vi" }));
const narrative = { version: "owner-digest-ai-narrative-v1", humanReviewRequired: true,
  observations: [{ text: "Nguồn ghi nhận {{metric:registrations}} lượt đăng ký.", metricRefs: ["registrations"] }] };
const payload = (value: unknown = narrative, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(value) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } });
it("requires a server key and explicitly pinned model", () => {
  expect(() => createDigestAiProvider({ apiKey: "", modelId: "test-pinned-model" })).toThrow("DIGEST_AI_PROVIDER_NOT_CONFIGURED");
  expect(() => createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "gemini-latest" })).toThrow("DIGEST_AI_PROVIDER_NOT_CONFIGURED");
});
it("sends only the allowlisted aggregate projection and accepts a grounded structured response", async () => {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload()), { status: 200 }));
  const provider = createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "test-pinned-model", fetchImpl: fetchImpl as typeof fetch });
  const result = await provider.generate(context());
  const [url, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/test-pinned-model:generateContent");
  const body = JSON.parse(String(options.body));
  for (const identity of [clubId, artifactId, "LOCAL_TEST_KEY"]) expect(String(options.body)).not.toContain(identity);
  expect(body.generationConfig.responseMimeType).toBe("application/json");
  expect(body.generationConfig.responseSchema).toBeDefined();
  expect(result.narrative).toEqual(narrative);
  expect(result.receipt).toMatchObject({ provider: "gemini", modelId: "test-pinned-model", validation: "accepted", inputTokens: 100, outputTokens: 20 });
});
it("rejects invented numeric claims from an otherwise successful provider response", async () => {
  const value = { ...narrative, observations: [{ text: "Đã thu 999 đồng.", metricRefs: ["registrations"] }] };
  const provider = createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "test-pinned-model", fetchImpl: async () => new Response(JSON.stringify(payload(value))) });
  await expect(provider.generate(context())).rejects.toThrow("DIGEST_AI_PROVIDER_RESPONSE_REJECTED");
});
it.each(["MAX_TOKENS", "SAFETY", "RECITATION"])("rejects an incomplete provider result marked %s", async finish => {
  const provider = createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "test-pinned-model", fetchImpl: async () => new Response(JSON.stringify(payload(narrative, finish))) });
  await expect(provider.generate(context())).rejects.toThrow("DIGEST_AI_PROVIDER_RESPONSE_REJECTED");
});
it.each([[429, "RATE_LIMITED"], [500, "UNAVAILABLE"]] as const)("classifies HTTP %s without returning upstream response content", async (status, code) => {
  const provider = createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "test-pinned-model", fetchImpl: async () => new Response("PRIVATE_UPSTREAM_DETAIL", { status }) });
  await expect(provider.generate(context())).rejects.toThrow(`DIGEST_AI_PROVIDER_${code}`);
});
it("bounds the inference wait and aborts the pending transport", async () => {
  const provider = createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "test-pinned-model", timeoutMs: 10,
    fetchImpl: (_, options) => new Promise((_, reject) => options?.signal?.addEventListener("abort", () => reject(options.signal?.reason))) });
  await expect(provider.generate(context())).rejects.toThrow("DIGEST_AI_PROVIDER_TIMEOUT");
});
it("does not start transport for a request already cancelled by the owner", async () => {
  const controller = new AbortController(); controller.abort(); const fetchImpl = vi.fn();
  const provider = createDigestAiProvider({ apiKey: "LOCAL_TEST_KEY", modelId: "test-pinned-model", fetchImpl });
  await expect(provider.generate(context(), controller.signal)).rejects.toThrow("DIGEST_AI_PROVIDER_CANCELLED");
  expect(fetchImpl).not.toHaveBeenCalled();
});
