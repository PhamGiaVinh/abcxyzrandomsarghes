import type { OwnerDailyDigestClubScopeSource } from "@/ops/digest/ownerDailyDigestClubScopeSource";
import type { OwnerDailyDigestReadSource } from "@/ops/digest/ownerDailyDigestReadAdapter";

export const OWNER_DIGEST_TEST_CLUB_A = "10000000-0000-4000-8000-000000000001";
export const OWNER_DIGEST_TEST_CLUB_B = "10000000-0000-4000-8000-000000000002";

const TEST_ARTIFACTS = new Map<string, unknown>([
  [OWNER_DIGEST_TEST_CLUB_A, artifact({
    artifactId: "a0000000-0000-4000-8000-000000000001",
    clubId: OWNER_DIGEST_TEST_CLUB_A,
    registrations: 12,
    attendance: 12,
    entries: 12,
    staff: 2,
    rake: 1_200_000,
    fnb: 300_000,
    payout: 3_000_000,
    payroll: 1_500_000,
  })],
  [OWNER_DIGEST_TEST_CLUB_B, artifact({
    artifactId: "b0000000-0000-4000-8000-000000000002",
    clubId: OWNER_DIGEST_TEST_CLUB_B,
    registrations: 5,
    attendance: 5,
    entries: 5,
    staff: 1,
    rake: 250_000,
    fnb: 125_000,
    payout: 500_000,
    payroll: 700_000,
  })],
]);

export const ownerDailyDigestFixtureSource: OwnerDailyDigestReadSource = {
  async getLatest({ clubId, reportDate }) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    if (reportDate !== undefined && reportDate !== "2026-08-10") return null;
    return TEST_ARTIFACTS.get(clubId) ?? null;
  },
};

export const ownerDailyDigestFixtureClubScopeSource: OwnerDailyDigestClubScopeSource = {
  async listClubs() {
    return [
      { id: OWNER_DIGEST_TEST_CLUB_A, name: "CLB thử nghiệm A" },
      { id: OWNER_DIGEST_TEST_CLUB_B, name: "CLB thử nghiệm B" },
    ];
  },
};

function artifact(input: {
  artifactId: string;
  clubId: string;
  registrations: number;
  attendance: number;
  entries: number;
  staff: number;
  rake: number;
  fnb: number;
  payout: number;
  payroll: number;
}) {
  return Object.freeze({
    artifact_id: input.artifactId,
    club_id: input.clubId,
    artifact_type: "OWNER_DAILY_DIGEST",
    schema_version: 1,
    generated_at: "2026-08-10T03:05:00.000Z",
    content_payload: Object.freeze({
      business_date: "2026-08-10",
      freshness_state: "FRESH",
      money_state: "PROVISIONAL",
      metrics: Object.freeze({
        registrations: input.registrations,
        attendance: input.attendance,
        entries: input.entries,
        staff: input.staff,
        rake_retained_vnd: input.rake,
        fnb_net_revenue_vnd: input.fnb,
        pending_liabilities_vnd: input.payout,
        payroll_provisional_vnd: input.payroll,
      }),
      warning_codes: Object.freeze(["MONEY_PROVISIONAL", "LIABILITY_PENDING"]),
      action_codes: Object.freeze(["REVIEW_DAILY_CLOSE", "REVIEW_PENDING_LIABILITIES"]),
    }),
  });
}

const hash = "68a4bd7114b17a80240228be9dce6c2c4d2ed634dad93e33d9a0c98f1537b1f0";
const calculation_version = "owner-daily-digest-v2.0.0";
const zero = {state:"AVAILABLE",value:0};
export const ownerDailyDigestV2Fixture = {
  artifact_id: OWNER_DIGEST_TEST_CLUB_B, club_id: OWNER_DIGEST_TEST_CLUB_A,
  artifact_type:"OWNER_DAILY_DIGEST", schema_version:2, snapshot_version:3,
  calculation_version, privacy_class:"NO_PII", sensitivity:"CLUB_CONFIDENTIAL",
  generation_mode:"DETERMINISTIC", approval_status:"NOT_REQUIRED",
  source_data_hash:hash, content_sha256:hash, input_hash:hash, output_hash:hash,
  generated_at:"2026-10-03T00:05:00Z", source_as_of:"2026-10-03T00:00:00Z",
  expires_at:"2026-10-04T00:05:00Z",
  content_payload:{
    business_date:"2026-10-02", calculation_version, effective_timezone:"Asia/Ho_Chi_Minh",
    window_start_utc:"2026-10-01T23:00:00Z",window_end_utc:"2026-10-02T23:00:00Z",
    freshness_state:"PARTIAL",money_state:"PROVISIONAL",warning_codes:[],action_codes:[],
    metrics:{
      registered_players:zero,attendance_players:zero,entries_count:zero,staff_count:zero,
      rake_paid_vnd:zero,service_fee_paid_vnd:{...zero,value:123},
      fnb_net_revenue_vnd:{...zero,value:-500},payout_outstanding_vnd:zero,
      dealer_payroll_outstanding_vnd:{state:"UNAVAILABLE",value:null},
    },
  },
};
