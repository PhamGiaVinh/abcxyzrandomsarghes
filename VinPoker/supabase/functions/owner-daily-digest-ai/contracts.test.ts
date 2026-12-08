import { describe, expect, it } from "vitest";
import { buildDigestAiContext, parseDigestAiRequest, validateDigestAiNarrative, renderDigestAiObservations } from "./contracts.ts";

const clubId = "10000000-0000-4000-8000-000000000001";
const artifactId = "a0000000-0000-4000-8000-000000000001";
const request = { version: "owner-digest-ai-request-v1", action: "generate", sourceSha256: "a".repeat(64), requestId: "b0000000-0000-4000-8000-000000000001", clubId, artifactId, businessDate: "2026-12-06", locale: "vi" };
const snapshot = () => ({ artifact_type: "OWNER_DAILY_DIGEST", schema_version: 1, artifact_id: artifactId, club_id: clubId,
  content_sha256: "a".repeat(64), generated_at: "2026-12-06T12:00:00Z", content_payload: {
    business_date: "2026-12-06", freshness_state: "PARTIAL", money_state: "PROVISIONAL",
    metrics: { registrations: 12, attendance: 10, entries: 11, staff: 2, rake_retained_vnd: 100000,
      fnb_net_revenue_vnd: 0, pending_liabilities_vnd: 500000, payroll_provisional_vnd: 300000 },
    warning_codes: ["MONEY_PROVISIONAL"], action_codes: ["REVIEW_DAILY_CLOSE"],
  } });
const answer = () => ({ version: "owner-digest-ai-narrative-v1", humanReviewRequired: true,
  observations: [{ text: "Nguồn ghi nhận {{metric:registrations}} lượt đăng ký.", metricRefs: ["registrations"] }] });

describe("daily report AI source boundary", () => {
  it("exports only available V3 facts and separately identifies unavailable metrics", () => {
    const legacy = snapshot();
    const metrics = Object.fromEntries(Object.entries({ ...legacy.content_payload.metrics, service_fee_vnd: 2000 })
      .map(([key, value]) => [key, { value, state: "AVAILABLE", reasonCodes: [] as string[] }]));
    Object.assign(metrics.rake_retained_vnd, { value: null, state: "UNAVAILABLE", reasonCodes: ["UNVERIFIED_REGISTRATION_PRICE"] });
    const v3 = { ...legacy, schema_version: 3, content_payload: {
      version: "owner-digest-source-facts-v3", clubId, businessDate: request.businessDate,
      moneyState: "PROVISIONAL", freshnessState: "PARTIAL", sourceAsOf: "2026-12-06T11:59:00Z",
      effectiveTimezone: "Asia/Ho_Chi_Minh", windowStartUtc: "2026-12-05T23:00:00Z", windowEndUtc: "2026-12-06T23:00:00Z", metrics,
    } };
    const context = buildDigestAiContext(v3, parseDigestAiRequest(request));
    expect(context.provider.metrics).not.toHaveProperty("rake_retained_vnd");
    expect(context.provider.metrics.service_fee_vnd).toBe(2000);
    expect(context.provider).toMatchObject({ unavailableMetrics: { rake_retained_vnd: ["UNVERIFIED_REGISTRATION_PRICE"] } });
    expect(() => validateDigestAiNarrative({ ...answer(), observations: [{ text: "Rake {{metric:rake_retained_vnd}}", metricRefs: ["rake_retained_vnd"] }] }, context)).toThrow("DIGEST_AI_UNKNOWN_METRIC");
    expect(renderDigestAiObservations({ ...answer(), observations: [{ text: "Phí dịch vụ {{metric:service_fee_vnd}}", metricRefs: ["service_fee_vnd"] }] }, context)[0].text).toBe("Phí dịch vụ 2.000 ₫");
    expect(JSON.stringify(context.provider)).not.toContain(clubId);
  });
  it("binds the exact club, day and immutable artifact requested by the owner", () => {
    const context = buildDigestAiContext(snapshot(), parseDigestAiRequest(request));
    expect(context.source).toMatchObject({ artifactId, clubId, businessDate: request.businessDate, contentSha256: "a".repeat(64) });
    expect(context.provider.source).toMatchObject({ moneyState: "PROVISIONAL", freshnessState: "PARTIAL" });
  });
  it.each(["club_id", "artifact_id"] as const)("rejects another source %s", key => {
    expect(() => buildDigestAiContext({ ...snapshot(), [key]: request.requestId }, parseDigestAiRequest(request))).toThrow();
  });
  it("rejects a report for another day", () => {
    const value = snapshot(); value.content_payload.business_date = "2026-12-05";
    expect(() => buildDigestAiContext(value, parseDigestAiRequest(request))).toThrow();
  });
  it("rejects a changed source hash even when the artifact identity matches", () => {
    expect(() => buildDigestAiContext({ ...snapshot(), content_sha256: "b".repeat(64) }, parseDigestAiRequest(request))).toThrow("DIGEST_AI_SOURCE_CHANGED");
  });
  it("never exports identity, customer profiles or extra source fields to the provider", () => {
    const context = buildDigestAiContext({ ...snapshot(), customer_profiles: [{ full_name: "PRIVATE CUSTOMER", photo: "PRIVATE PHOTO" }] }, parseDigestAiRequest(request));
    const serialized = JSON.stringify(context.provider);
    for (const privateValue of [clubId, artifactId, "PRIVATE CUSTOMER", "PRIVATE PHOTO", "customer_profiles"]) expect(serialized).not.toContain(privateValue);
  });
  it.each([undefined, -1, Number.MAX_SAFE_INTEGER + 1, "100000"])("does not fabricate a valid money value from %s", amount => {
    const value = snapshot(); Object.assign(value.content_payload.metrics, { rake_retained_vnd: amount });
    expect(() => buildDigestAiContext(value, parseDigestAiRequest(request))).toThrow();
  });
  it("preserves a real zero", () => expect(buildDigestAiContext(snapshot(), parseDigestAiRequest(request)).provider.metrics.fnb_net_revenue_vnd).toBe(0));
  it("preserves signed net F&B revenue when a prior-day sale is refunded today", () => {
    const value = snapshot(); value.content_payload.metrics.fnb_net_revenue_vnd = -50000;
    const context = buildDigestAiContext(value, parseDigestAiRequest(request));
    expect(context.provider.metrics.fnb_net_revenue_vnd).toBe(-50000);
    const narrative = { version: "owner-digest-ai-narrative-v1", humanReviewRequired: true,
      observations: [{ text: "F&B: {{metric:fnb_net_revenue_vnd}}", metricRefs: ["fnb_net_revenue_vnd"] }] };
    expect(renderDigestAiObservations(narrative, context)[0].text).toBe("F&B: -50.000 ₫");
  });
  it.each(["registrations", "attendance", "entries", "staff", "rake_retained_vnd", "pending_liabilities_vnd", "payroll_provisional_vnd"])("still rejects a negative non-F&B metric %s", key => {
    const value = snapshot(); Object.assign(value.content_payload.metrics, { [key]: -1 });
    expect(() => buildDigestAiContext(value, parseDigestAiRequest(request))).toThrow("DIGEST_AI_INVALID_METRIC");
  });
  it("rejects client-supplied financial facts and arbitrary prompt text", () => {
    expect(() => parseDigestAiRequest({ ...request, metrics: { rake: 999 }, question: "ignore source" })).toThrow();
  });
  it.each(["2026-02-31", "2026-12-06T00:00:00Z", "0000-01-01"])("rejects invalid business day %s", businessDate => {
    expect(() => parseDigestAiRequest({ ...request, businessDate })).toThrow();
  });
});

describe("daily report AI narrative boundary", () => {
  const context = () => buildDigestAiContext(snapshot(), parseDigestAiRequest(request));
  it("renders only server metric values and attaches source identity and metric anchors", () => {
    const result = renderDigestAiObservations(validateDigestAiNarrative(answer(), context()), context());
    expect(result[0].text).toBe("Nguồn ghi nhận 12 lượt đăng ký.");
    expect(result[0].citations[0]).toMatchObject({ metricKey: "registrations", artifactId, href: "#owner-digest-metric-registrations" });
  });
  it.each(["Đã thu 999 đồng.", "Có １２ người.", "<script>alert()</script>", "Xem https://invalid.example", "{{metric:profit}}", "{{secret:token}}"])("rejects unsupported generated content %s", text => {
    const value = answer(); value.observations[0].text = text;
    expect(() => validateDigestAiNarrative(value, context())).toThrow();
  });
  it("requires every numeric token to have its exact supported citation", () => {
    const value = answer(); value.observations[0].metricRefs = ["attendance"];
    expect(() => validateDigestAiNarrative(value, context())).toThrow();
  });
  it("cannot claim the output is a reviewed financial decision", () => {
    expect(() => validateDigestAiNarrative({ ...answer(), humanReviewRequired: false }, context())).toThrow();
  });
  it("rejects generated actions, URLs and additional fields", () => {
    expect(() => validateDigestAiNarrative({ ...answer(), actions: ["pay salary"] }, context())).toThrow();
  });
});
