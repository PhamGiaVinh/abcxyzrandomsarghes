import { describe, expect, it } from "vitest";
import { buildPayrollPreviewHtml } from "@/lib/exportPayrollPdf";
import type { DealerPayrollRow } from "@/hooks/useDealerPayroll";

const row: DealerPayrollRow = {
  dealer_id: "11111111-1111-4111-8111-111111111111",
  full_name: "<script>not-a-name</script>",
  employment_type: "part_time",
  monthly_salary_vnd: 0,
  hourly_rate_vnd: 50_000,
  standard_hours_per_shift: 8,
  ot_multiplier: 1.5,
  standard_shifts_per_month: 26,
  total_shifts: 3,
  total_hours: 24,
  regular_hours: 24,
  ot_hours: 0,
  base_salary_vnd: 0,
  regular_pay_vnd: 1_200_000,
  ot_pay_vnd: 0,
  gross_pay_vnd: 1_200_000,
  total_adjustments_vnd: 0,
  tips_amount_vnd: 0,
  bhxh_deduction_vnd: 0,
  bhyt_deduction_vnd: 0,
  bhtn_deduction_vnd: 0,
  pit_deduction_vnd: 0,
  net_pay_vnd: 1_200_000,
  net_pay_after_tax_vnd: 1_200_000,
  shifts: [],
};

describe("legacy payroll preview", () => {
  it("uses a complete A4 Times-style payslip and escapes staff values", () => {
    const html = buildPayrollPreviewHtml([row], "<b>HSOP</b>", "Tháng 08/2026", row.dealer_id);

    expect(html).toContain("background: #fff");
    expect(html).toContain("width: 210mm");
    expect(html).toContain("min-height: 297mm");
    expect(html).toContain('font-family: "Times New Roman", Times, serif');
    expect(html).toContain("border: 1px solid #b9c5bb");
    expect(html).toContain("BẢN TẠM TÍNH");
    expect(html).toContain("payroll-brand__lockup");
    expect(html).toContain("payroll-table--single");
    expect(html).toContain("THỰC LĨNH");
    expect(html).not.toContain("<th>Tên</th>");
    expect(html).not.toContain("Arial, Helvetica, sans-serif; font-size: 13px");
    expect(html).toContain("&lt;script&gt;not-a-name&lt;/script&gt;");
    expect(html).not.toContain("<script>not-a-name</script>");
    expect(html).toContain("&lt;b&gt;HSOP&lt;/b&gt;");
  });
});

it('retains small fractions of an hour in individual and summary payroll previews', () => {
  const sample = {...row, total_hours: 8.58, regular_hours: 8.56, ot_hours: 0.02, ot_pay_vnd: 1500};
  const single = buildPayrollPreviewHtml([sample], 'TEST', '12/2026', sample.dealer_id);
  expect(single).toContain('8.58 giờ');
  expect(single).toContain('8.56 giờ');
  expect(single).toContain('0.02 giờ');
  const summary = buildPayrollPreviewHtml([sample], 'TEST', '12/2026');
  expect(summary).toContain('8.58h');
  expect(summary).toContain('0.02h');
});

it("shows the server deductions on an individual slip and keeps the supplied net amount", () => {
  const sample = { ...row, bhxh_deduction_vnd: 36923, bhyt_deduction_vnd: 6923,
    bhtn_deduction_vnd: 4615, pit_deduction_vnd: 1234, net_pay_vnd: 413077 };
  const html = buildPayrollPreviewHtml([sample], "TEST", "12/2026", sample.dealer_id);
  for (const [label, value] of [["BHXH", "36.923"], ["BHYT", "6.923"], ["BHTN", "4.615"], ["PIT", "1.234"]]) {
    expect(html.split("<tr>").some(line => line.includes(label) && line.includes(value))).toBe(true);
  }
  expect(html).toContain("413.077");
  expect(buildPayrollPreviewHtml([row], "TEST", "12/2026", row.dealer_id)).not.toContain("II. Khấu trừ");
});
