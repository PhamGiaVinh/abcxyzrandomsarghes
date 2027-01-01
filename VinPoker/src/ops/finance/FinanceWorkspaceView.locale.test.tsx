import i18n from "@/i18n";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { FinanceWorkspaceView } from "./FinanceWorkspaceView";

afterEach(async () => { cleanup(); await i18n.changeLanguage("vi"); });
const props = {
  clubName: "CLB TEST", range: {from:"2026-09-30T17:00:00Z",to:"2026-10-01T16:59:59Z"},
  loading:false, blockedReason:null, onRefresh:vi.fn(),
  summary:{
    revenue:{total:230000,rake:200000,serviceFee:30000,stakingFees:0,payoutFees:0,fnb:0},
    cost:{payrollNet:100000,ptWagePaid:0,fnbCogs:0,compCogs:0,clubExpenses:0},net:130000
  }
};

it.each(["en","zh-CN","ja","ko","th"])("keeps amounts and localizes blocked and live views in %s", async lng => {
  await i18n.changeLanguage(lng);
  const page=render(<FinanceWorkspaceView {...props}/>);
  expect(screen.getByRole("heading",{level:1})).toHaveTextContent(i18n.t("financeWorkspace.title"));
  expect(screen.getByText("200.000 ₫")).toBeVisible();
  expect(page.container.textContent).not.toMatch(/Tạm tính|Lương net|Chưa có|Contract này|opsReport\./);
  expect(screen.getByRole("button",{name:i18n.t("opsReport.refresh")})).toBeEnabled();
  page.rerender(<FinanceWorkspaceView {...props} blockedReason="FINANCE_RECEIPT_PRICE_UNAVAILABLE"/>);
  expect(screen.getByText(i18n.t("opsReport.price"))).toBeVisible();
  expect(screen.queryByText("200.000 ₫")).toBeNull();
  expect(page.container.textContent).not.toMatch(/Tài chính tạm khóa|opsReport\./);
});
