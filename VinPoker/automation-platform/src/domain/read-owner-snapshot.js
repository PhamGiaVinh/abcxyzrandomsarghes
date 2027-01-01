import { loadOwnerDailyDigestReport, isOwnerDigestReportDate, OwnerDailyDigestReadError } from "../../../src/ops/digest/ownerDailyDigestReadAdapter.ts";

// Local owner reporting integration. Keep the contracts distinct: the V1 web
// projection cannot represent missing V2 amounts or split service fees.
export async function readOwnerSnapshot(validator, source, input) {
  if (input.reportDate !== undefined && !isOwnerDigestReportDate(input.reportDate)) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_DATE_MALFORMED");
  }
  const artifact = await source.getLatest(input);
  if (artifact === null) return null;
  if (artifact?.schema_version === 1) {
    const report = await loadOwnerDailyDigestReport({ getLatest: async () => artifact }, input);
    return { schemaVersion: 1, report };
  }
  if (artifact?.schema_version !== 2) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_SCHEMA_UNSUPPORTED");
  }

  const report = structuredClone(artifact);
  validator.validateDigestArtifact(report);
  if (report.club_id !== input.clubId) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_CROSS_CLUB_RESPONSE");
  }
  if (input.reportDate !== undefined && report.content_payload.business_date !== input.reportDate) {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_REPORT_DATE_MISMATCH");
  }
  return { schemaVersion: 2, report };
}
