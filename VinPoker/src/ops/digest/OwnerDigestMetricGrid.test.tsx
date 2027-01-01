import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OwnerDigestMetricGrid } from "./OwnerDigestMetricGrid";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A } from "./ownerDailyDigestFixtures";
import { parseOwnerDailyDigestArtifact } from "./ownerDailyDigestReadAdapter";

afterEach(cleanup);
it("labels registrations as people rather than tournament entries", async () => {
  const report = parseOwnerDailyDigestArtifact(await ownerDailyDigestFixtureSource.getLatest({ clubId: OWNER_DIGEST_TEST_CLUB_A }));
  report.registrations = 1;
  report.entries = 2;
  const { container } = render(<OwnerDigestMetricGrid report={report} />);
  expect(container.querySelector("#owner-digest-metric-registrations dt")?.textContent).toBe("Người đăng ký");
  expect(container.querySelector("#owner-digest-metric-registrations dd")?.textContent).toBe("1");
  expect(container.querySelector("#owner-digest-metric-entries dd")?.textContent).toBe("2");
});
it("keeps unavailable money distinct from a true zero and exposes the service-fee citation", async () => {
  const report = parseOwnerDailyDigestArtifact(await ownerDailyDigestFixtureSource.getLatest({ clubId: OWNER_DIGEST_TEST_CLUB_A }));
  report.rakeAmount = null;
  report.serviceFeeAmount = 0;
  report.metricAvailability = { rake_retained_vnd: { state: "UNAVAILABLE", reasonCodes: ["UNVERIFIED_REGISTRATION_PRICE"] } };
  const { container } = render(<OwnerDigestMetricGrid report={report} />);
  expect(container.querySelector("#owner-digest-metric-rake_retained_vnd dd")?.textContent).toBe("Chưa xác định");
  expect(container.querySelector("#owner-digest-metric-service_fee_vnd dd")?.textContent).toBe("0 ₫");
  expect(container.querySelector("#owner-digest-metric-rake_retained_vnd dt")?.textContent).toContain("Thiếu giá đã ghi nhận khi đăng ký.");
});
it("provides a focusable source destination for every AI metric citation", async () => {
  const report = parseOwnerDailyDigestArtifact(await ownerDailyDigestFixtureSource.getLatest({ clubId: OWNER_DIGEST_TEST_CLUB_A }));
  const { container } = render(<OwnerDigestMetricGrid report={report} />);
  for (const metric of ["registrations", "attendance", "entries", "staff", "rake_retained_vnd", "fnb_net_revenue_vnd", "pending_liabilities_vnd", "payroll_provisional_vnd"]) {
    const target = container.querySelector(`#owner-digest-metric-${metric}`);
    expect(target).not.toBeNull();
    expect(target?.getAttribute("tabindex")).toBe("-1");
    expect(target?.querySelector("dt")?.textContent).toBeTruthy();
    expect(target?.querySelector("dd")?.textContent).toBeTruthy();
  }
});
it("displays a refund-only F&B day with its negative sign and warning tone", async () => {
  const report = parseOwnerDailyDigestArtifact(await ownerDailyDigestFixtureSource.getLatest({ clubId: OWNER_DIGEST_TEST_CLUB_A }));
  report.fnbAmount = -50000;
  const { container } = render(<OwnerDigestMetricGrid report={report} />);
  const amount = container.querySelector("#owner-digest-metric-fnb_net_revenue_vnd dd");
  expect(amount?.textContent).toBe("-50.000 ₫");
  expect(amount?.className).toContain("text-amber-100");
});
