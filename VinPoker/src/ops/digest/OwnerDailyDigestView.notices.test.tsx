import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OwnerDailyDigestView } from "./OwnerDailyDigestView";
import { loadOwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";
import { ownerDailyDigestV2Fixture as v2, ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A, OWNER_DIGEST_TEST_CLUB_B } from "./ownerDailyDigestFixtures";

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
  expect(screen.queryByText("Thưởng đã chốt, chưa chi")).toBeNull();
});

it("renders V2 without merging fees, losing negative F&B or inventing payroll",async()=>{
  const report=await loadOwnerDailyDigestReport({getLatest:async()=>v2},{clubId:v2.club_id});
  if(!report) throw Error("missing V2");
  render(<OwnerDailyDigestView clubName="TEST" refreshing={false} onRefresh={()=>{}}
    state={{kind:"ready",report}}/>);
  for(const text of [/V2 · Bản 3/,"Phí dịch vụ","123 ₫","-500 ₫","Chưa có dữ liệu"])
    expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.getAllByText("0 ₫")).toHaveLength(2);
  expect(screen.getByText("Thưởng đã chốt, chưa chi").parentElement).toHaveTextContent("0 ₫");
  expect(screen.getByText(/Giải nhiều ngày có thể còn hạng chưa chốt/)).toBeInTheDocument();
});
it("preserves club and day scope and rejects inconsistent V2 sources",async()=>{
  const read=(value:unknown)=>loadOwnerDailyDigestReport({getLatest:async()=>value},
    {clubId:v2.club_id,reportDate:"2026-10-02"});
  await expect(read({...v2,club_id:OWNER_DIGEST_TEST_CLUB_B})).rejects.toThrow("CROSS_CLUB");
  await expect(loadOwnerDailyDigestReport({getLatest:async()=>v2},
    {clubId:v2.club_id,reportDate:"2026-10-03"})).rejects.toThrow("DATE_MISMATCH");
  for(const change of [{effective_timezone:"UTC"},{calculation_version:"owner-daily-digest-v2.1.0"},
    {metrics:{...v2.content_payload.metrics,rake_paid_vnd:{state:"UNAVAILABLE",value:0}}},
    {metrics:{...v2.content_payload.metrics,payout_outstanding_vnd:{state:"AVAILABLE",value:-1}}}])
    await expect(read({...v2,content_payload:{...v2.content_payload,...change}})).rejects.toThrow("MALFORMED");
});
