import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StaffSalaryScreen } from "./StaffSalaryScreen";

const payments = vi.hoisted(() => ["a", "b"].map((suffix) => ({
  id: "a10dce02-8310-4aad-8713-82eab6b3f40" + suffix,
  amountVnd: 72000,
  minutesPaid: 120,
  paidAt: "2026-12-29T13:00:00Z",
  paymentMethod: "cash",
  paymentReference: "internal-reference",
})));

vi.mock("@/hooks/staff/useStaffLink", () => ({
  useStaffLink: () => ({ staff: { staffId: "staff", employmentType: "part_time" }, isStaff: true, loading: false }),
}));
vi.mock("@/hooks/staff/useStaffSalary", () => ({
  useStaffSalary: () => ({
    salary: { balanceVnd: 0, hourlyRateVnd: 36000, accruedMinutes: 0, recentPayments: payments },
    isLoading: false, isError: false, scopeError: null,
  }),
}));
vi.mock("../StaffNotLinkedScreen", () => ({ StaffNotLinkedScreen: () => null }));

it("distinguishes identical cash payments by the full server receipt ID", () => {
  render(<StaffSalaryScreen />);
  expect(screen.getAllByText("72.000đ")).toHaveLength(2);
  for (const payment of payments) expect(screen.getByText(payment.id)).toBeVisible();
  expect(screen.queryByText("internal-reference")).not.toBeInTheDocument();
});
