export type OwnerDigestMoneyState = "NONE" | "PROVISIONAL" | "CLOSED";
export type OwnerDigestFreshnessState = "FRESH" | "PARTIAL" | "STALE";

export type OwnerDailyDigestReport = {
  digestId: string;
  clubId: string;
  reportDate: string;
  generatedAt: string;
  sourceSha256?: string | null;
  moneyState: OwnerDigestMoneyState;
  freshnessState: OwnerDigestFreshnessState;
  registrations: number | null;
  attendance: number | null;
  entries: number | null;
  staffCount: number | null;
  rakeAmount: number | null;
  serviceFeeAmount?: number | null;
  fnbAmount: number | null;
  outstandingPayoutAmount: number | null;
  provisionalPayrollAmount: number | null;
  metricAvailability?: Record<string, { state: "AVAILABLE" | "UNAVAILABLE"; reasonCodes: string[] }>;
  sourceAsOf?: string;
  effectiveTimezone?: string;
  windowStartUtc?: string;
  windowEndUtc?: string;
  warningCodes: string[];
  actionCodes: string[];
};

export type OwnerDailyDigestReadInput = {
  clubId: string;
  reportDate?: string;
};

export interface OwnerDailyDigestReadSource {
  getLatest(input: OwnerDailyDigestReadInput): Promise<unknown | null>;
}

export class OwnerDailyDigestReadError extends Error {
  constructor(code: string) {
    super(code);
    this.name = "OwnerDailyDigestReadError";
  }
}

export async function loadOwnerDailyDigestReport(
  source: OwnerDailyDigestReadSource,
  input: OwnerDailyDigestReadInput,
): Promise<OwnerDailyDigestReport | null> {
  if (input.reportDate !== undefined) dateOnly(input.reportDate, "OWNER_DIGEST_DATE_MALFORMED");
  const artifact = await source.getLatest(input);
  if (artifact === null) return null;
  const report = parseOwnerDailyDigestArtifact(artifact);
  if (report.clubId !== input.clubId) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_CROSS_CLUB_RESPONSE");
  }
  if (input.reportDate && report.reportDate !== input.reportDate) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_REPORT_DATE_MISMATCH");
  }
  return report;
}

export function parseOwnerDailyDigestArtifact(value: unknown): OwnerDailyDigestReport {
  const artifact = asRecord(value, "OWNER_DIGEST_ARTIFACT_MALFORMED");
  if (artifact.artifact_type === "OWNER_DAILY_DIGEST" && artifact.schema_version === 3) return parseV3Artifact(artifact);
  if (artifact.artifact_type !== "OWNER_DAILY_DIGEST" || artifact.schema_version !== 1) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_SCHEMA_UNSUPPORTED");
  }
  const payload = asRecord(artifact.content_payload, "OWNER_DIGEST_PAYLOAD_MALFORMED");
  const metrics = asRecord(payload.metrics, "OWNER_DIGEST_METRICS_MALFORMED");
  const moneyState = enumValue(payload.money_state, ["NONE", "PROVISIONAL", "CLOSED"] as const);
  const freshnessState = enumValue(payload.freshness_state, ["FRESH", "PARTIAL", "STALE"] as const);

  return {
    digestId: uuid(artifact.artifact_id, "OWNER_DIGEST_ID_MALFORMED"),
    clubId: uuid(artifact.club_id, "OWNER_DIGEST_CLUB_ID_MALFORMED"),
    reportDate: dateOnly(payload.business_date, "OWNER_DIGEST_DATE_MALFORMED"),
    generatedAt: dateTime(artifact.generated_at, "OWNER_DIGEST_GENERATED_AT_MALFORMED"),
    sourceSha256: sourceHash(artifact.content_sha256),
    moneyState,
    freshnessState,
    registrations: nonNegativeInteger(metrics.registrations),
    attendance: nonNegativeInteger(metrics.attendance),
    entries: nonNegativeInteger(metrics.entries),
    staffCount: nonNegativeInteger(metrics.staff),
    rakeAmount: nonNegativeInteger(metrics.rake_retained_vnd),
    fnbAmount: signedInteger(metrics.fnb_net_revenue_vnd),
    outstandingPayoutAmount: nonNegativeInteger(metrics.pending_liabilities_vnd),
    provisionalPayrollAmount: nonNegativeInteger(metrics.payroll_provisional_vnd),
    warningCodes: codeList(payload.warning_codes),
    actionCodes: codeList(payload.action_codes),
  };
}

function parseV3Artifact(artifact: Record<string, unknown>): OwnerDailyDigestReport {
  const payload = asRecord(artifact.content_payload, "OWNER_DIGEST_PAYLOAD_MALFORMED");
  const metrics = asRecord(payload.metrics, "OWNER_DIGEST_METRICS_MALFORMED");
  const clubId = uuid(artifact.club_id, "OWNER_DIGEST_CLUB_ID_MALFORMED");
  if (payload.version !== "owner-digest-source-facts-v3" || payload.clubId !== clubId) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_SOURCE_MISMATCH");
  }
  const sourceSha256 = sourceHash(artifact.content_sha256);
  const sourceAsOf = dateTime(payload.sourceAsOf, "OWNER_DIGEST_AS_OF_MALFORMED");
  const generatedAt = dateTime(artifact.generated_at, "OWNER_DIGEST_GENERATED_AT_MALFORMED");
  const start = dateTime(payload.windowStartUtc, "OWNER_DIGEST_WINDOW_MALFORMED");
  const end = dateTime(payload.windowEndUtc, "OWNER_DIGEST_WINDOW_MALFORMED");
  if (!sourceSha256 || nonNegativeInteger(artifact.snapshot_version) < 1
    || Date.parse(generatedAt) < Date.parse(sourceAsOf) || Date.parse(end) <= Date.parse(start)
    || typeof payload.effectiveTimezone !== "string" || !payload.effectiveTimezone.length) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_SOURCE_MALFORMED");
  }
  try { new Intl.DateTimeFormat("en", { timeZone: payload.effectiveTimezone }); }
  catch { throw new OwnerDailyDigestReadError("OWNER_DIGEST_TIMEZONE_MALFORMED"); }
  const fields = {
    registrations: "registrations", attendance: "attendance", entries: "entries", staffCount: "staff",
    rakeAmount: "rake_retained_vnd", serviceFeeAmount: "service_fee_vnd", fnbAmount: "fnb_net_revenue_vnd",
    outstandingPayoutAmount: "pending_liabilities_vnd", provisionalPayrollAmount: "payroll_provisional_vnd",
  } as const;
  if (Object.keys(metrics).sort().join(",") !== Object.values(fields).sort().join(",")) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_METRICS_MALFORMED");
  }
  const values: Record<string, number | null> = {};
  const availability: NonNullable<OwnerDailyDigestReport["metricAvailability"]> = {};
  for (const [field, key] of Object.entries(fields)) {
    const metric = asRecord(metrics[key], "OWNER_DIGEST_METRICS_MALFORMED");
    const state = enumValue(metric.state, ["AVAILABLE", "UNAVAILABLE"] as const);
    const reasonCodes = codeList(metric.reasonCodes);
    if (state === "UNAVAILABLE") {
      if (metric.value !== null || reasonCodes.length === 0) throw new OwnerDailyDigestReadError("OWNER_DIGEST_AVAILABILITY_MALFORMED");
      values[field] = null;
    } else {
      if (reasonCodes.length) throw new OwnerDailyDigestReadError("OWNER_DIGEST_AVAILABILITY_MALFORMED");
      values[field] = key === "fnb_net_revenue_vnd" ? signedInteger(metric.value) : nonNegativeInteger(metric.value);
    }
    availability[key] = { state, reasonCodes };
  }
  return {
    digestId: uuid(artifact.artifact_id, "OWNER_DIGEST_ID_MALFORMED"), clubId,
    reportDate: dateOnly(payload.businessDate, "OWNER_DIGEST_DATE_MALFORMED"), generatedAt, sourceSha256,
    sourceAsOf, effectiveTimezone: payload.effectiveTimezone,
    windowStartUtc: start, windowEndUtc: end,
    moneyState: enumValue(payload.moneyState, ["PROVISIONAL"] as const),
    freshnessState: enumValue(payload.freshnessState, ["FRESH", "PARTIAL"] as const),
    registrations: values.registrations, attendance: values.attendance, entries: values.entries,
    staffCount: values.staffCount, rakeAmount: values.rakeAmount, serviceFeeAmount: values.serviceFeeAmount,
    fnbAmount: values.fnbAmount, outstandingPayoutAmount: values.outstandingPayoutAmount,
    provisionalPayrollAmount: values.provisionalPayrollAmount, metricAvailability: availability,
    warningCodes: ["MONEY_PROVISIONAL"], actionCodes: ["REVIEW_DAILY_CLOSE"],
  };
}

export const unavailableOwnerDailyDigestSource: OwnerDailyDigestReadSource = {
  async getLatest() {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_BOUNDARY_NOT_LIVE");
  },
};

function asRecord(value: unknown, code: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new OwnerDailyDigestReadError(code);
  }
  return value as Record<string, unknown>;
}

function sourceHash(value: unknown): string | null {
  // Existing legacy snapshots still display, but cannot authorize AI generation.
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/iu.test(value)) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_SOURCE_HASH_MALFORMED");
  }
  return value.toLowerCase();
}

function enumValue<const T extends readonly string[]>(value: unknown, allowed: T): T[number] {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_STATUS_MALFORMED");
  }
  return value as T[number];
}

function nonNegativeInteger(value: unknown): number {
  const amount = signedInteger(value);
  if (amount < 0) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_AMOUNT_MALFORMED");
  }
  return amount;
}

function signedInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_AMOUNT_MALFORMED");
  }
  return value;
}

function uuid(value: unknown, code: string): string {
  // Preserve the same PostgreSQL uuid contract as club scope loading. Legacy
  // club identifiers can be canonical in Postgres without RFC version bits.
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value)) {
    throw new OwnerDailyDigestReadError(code);
  }
  return value;
}

function dateOnly(value: unknown, code: string): string {
  if (!isOwnerDigestReportDate(value)) {
    throw new OwnerDailyDigestReadError(code);
  }
  return value;
}

export function isOwnerDigestReportDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value < "0001-01-01") return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function dateTime(value: unknown, code: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new OwnerDailyDigestReadError(code);
  }
  return value;
}

function codeList(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !/^[A-Z0-9_]+$/u.test(item))) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_CODES_MALFORMED");
  }
  return [...new Set(value)];
}
