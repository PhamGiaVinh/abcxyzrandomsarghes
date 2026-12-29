import { expect, it, vi } from "vitest";
import { loadFinanceSummary } from "./financeReadAdapter";

it.each([
  ["22023", "finance_report_receipt_price_unavailable", "FINANCE_RECEIPT_PRICE_UNAVAILABLE"],
  ["42501", "finance_report_receipt_price_unavailable", "FINANCE_SUMMARY_RPC_UNAVAILABLE"],
  ["22023", "unknown detail", "FINANCE_SUMMARY_RPC_UNAVAILABLE"],
])("maps only the receipt price signal (%s, %s)", async (code, message, reason) => {
  const rpc = vi.fn().mockResolvedValue({ error: { code, message }, data: null });
  await expect(loadFinanceSummary({ rpc } as unknown as Parameters<typeof loadFinanceSummary>[0],
    "club", { from: "2026-12-01", to: "2026-12-31" })).rejects.toThrow(reason);
  expect(rpc).toHaveBeenCalledTimes(1);
});
