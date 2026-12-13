import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OwnerDailyDigestView } from "./OwnerDailyDigestView";
import { loadOwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A } from "./ownerDailyDigestFixtures";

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

it("shows the signed source window in the club timezone only while its report is visible", async () => {
  const report = await loadOwnerDailyDigestReport(ownerDailyDigestFixtureSource, { clubId: OWNER_DIGEST_TEST_CLUB_A });
  if (!report) throw new Error("missing fixture");
  const props = { clubName: "TEST", refreshing: false, onRefresh: () => {} };
  const { rerender } = render(<OwnerDailyDigestView {...props} state={{ kind: "ready", report: {
    ...report, effectiveTimezone: "Asia/Ho_Chi_Minh",
    windowStartUtc: "2026-12-11T23:00:00Z", windowEndUtc: "2026-12-12T23:00:00Z",
  } }} />);
  const link = screen.getByRole("link", { name: "Đối chiếu tài chính ngày này" });
  expect(link).toHaveAccessibleDescription(/06:00.*12\/12\/2026.*06:00.*13\/12\/2026.*ngày lịch.*F&B.*CLB/);
  rerender(<OwnerDailyDigestView {...props} state={{ kind: "ready", report }} />);
  expect(screen.queryByText(/ngày lịch/)).toBeNull();
  rerender(<OwnerDailyDigestView {...props} state={{ kind: "empty" }} />);
  expect(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" })).toBeNull();
});
