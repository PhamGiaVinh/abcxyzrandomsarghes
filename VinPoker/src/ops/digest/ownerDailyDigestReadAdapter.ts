import { digestV2 } from "./ownerDigestV2.ts";
import { digestSnapshotVector } from "../../../automation-platform/src/lib/digest-snapshot-vector.js";
export type OwnerDigestMoneyState = "NONE" | "PROVISIONAL" | "CLOSED";
export type OwnerDigestFreshnessState = "FRESH" | "PARTIAL" | "STALE";

export type OwnerDailyDigestReport = {
  snapshot?: { revision: number; timezone: string; asOf: string; start: string; endExclusive: string; serviceFee: number | null };
  digestId: string;
  clubId: string;
  reportDate: string;
  generatedAt: string;
  moneyState: OwnerDigestMoneyState;
  freshnessState: OwnerDigestFreshnessState;
  registrations: number;
  attendance: number;
  entries: number;
  staffCount: number;
  rakeAmount: number | null;
  fnbAmount: number | null;
  outstandingPayoutAmount: number | null;
  provisionalPayrollAmount: number | null;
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
  if (report.snapshot) {
    const raw = asRecord(artifact, "OWNER_DIGEST_ARTIFACT_MALFORMED");
    const bytes = new TextEncoder().encode(digestSnapshotVector(raw.content_payload));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const expected = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    if ([raw.source_data_hash, raw.input_hash, raw.output_hash, raw.content_sha256].some(hash => hash !== expected)) {
      throw new OwnerDailyDigestReadError("OWNER_DIGEST_CHECKSUM_MISMATCH");
    }
  }
  return report;
}

export function parseOwnerDailyDigestArtifact(value: unknown): OwnerDailyDigestReport {
  const artifact = asRecord(value, "OWNER_DIGEST_ARTIFACT_MALFORMED");
  if (artifact.schema_version === 2) {
    const parsed = digestV2.safeParse(artifact);
    if (!parsed.success) throw new OwnerDailyDigestReadError("OWNER_DIGEST_ARTIFACT_MALFORMED");
    const a = parsed.data, p = a.content_payload, m = p.metrics;
    return {
      digestId: a.artifact_id, clubId: a.club_id, reportDate: p.business_date, generatedAt: a.generated_at,
      snapshot: { revision: a.snapshot_version, timezone: p.effective_timezone, asOf: a.source_as_of,
        start: p.window_start_utc, endExclusive: p.window_end_utc,
        serviceFee: m.service_fee_paid_vnd.value },
      moneyState: p.money_state, freshnessState: p.freshness_state,
      registrations: m.registered_players.value, attendance: m.attendance_players.value,
      entries: m.entries_count.value, staffCount: m.staff_count.value,
      rakeAmount: m.rake_paid_vnd.value, fnbAmount: m.fnb_net_revenue_vnd.value,
      outstandingPayoutAmount: m.payout_outstanding_vnd.value,
      provisionalPayrollAmount: m.dealer_payroll_outstanding_vnd.value,
      warningCodes: p.warning_codes, actionCodes: p.action_codes,
    };
  }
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
    moneyState,
    freshnessState,
    registrations: nonNegativeInteger(metrics.registrations),
    attendance: nonNegativeInteger(metrics.attendance),
    entries: nonNegativeInteger(metrics.entries),
    staffCount: nonNegativeInteger(metrics.staff),
    rakeAmount: nonNegativeInteger(metrics.rake_retained_vnd),
    fnbAmount: nonNegativeInteger(metrics.fnb_net_revenue_vnd),
    outstandingPayoutAmount: nonNegativeInteger(metrics.pending_liabilities_vnd),
    provisionalPayrollAmount: nonNegativeInteger(metrics.payroll_provisional_vnd),
    warningCodes: codeList(payload.warning_codes),
    actionCodes: codeList(payload.action_codes),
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

function enumValue<const T extends readonly string[]>(value: unknown, allowed: T): T[number] {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_STATUS_MALFORMED");
  }
  return value as T[number];
}

function nonNegativeInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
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
