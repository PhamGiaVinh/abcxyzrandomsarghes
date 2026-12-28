import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OwnerDailyDigestView } from "./OwnerDailyDigestView";
import { loadOwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A, OWNER_DIGEST_TEST_CLUB_B } from "./ownerDailyDigestFixtures";

afterEach(cleanup);
it("shows snapshot warnings and requested reviews, including an unfamiliar server code", async () => {
  const report = await loadOwnerDailyDigestReport(ownerDailyDigestFixtureSource, { clubId: OWNER_DIGEST_TEST_CLUB_A });
  if (!report) throw new Error("missing fixture");
  render(<OwnerDailyDigestView clubName="TEST" refreshing={false} onRefresh={() => {}}
    state={{ kind: "ready", report: { ...report, warningCodes: ["FNB_SOURCE_UNAVAILABLE", "NEW_SOURCE_WARNING"], actionCodes: ["REVIEW_FNB_CONFIGURATION"] } }} />);
  expect(screen.getByRole("link", { name: "Đối chiếu tài chính ngày này" })).toHaveAttribute("href",
    `/club/admin/finance?club=${report.clubId}&from=${report.reportDate}&to=${report.reportDate}`);
  expect(screen.getByText("Chưa xác minh được nguồn doanh thu F&B.")).toBeInTheDocument();
  expect(screen.getByText("Kiểm tra cấu hình và nguồn dữ liệu F&B.")).toBeInTheDocument();
  expect(screen.getByText(/NEW_SOURCE_WARNING/)).toBeInTheDocument();
});
it("renders no warning section when the snapshot has no notices", async () => {
  const report = await loadOwnerDailyDigestReport(ownerDailyDigestFixtureSource, { clubId: OWNER_DIGEST_TEST_CLUB_A });
  if (!report) throw new Error("missing fixture");
  render(<OwnerDailyDigestView clubName="TEST" refreshing={false} onRefresh={() => {}}
    state={{ kind: "ready", report: { ...report, warningCodes: [], actionCodes: [] } }} />);
  expect(screen.queryByRole("region", { name: "Lưu ý trong báo cáo" })).toBeNull();
});

const hash = "a".repeat(64);
const calculation_version = "owner-daily-digest-v2.0.0";
const zero = {state:"AVAILABLE",value:0};
const v2 = {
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
it("renders V2 without merging fees, losing negative F&B or inventing payroll",async()=>{
  const report=await loadOwnerDailyDigestReport({getLatest:async()=>v2},{clubId:v2.club_id});
  if(!report) throw Error("missing V2");
  render(<OwnerDailyDigestView clubName="TEST" refreshing={false} onRefresh={()=>{}}
    state={{kind:"ready",report}}/>);
  for(const text of [/V2 · Bản 3/,"Phí dịch vụ","123 ₫","-500 ₫","Chưa có dữ liệu"])
    expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.getAllByText("0 ₫")).toHaveLength(2);
});
it("preserves club and day scope and rejects inconsistent V2 sources",async()=>{
  const read=(value:unknown)=>loadOwnerDailyDigestReport({getLatest:async()=>value},
    {clubId:v2.club_id,reportDate:"2026-10-02"});
  await expect(read({...v2,club_id:OWNER_DIGEST_TEST_CLUB_B})).rejects.toThrow("CROSS_CLUB");
  await expect(loadOwnerDailyDigestReport({getLatest:async()=>v2},
    {clubId:v2.club_id,reportDate:"2026-10-03"})).rejects.toThrow("DATE_MISMATCH");
  for(const change of [{effective_timezone:"UTC"},{calculation_version:"owner-daily-digest-v2.1.0"},
    {metrics:{...v2.content_payload.metrics,rake_paid_vnd:{state:"UNAVAILABLE",value:0}}},
    {metrics:{...v2.content_payload.metrics,payout_outstanding_vnd:{...zero,value:-1}}}])
    await expect(read({...v2,content_payload:{...v2.content_payload,...change}})).rejects.toThrow("MALFORMED");
});
