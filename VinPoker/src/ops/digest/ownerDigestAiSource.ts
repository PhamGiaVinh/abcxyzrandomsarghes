import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";

export type OwnerDigestAiLocale = "vi" | "en" | "zh-CN" | "ko" | "ja" | "th";
export type OwnerDigestAiMetric = "registrations" | "attendance" | "entries" | "staff" | "rake_retained_vnd" | "service_fee_vnd" | "fnb_net_revenue_vnd" | "pending_liabilities_vnd" | "payroll_provisional_vnd";
export type OwnerDigestAiState = {
  status: "absent" | "running" | "ready" | "failed" | "retry_required";
  leaseUntil: string | null;
  finishedAt: string | null;
  modelId: string | null;
  observations: { text: string; citations: OwnerDigestAiMetric[] }[];
};
export type OwnerDigestAiInput = {
  report: OwnerDailyDigestReport; locale: OwnerDigestAiLocale;
  action: "read" | "generate"; requestId: string; signal: AbortSignal;
};
export interface OwnerDigestAiSource { query(input: OwnerDigestAiInput): Promise<OwnerDigestAiState> }
export interface OwnerDigestAiClient {
  functions: { invoke(name: string, options: { body: unknown; signal: AbortSignal }): PromiseLike<{ data: unknown; error: unknown }> };
}
export class OwnerDigestAiError extends Error {
  constructor(readonly code: string, readonly retryAfterSeconds?: number) { super(code); }
}
export function createOwnerDigestAiSource(client: OwnerDigestAiClient): OwnerDigestAiSource {
  return {
    async query(input) {
      if (!input.report.sourceSha256 || !/^[a-f0-9]{64}$/u.test(input.report.sourceSha256)) throw new OwnerDigestAiError("DIGEST_AI_SOURCE_UNAVAILABLE");
      const { data, error } = await client.functions.invoke("owner-daily-digest-ai", { signal: input.signal, body: {
        version: "owner-digest-ai-request-v1", action: input.action, requestId: input.requestId,
        clubId: input.report.clubId, artifactId: input.report.digestId, businessDate: input.report.reportDate,
        sourceSha256: input.report.sourceSha256, locale: input.locale,
      } });
      if (input.signal.aborted) throw new OwnerDigestAiError("DIGEST_AI_CANCELLED");
      if (error) {
        let body: unknown = null;
        const context = row(error).context;
        if (context instanceof Response) {
          try { body = await context.clone().json(); } catch { /* An unavailable Edge can return non-JSON. */ }
        }
        const failure = row(body), code = failure.error;
        const allowed = ["DIGEST_AI_UNAUTHENTICATED", "DIGEST_AI_FORBIDDEN", "DIGEST_AI_SOURCE_CHANGED", "DIGEST_AI_RATE_LIMITED", "DIGEST_AI_PROVIDER_RATE_LIMITED",
          "DIGEST_AI_PROVIDER_NOT_CONFIGURED", "DIGEST_AI_BACKEND_NOT_CONFIGURED", "DIGEST_AI_PROVIDER_TIMEOUT", "DIGEST_AI_PROVIDER_RESPONSE_REJECTED"];
        const retry = failure.retryAfterSeconds;
        throw new OwnerDigestAiError(typeof code === "string" && allowed.includes(code) ? code : "DIGEST_AI_UNAVAILABLE",
          typeof retry === "number" && Number.isInteger(retry) && retry >= 0 && retry <= 600 ? retry : undefined);
      }
      return parseState(data, input);
    },
  };
}
function row(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function reject(): never { throw new OwnerDigestAiError("DIGEST_AI_RESPONSE_MISMATCH"); }
function timestamp(value: unknown): string { return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : reject(); }
const metricKeys = new Set(["registrations", "attendance", "entries", "staff", "rake_retained_vnd", "service_fee_vnd", "fnb_net_revenue_vnd", "pending_liabilities_vnd", "payroll_provisional_vnd"]);
function parseState(value: unknown, { report, locale }: OwnerDigestAiInput): OwnerDigestAiState {
  const state = row(value), source = row(state.source);
  function matches(candidate: Record<string, unknown>) {
    return candidate.artifactId === report.digestId && candidate.clubId === report.clubId
      && candidate.businessDate === report.reportDate && candidate.generatedAt === report.generatedAt && candidate.contentSha256 === report.sourceSha256;
  }
  if (state.version !== "owner-digest-ai-state-v1" || state.promptVersion !== "owner-digest-ai-policy-v1"
    || state.locale !== locale || !matches(source) || !["absent", "running", "ready", "failed", "retry_required"].includes(String(state.status))) return reject();
  const result: OwnerDigestAiState = { status: state.status as OwnerDigestAiState["status"], leaseUntil: null, finishedAt: null, modelId: null, observations: [] };
  if (state.status === "running") result.leaseUntil = timestamp(state.leaseUntil);
  if (state.status === "failed" || state.status === "ready") result.finishedAt = timestamp(state.finishedAt);
  if (state.status !== "ready") return result;
  const receipt = row(state.providerReceipt);
  if (state.humanReviewRequired !== true || receipt.sourceSha256 !== report.sourceSha256 || receipt.promptVersion !== state.promptVersion
    || receipt.provider !== "gemini" || receipt.validation !== "accepted" || typeof receipt.modelId !== "string"
    || !/^[a-z0-9][a-z0-9._-]{2,100}$/u.test(receipt.modelId) || /latest/iu.test(receipt.modelId)
    || !Array.isArray(state.observations) || state.observations.length < 1 || state.observations.length > 6) return reject();
  result.modelId = receipt.modelId;
  result.observations = state.observations.map(value => {
    const observation = row(value);
    if (typeof observation.text !== "string" || !observation.text.trim() || observation.text.length > 1600
      || !Array.isArray(observation.citations) || observation.citations.length < 1 || observation.citations.length > 8) return reject();
    const citations = observation.citations.map(value => {
      const citation = row(value);
      const availableValues: Record<string, number | null | undefined> = {
        registrations: report.registrations, attendance: report.attendance, entries: report.entries, staff: report.staffCount,
        rake_retained_vnd: report.rakeAmount, service_fee_vnd: report.serviceFeeAmount, fnb_net_revenue_vnd: report.fnbAmount,
        pending_liabilities_vnd: report.outstandingPayoutAmount, payroll_provisional_vnd: report.provisionalPayrollAmount,
      };
      if (!matches(citation) || typeof citation.metricKey !== "string" || !metricKeys.has(citation.metricKey)
        || typeof availableValues[citation.metricKey] !== "number"
        || report.metricAvailability?.[citation.metricKey]?.state === "UNAVAILABLE"
        || citation.href !== `#owner-digest-metric-${citation.metricKey}`) return reject();
      return citation.metricKey as OwnerDigestAiMetric;
    });
    if (new Set(citations).size !== citations.length) return reject();
    // Plain React text only; links are constructed locally from allowlisted metric keys.
    return { text: observation.text, citations };
  });
  return result;
}
