export const DIGEST_AI_REQUEST_VERSION = "owner-digest-ai-request-v1" as const;
export const DIGEST_AI_NARRATIVE_VERSION = "owner-digest-ai-narrative-v1" as const;
export const DIGEST_AI_PROMPT_VERSION = "owner-digest-ai-policy-v1" as const;
export const DIGEST_AI_METRICS = ["registrations", "attendance", "entries", "staff", "rake_retained_vnd",
  "fnb_net_revenue_vnd", "pending_liabilities_vnd", "payroll_provisional_vnd"] as const;
export type DigestAiMetricKey = typeof DIGEST_AI_METRICS[number];
export const DIGEST_AI_V3_METRICS = [...DIGEST_AI_METRICS, "service_fee_vnd"] as const;
export type DigestAiSourceMetricKey = typeof DIGEST_AI_V3_METRICS[number];
export type DigestAiLocale = "vi" | "en" | "zh-CN" | "ko" | "ja" | "th";
export interface DigestAiRequest {
  version: typeof DIGEST_AI_REQUEST_VERSION;
  requestId: string;
  action: "read" | "generate";
  clubId: string;
  artifactId: string;
  businessDate: string;
  sourceSha256: string;
  locale: DigestAiLocale;
}
export interface DigestAiContext {
  source: { artifactId: string; clubId: string; businessDate: string; generatedAt: string; contentSha256: string };
  locale: DigestAiLocale;
  provider: {
    source: { businessDate: string; generatedAt: string; moneyState: "NONE" | "PROVISIONAL" | "CLOSED"; freshnessState: "FRESH" | "PARTIAL" | "STALE" };
    metrics: Partial<Record<DigestAiSourceMetricKey, number>>;
    unavailableMetrics?: Partial<Record<DigestAiSourceMetricKey, string[]>>;
    sourceWindow?: { sourceAsOf: string; startUtc: string; endUtc: string; timezone: string };
    warningCodes: string[];
    actionCodes: string[];
  };
}
export interface DigestAiNarrative {
  version: typeof DIGEST_AI_NARRATIVE_VERSION;
  humanReviewRequired: true;
  observations: { text: string; metricRefs: DigestAiSourceMetricKey[] }[];
}
export class DigestAiContractError extends Error {
  constructor(code: string) { super(code); this.name = "DigestAiContractError"; }
}
const invalid = (code: string): never => { throw new DigestAiContractError(code); };
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : invalid("DIGEST_AI_INVALID_OBJECT");
}
function exactKeys(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).sort().join(",") !== [...keys].sort().join(",")) invalid("DIGEST_AI_UNEXPECTED_FIELDS");
}
function uuid(value: unknown): string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase() : invalid("DIGEST_AI_INVALID_ID");
}
function date(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return invalid("DIGEST_AI_INVALID_DATE");
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? value : invalid("DIGEST_AI_INVALID_DATE");
}
function enumValue<const T extends readonly string[]>(value: unknown, options: T): T[number] {
  return typeof value === "string" && options.includes(value) ? value : invalid("DIGEST_AI_INVALID_ENUM");
}
function codes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 32 || value.some(item => typeof item !== "string" || !/^[A-Z0-9_]{1,100}$/.test(item))) return invalid("DIGEST_AI_INVALID_CODES");
  return [...new Set(value)] as string[];
}
export function parseDigestAiRequest(value: unknown): DigestAiRequest {
  const row = record(value);
  exactKeys(row, ["version", "requestId", "action", "clubId", "artifactId", "businessDate", "sourceSha256", "locale"]);
  if (row.version !== DIGEST_AI_REQUEST_VERSION) return invalid("DIGEST_AI_INVALID_VERSION");
  if (typeof row.sourceSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(row.sourceSha256)) return invalid("DIGEST_AI_INVALID_SOURCE_HASH");
  return { version: DIGEST_AI_REQUEST_VERSION, requestId: uuid(row.requestId), clubId: uuid(row.clubId),
    artifactId: uuid(row.artifactId), businessDate: date(row.businessDate),
    action: enumValue(row.action, ["read", "generate"] as const), sourceSha256: row.sourceSha256.toLowerCase(),
    locale: enumValue(row.locale, ["vi", "en", "zh-CN", "ko", "ja", "th"] as const) };
}
// Only the authorized server artifact enters here, never request-supplied facts.
export function buildDigestAiContext(value: unknown, request: DigestAiRequest): DigestAiContext {
  const artifact = record(value), payload = record(artifact.content_payload), rawMetrics = record(payload.metrics);
  const v3 = artifact.schema_version === 3;
  if (artifact.artifact_type !== "OWNER_DAILY_DIGEST" || (!v3 && artifact.schema_version !== 1)) return invalid("DIGEST_AI_INVALID_SNAPSHOT");
  const artifactId = uuid(artifact.artifact_id), clubId = uuid(artifact.club_id), businessDate = date(v3 ? payload.businessDate : payload.business_date);
  if (v3 && (payload.version !== "owner-digest-source-facts-v3" || payload.clubId !== clubId)) return invalid("DIGEST_AI_SOURCE_CHANGED");
  if (artifactId !== request.artifactId || clubId !== request.clubId || businessDate !== request.businessDate) return invalid("DIGEST_AI_SOURCE_CHANGED");
  if (typeof artifact.content_sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(artifact.content_sha256)) return invalid("DIGEST_AI_INVALID_SOURCE_HASH");
  if (artifact.content_sha256.toLowerCase() !== request.sourceSha256) return invalid("DIGEST_AI_SOURCE_CHANGED");
  if (typeof artifact.generated_at !== "string" || !Number.isFinite(Date.parse(artifact.generated_at))) return invalid("DIGEST_AI_INVALID_GENERATED_AT");
  const keys = v3 ? DIGEST_AI_V3_METRICS : DIGEST_AI_METRICS;
  const metrics: Partial<Record<DigestAiSourceMetricKey, number>> = {};
  const unavailableMetrics: Partial<Record<DigestAiSourceMetricKey, string[]>> = {};
  if (v3 && Object.keys(rawMetrics).sort().join(",") !== [...keys].sort().join(",")) return invalid("DIGEST_AI_INVALID_METRIC");
  for (const key of keys) {
    let amount = rawMetrics[key];
    if (v3) {
      const metric = record(amount), reasons = codes(metric.reasonCodes);
      if (metric.state === "UNAVAILABLE") {
        if (metric.value !== null || reasons.length === 0) return invalid("DIGEST_AI_INVALID_METRIC");
        unavailableMetrics[key] = reasons;
        continue;
      }
      if (metric.state !== "AVAILABLE" || reasons.length) return invalid("DIGEST_AI_INVALID_METRIC");
      amount = metric.value;
    }
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || (key !== "fnb_net_revenue_vnd" && amount < 0)) return invalid("DIGEST_AI_INVALID_METRIC");
    metrics[key] = amount;
  }
  let sourceWindow: DigestAiContext["provider"]["sourceWindow"];
  if (v3) {
    for (const key of ["sourceAsOf", "windowStartUtc", "windowEndUtc"]) {
      if (typeof payload[key] !== "string" || !Number.isFinite(Date.parse(payload[key] as string))) return invalid("DIGEST_AI_INVALID_SNAPSHOT");
    }
    if (Date.parse(payload.sourceAsOf as string) > Date.parse(artifact.generated_at)
      || Date.parse(payload.windowStartUtc as string) >= Date.parse(payload.windowEndUtc as string)
      || typeof payload.effectiveTimezone !== "string") return invalid("DIGEST_AI_INVALID_SNAPSHOT");
    try { new Intl.DateTimeFormat("en", { timeZone: payload.effectiveTimezone }); }
    catch { return invalid("DIGEST_AI_INVALID_SNAPSHOT"); }
    sourceWindow = { sourceAsOf: payload.sourceAsOf as string, startUtc: payload.windowStartUtc as string,
      endUtc: payload.windowEndUtc as string, timezone: payload.effectiveTimezone };
  }
  return {
    source: { artifactId, clubId, businessDate, generatedAt: artifact.generated_at, contentSha256: artifact.content_sha256.toLowerCase() },
    locale: request.locale,
    provider: {
      source: { businessDate, generatedAt: artifact.generated_at,
        moneyState: v3 ? enumValue(payload.moneyState, ["PROVISIONAL"] as const) : enumValue(payload.money_state, ["NONE", "PROVISIONAL", "CLOSED"] as const),
        freshnessState: v3 ? enumValue(payload.freshnessState, ["FRESH", "PARTIAL"] as const) : enumValue(payload.freshness_state, ["FRESH", "PARTIAL", "STALE"] as const) },
      metrics, ...(v3 ? { unavailableMetrics, sourceWindow } : {}),
      warningCodes: v3 ? ["MONEY_PROVISIONAL"] : codes(payload.warning_codes), actionCodes: v3 ? ["REVIEW_DAILY_CLOSE"] : codes(payload.action_codes),
    },
  };
}
export function validateDigestAiNarrative(value: unknown, context: DigestAiContext): DigestAiNarrative {
  const row = record(value);
  exactKeys(row, ["version", "humanReviewRequired", "observations"]);
  if (row.version !== DIGEST_AI_NARRATIVE_VERSION || row.humanReviewRequired !== true) return invalid("DIGEST_AI_INVALID_NARRATIVE");
  if (!Array.isArray(row.observations) || row.observations.length < 1 || row.observations.length > 6) return invalid("DIGEST_AI_INVALID_OBSERVATIONS");
  const observations = row.observations.map(value => {
    const observation = record(value);
    exactKeys(observation, ["text", "metricRefs"]);
    if (typeof observation.text !== "string" || observation.text.trim().length < 1 || observation.text.length > 700) return invalid("DIGEST_AI_INVALID_TEXT");
    const text = observation.text.trim(), tokens: string[] = [];
    const prose = text.replace(/\{\{metric:([a-z_]+)\}\}/g, (_, key: string) => { tokens.push(key); return ""; });
    const unsupportedControl = [...prose].some(character => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127 || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
    });
    if (unsupportedControl || /\p{N}|[<>]|https?:\/\/|www\.|\{\{|\}\}/u.test(prose)) return invalid("DIGEST_AI_UNSUPPORTED_TEXT");
    if (!tokens.length || tokens.some(key => !Object.hasOwn(context.provider.metrics, key))) return invalid("DIGEST_AI_UNKNOWN_METRIC");
    if (!Array.isArray(observation.metricRefs) || observation.metricRefs.length > 8
      || observation.metricRefs.some(key => typeof key !== "string")
      || new Set(observation.metricRefs).size !== observation.metricRefs.length
      || [...new Set(tokens)].sort().join(",") !== [...observation.metricRefs].sort().join(",")) return invalid("DIGEST_AI_CITATION_MISMATCH");
    return { text, metricRefs: observation.metricRefs as DigestAiSourceMetricKey[] };
  });
  return { version: DIGEST_AI_NARRATIVE_VERSION, humanReviewRequired: true, observations };
}
export function renderDigestAiObservations(narrative: DigestAiNarrative, context: DigestAiContext) {
  // Revalidate persisted/provider content before replacing tokens with source values.
  return validateDigestAiNarrative(narrative, context).observations.map(observation => ({
    text: observation.text.replace(/\{\{metric:([a-z_]+)\}\}/g, (_, key: DigestAiSourceMetricKey) =>
      new Intl.NumberFormat(context.locale).format(context.provider.metrics[key]!) + (key.endsWith("_vnd") ? " ₫" : "")),
    citations: observation.metricRefs.map(metricKey => ({ ...context.source, metricKey, href: `#owner-digest-metric-${metricKey}` })),
  }));
}
