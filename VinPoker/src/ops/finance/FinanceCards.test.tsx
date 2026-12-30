import i18n from "@/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceCards, ReportFreshness } from "./FinanceCards";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const summary = {
  revenue: { total: 2000, rake: 1800, serviceFee: 200, stakingFees: 0, payoutFees: 0, fnb: 0 },
  cost: { payrollNet: 500, fnbCogs: 0, compCogs: 0 },
  net: 1300,
};

it("closes detail on scope changes and distinguishes missing club expenses from zero", () => {
  const cards = (scope: string) => <FinanceCards summary={summary} recordedCost={700} scope={scope}/>;
  const { rerender } = render(cards("A:1"));
  fireEvent.click(screen.getByRole("button", { name: "Chi phí ghi nhận" }));
  expect(screen.getByText("Chưa xác minh")).toBeVisible();
  rerender(cards("A:2"));
  expect(screen.queryByText("Chưa xác minh")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Còn lại sau chi phí" }));
  expect(screen.getAllByText("1.300 ₫")).toHaveLength(2);
  rerender(cards("B:2"));
  expect(screen.getAllByText("1.300 ₫")).toHaveLength(1);
});

it("distinguishes pending, stale and disconnected snapshots", () => {
  vi.useFakeTimers();
  render(<ReportFreshness loading updatedAt={Date.now()}/>);
  expect(screen.getByText(/Đang đồng bộ/)).toBeVisible();
  act(() => vi.advanceTimersByTime(15000));
  expect(screen.getByText(/Dữ liệu cũ/)).toBeVisible();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fireEvent(window, new Event("offline"));
  expect(screen.getByText(/Mất kết nối/)).toBeVisible();
});

it("keeps the three report designs on the live drill-down controls", () => {
  render(<FinanceCards summary={summary} recordedCost={700} scope="A:1"/>);
  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(3);
  ["red", "black-red", "gold"].forEach((art, index) => {
    const button = buttons[index];
    expect(button).toHaveClass("vb-report-card", "vb-panel", "bg-card", "vb-report-" + art);
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).toBeVisible();
  });
});

it.each(["vi","en","zh-CN","ja","ko","th"])("places a localized breakdown next to its control in %s", async language => {
  await i18n.changeLanguage(language);
  try {
    render(<FinanceCards summary={summary} recordedCost={700} scope="A:1"/>);
    const [income, cost, result] = screen.getAllByRole("button");
    expect(income).toHaveAccessibleDescription(/2\.000\s₫/);
    expect(cost).toHaveAccessibleDescription(/700\s₫/);
    expect(result).toHaveAccessibleDescription(/1\.300\s₫/);
    fireEvent.click(income);
    const detail = screen.getByRole("region", {name:i18n.t("liveFinance.income")});
    expect(income.nextElementSibling).toBe(detail);
    expect(detail).toHaveTextContent(i18n.t("opsReport.staking"));
    expect(detail).toHaveTextContent(i18n.t("opsReport.payout"));
    fireEvent.click(cost);
    expect(detail).not.toBeVisible();
    const next = screen.getByRole("region", {name:i18n.t("liveFinance.expense")});
    expect(cost.nextElementSibling).toBe(next);
    expect(next).toHaveTextContent(i18n.t("opsReport.food"));
    expect(next).toHaveTextContent(i18n.t("opsReport.comp"));
    fireEvent.click(cost);
    expect(screen.queryByRole("region")).toBeNull();
  } finally {
    cleanup();
    await i18n.changeLanguage("vi");
  }
});

it("does not display a margin or chart for an unverifiable balance", () => {
  render(<FinanceCards summary={{...summary,net:NaN}} recordedCost={null} scope="A"/>);
  const result=screen.getByRole("button",{name:"Còn lại sau chi phí"});
  expect(result).toHaveAccessibleDescription(/Chưa xác minh/);
  expect(result).not.toHaveTextContent(/NaN|%/);
  fireEvent.click(result);
  expect(screen.getByRole("region").querySelector("[aria-hidden]")).toBeNull();
});
