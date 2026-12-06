import { describe, expect, it, vi } from "vitest";
import { createOwnerDigestAiSource, type OwnerDigestAiInput } from "./ownerDigestAiSource";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A } from "./ownerDailyDigestFixtures";
import { parseOwnerDailyDigestArtifact } from "./ownerDailyDigestReadAdapter";

async function setup() {
  const report = parseOwnerDailyDigestArtifact(await ownerDailyDigestFixtureSource.getLatest({ clubId: OWNER_DIGEST_TEST_CLUB_A }));
  report.sourceSha256 = "a".repeat(64);
  const input: OwnerDigestAiInput = { report, locale: "vi", action: "read", requestId: "d1a10000-0000-4000-8000-000000000055", signal: new AbortController().signal };
  const source = { artifactId: report.digestId, clubId: report.clubId, businessDate: report.reportDate, generatedAt: report.generatedAt, contentSha256: report.sourceSha256 };
  const response = { version: "owner-digest-ai-state-v1", promptVersion: "owner-digest-ai-policy-v1", locale: "vi", status: "ready", source,
    finishedAt: "2026-12-07T01:00:00Z", humanReviewRequired: true,
    providerReceipt: { provider: "gemini", validation: "accepted", sourceSha256: report.sourceSha256, promptVersion: "owner-digest-ai-policy-v1", modelId: "test-pinned-model" },
    observations: [{ text: "Đăng ký 12", citations: [{ ...source, metricKey: "registrations", href: "#owner-digest-metric-registrations" }] }] };
  const invoke = vi.fn().mockResolvedValue({ data: response, error: null });
  return { input, response, invoke, query: createOwnerDigestAiSource({ functions: { invoke } }).query };
}
describe("owner AI client boundary", () => {
  it("accepts a known service-fee citation and rejects citations to unavailable values", async () => {
    const { input, response, query } = await setup();
    const citation = response.observations[0].citations[0];
    citation.metricKey = "service_fee_vnd"; citation.href = "#owner-digest-metric-service_fee_vnd";
    input.report.serviceFeeAmount = 0;
    expect((await query(input)).observations[0].citations).toEqual(["service_fee_vnd"]);
    input.report.serviceFeeAmount = null;
    await expect(query(input)).rejects.toThrow("DIGEST_AI_RESPONSE_MISMATCH");
  });
  it("sends exactly the source-bound intent, uses the current SDK transport, and projects plain display data", async () => {
    const { input, invoke, query } = await setup();
    expect(await query(input)).toMatchObject({ status: "ready", observations: [{ text: "Đăng ký 12", citations: ["registrations"] }] });
    expect(invoke).toHaveBeenCalledWith("owner-daily-digest-ai", { signal: input.signal, body: {
      version: "owner-digest-ai-request-v1", action: "read", requestId: input.requestId, clubId: input.report.clubId,
      artifactId: input.report.digestId, businessDate: input.report.reportDate, sourceSha256: input.report.sourceSha256, locale: "vi",
    } });
  });
  it.each(["clubId", "artifactId", "businessDate", "contentSha256", "generatedAt"])("rejects a response bound to another %s", async key => {
    const { input, response, query } = await setup();
    (response.source as Record<string, unknown>)[key] = "other";
    await expect(query(input)).rejects.toThrow("DIGEST_AI_RESPONSE_MISMATCH");
  });
  it("rejects mismatched locale, model policy and citation destination", async () => {
    for (const change of ["locale", "policy", "citation", "review"]) {
      const { input, response, query } = await setup();
      if (change === "locale") response.locale = "ko";
      if (change === "policy") response.promptVersion = "unapproved";
      if (change === "citation") response.observations[0].citations[0].href = "https://example.com";
      if (change === "review") response.humanReviewRequired = false;
      await expect(query(input)).rejects.toThrow("DIGEST_AI_RESPONSE_MISMATCH");
    }
  });
  it("preserves unavailable and source-less reports without an inference attempt", async () => {
    const { input, invoke, query } = await setup();
    input.report.sourceSha256 = null;
    await expect(query(input)).rejects.toThrow("DIGEST_AI_SOURCE_UNAVAILABLE");
    expect(invoke).not.toHaveBeenCalled();
  });
  it("keeps durable rate timing but never exposes raw SDK/upstream error bodies", async () => {
    const { input, invoke, query } = await setup();
    invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify({ error: "DIGEST_AI_RATE_LIMITED", retryAfterSeconds: 600, private: "never-display" }), { status: 429 }) } });
    await expect(query(input)).rejects.toMatchObject({ code: "DIGEST_AI_RATE_LIMITED", retryAfterSeconds: 600 });
    invoke.mockResolvedValueOnce({ data: null, error: { message: "private-provider-details" } });
    await expect(query(input)).rejects.toThrow("DIGEST_AI_UNAVAILABLE");
  });
  it("rejects late SDK results after cancellation", async () => {
    const { input, query } = await setup();
    const controller = new AbortController(); controller.abort(); input.signal = controller.signal;
    await expect(query(input)).rejects.toThrow("DIGEST_AI_CANCELLED");
  });
  it("returns an absent state without inventing observations or a model", async () => {
    const { input, invoke, response, query } = await setup();
    invoke.mockResolvedValue({ data: { ...response, status: "absent", observations: undefined, providerReceipt: undefined }, error: null });
    expect(await query(input)).toMatchObject({ status: "absent", modelId: null, observations: [] });
  });
});
