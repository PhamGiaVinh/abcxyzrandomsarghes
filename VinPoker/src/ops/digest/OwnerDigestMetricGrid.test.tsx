import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OwnerDigestMetricGrid } from "./OwnerDigestMetricGrid";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A } from "./ownerDailyDigestFixtures";
import { parseOwnerDailyDigestArtifact } from "./ownerDailyDigestReadAdapter";

afterEach(cleanup);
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
