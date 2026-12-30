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

it("describes the server window beside Finance without inventing one for legacy reports", async () => {
  const report = await loadOwnerDailyDigestReport(ownerDailyDigestFixtureSource, { clubId: OWNER_DIGEST_TEST_CLUB_A });
  if (!report) throw new Error("missing fixture");
  const props = { clubName: "TEST", refreshing: false, onRefresh() {} };
  const { rerender } = render(<OwnerDailyDigestView {...props} state={{ kind: "ready", report: {
    ...report, effectiveTimezone: "Asia/Ho_Chi_Minh",
    windowStartUtc: "2026-09-02T23:00:00Z", windowEndUtc: "2026-09-03T23:00:00Z",
  } }} />);
  expect(screen.getByRole("link", { name: "Đối chiếu tài chính ngày này" }))
    .toHaveAccessibleDescription(/06:00 03\/09\/2026.*06:00 04\/09\/2026.*Asia\/Ho_Chi_Minh.*F&B/);
  rerender(<OwnerDailyDigestView {...props} state={{ kind: "ready", report }} />);
  expect(screen.queryByText(/06:00/)).not.toBeInTheDocument();
});

it("links the second Vietnam calendar day only when the report includes time after midnight", async () => {
  const fixture = await loadOwnerDailyDigestReport(ownerDailyDigestFixtureSource, { clubId: OWNER_DIGEST_TEST_CLUB_A });
  if (!fixture) throw new Error("missing fixture");
  const report = { ...fixture, reportDate: "2026-12-31", effectiveTimezone: "Asia/Ho_Chi_Minh",
    windowStartUtc: "2026-12-30T23:00:00Z" };
  const view = (windowEndUtc: string) => <OwnerDailyDigestView clubName="TEST" refreshing={false} onRefresh={() => {}}
    state={{ kind: "ready", report: { ...report, windowEndUtc } }} />;
  const { rerender } = render(view("2026-12-31T23:00:00Z"));
  const next = { name: /01\/01\/2027/ };
  expect(screen.getByRole("link", next)).toHaveAttribute("href",
    `/club/admin/finance?club=${report.clubId}&from=2027-01-01&to=2027-01-01`);
  expect(screen.getByRole("link", next)).toHaveAccessibleDescription(/Không cộng/);
  rerender(view("2026-12-31T17:00:00Z"));
  expect(screen.queryByRole("link", next)).toBeNull();
});
