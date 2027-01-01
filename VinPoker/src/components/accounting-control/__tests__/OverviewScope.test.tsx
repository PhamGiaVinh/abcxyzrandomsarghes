import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { LiveOverviewTab } from "../live/LiveOverviewTab";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useClubFinanceSummary", () => ({ useClubFinanceSummary: read }));
vi.mock("@/lib/financeSummaryRead", () => ({ financeBusinessToday: () => "2026-12-09" }));
afterEach(() => { cleanup(); read.mockReset(); });
const report = {
  clubs: [{ id: "a", name: "CLB A" }, { id: "b", name: "CLB B" }],
  summary: { revenue: { total: 12345000 }, cost: { payrollNet: 300000 }, net: 12045000 },
  updatedAt: Date.now(), loading: false, error: null, reload: vi.fn(),
};
const page = <MemoryRouter><LiveOverviewTab onNavigate={() => {}} /></MemoryRouter>;
it("keeps the overview business month and selected club on drill-through", () => {
  read.mockReturnValue(report);
  render(page);
  const link = () => screen.getByRole("link", { name: i18n.t("accountingControl.link") });
  expect(link()).toHaveAttribute("href", "/club/admin/finance?from=2026-12-01&to=2026-12-09&club=all");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "b" } });
  expect(read).toHaveBeenLastCalledWith({ from: "2026-12-01", to: "2026-12-09", clubFilter: "b" });
  expect(link()).toHaveAttribute("href", "/club/admin/finance?from=2026-12-01&to=2026-12-09&club=b");
  fireEvent.click(screen.getByRole("button", { name: i18n.t("financeFilters.refresh") }));
  expect(report.reload).toHaveBeenCalledOnce();
});
it("hides stale amounts and links when access disappears until explicit reselection", () => {
  read.mockImplementation(({ clubFilter }) => clubFilter === "all" ? report : { ...report, clubs: report.clubs.slice(0, 1) });
  render(page);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "b" } });
  expect(screen.queryByText(/12\.345\.000/)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByRole("combobox")).not.toHaveValue("all");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "all" } });
  expect(screen.getByText(/12\.345\.000/)).toBeInTheDocument();
});
