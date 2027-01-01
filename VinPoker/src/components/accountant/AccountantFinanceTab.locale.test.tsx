import i18n from "@/i18n";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { AccountantFinanceTab } from "./AccountantFinanceTab";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({supabase:{}}));
vi.mock("@/hooks/accountant/useFinanceSummaryRpcOnly", () => ({useFinanceSummaryRpcOnly: read}));
afterEach(async () => { cleanup(); read.mockReset(); await i18n.changeLanguage("vi"); });

it.each(["vi","en","zh-CN","ja","ko","th"])("keeps recorded payroll distinct from its PT subtotal in %s", async lng => {
  await i18n.changeLanguage(lng);
  read.mockReturnValue({dataUpdatedAt: Date.now(), data:{
    revenue:{total:200000,rake:200000,serviceFee:0,stakingFees:0,payoutFees:0,fnb:0},
    cost:{payrollNet:100000,ptWagePaid:25000,fnbCogs:0,compCogs:0,clubExpenses:0},net:100000
  }});
  const page=render(<AccountantFinanceTab clubId="A"/>);
  const label=screen.getByText(i18n.t("accountMonth.partTime"));
  expect(label.parentElement).toHaveTextContent("25.000 ₫");
  expect(screen.getByText(i18n.t("opsReport.wages")).parentElement).toHaveTextContent("100.000 ₫");
  expect(page.container.textContent).not.toMatch(/accountMonth\.|opsReport\.|financeDetails\./);
  const first=read.mock.calls[0];
  fireEvent.click(screen.getByRole("button",{name:i18n.t("accountMonth.next")}));
  expect(read.mock.calls.at(-1)?.[1]).not.toBe(first[1]);
  fireEvent.click(screen.getByRole("button",{name:i18n.t("accountMonth.previous")}));
  expect(read.mock.calls.at(-1)).toEqual(first);
});

it("keeps incomplete costs and PT lines unknown on both the cards and the ledger", () => {
  read.mockReturnValue({dataUpdatedAt: Date.now(), data:{
    revenue:{total:200000,rake:200000,serviceFee:null,stakingFees:0,payoutFees:0,fnb:null},
    cost:{payrollNet:100000,ptWagePaid:null,fnbCogs:null,compCogs:null,clubExpenses:null},net:100000
  }});
  render(<AccountantFinanceTab clubId="A"/>);
  const unknown = i18n.t("liveFinance.unknown");
  const expenses = screen.getByRole("button",{name:i18n.t("liveFinance.expense")});
  expect(expenses).toHaveTextContent(unknown);
  for(const key of ["accountMonth.partTime","financeDetails.foodIncome","opsReport.food","opsReport.comp","accountMonth.ledger"]){
    expect(screen.getByText(i18n.t(key)).parentElement).toHaveTextContent(unknown);
  }
  fireEvent.click(expenses);
  expect(screen.getAllByText(i18n.t("opsReport.food")).every(e=>e.parentElement?.textContent?.includes(unknown))).toBe(true);
});
