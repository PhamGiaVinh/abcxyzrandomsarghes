import i18n from "@/i18n";
import { act, render, screen } from "@testing-library/react";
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

it.each([["vi","Mã chi","Tiền mặt"],["en","Payment ID","Cash"],["ja","支払ID","現金"],["ko","지급 ID","현금"],["th","รหัสการจ่ายเงิน","เงินสด"],["zh-CN","付款编号","现金"]])("shows both full IDs, local method and Vietnam payment time in %s", async (language, label, cash) => {
  const previous = i18n.language;
  try {
    await i18n.changeLanguage(language);
    const { container } = render(<StaffSalaryScreen />);
    expect(screen.getAllByText(label)).toHaveLength(2);
    expect(screen.getAllByText(cash)).toHaveLength(2);
    expect(Array.from(container.querySelectorAll("code"), node => node.textContent)).toEqual(payments.map(p => p.id));
    const times = container.querySelectorAll("time");
    expect(times).toHaveLength(2);
    for (const time of times) {
      expect(time).toHaveAttribute("dateTime", payments[0].paidAt);
      expect(time).toHaveTextContent("20:00");
    }
    expect(container).not.toHaveTextContent("internal-reference");
  } finally {
    await act(async () => { await i18n.changeLanguage(previous); });
  }
});
