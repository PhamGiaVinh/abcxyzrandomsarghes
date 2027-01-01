import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DealerPayrollTabV2 from "./DealerPayrollTabV2";
import { MemoryRouter } from 'react-router-dom';

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({user: {id: "test-accountant"}, loading: false, session: null}),
}));

vi.mock("@/components/cashier/DealerPayrollTab", () => ({
  default: () => <div>Monthly payroll</div>,
}));

vi.mock("@/components/cashier/DealerPtWageTab", () => ({
  default: ({ readOnly }: { readOnly?: boolean }) => (
    <div>{readOnly ? "PT wages read-only" : "PT wages editable"}</div>
  ),
}));

describe("DealerPayrollTabV2 customer preview", () => {
  it("opens the part-time view first and keeps it read-only", () => {
    render(<MemoryRouter><DealerPayrollTabV2 clubIds={["club-1"]} clubs={[{ id: "club-1", name: "HSOP" }]} /></MemoryRouter>);

    expect(screen.getByRole("tab", { name: "Theo giờ · Part-time" })).toHaveAttribute("data-state", "active");
    expect(screen.getByText("Theo dõi phiếu PT")).toBeInTheDocument();
    expect(screen.getByText("PT wages read-only")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText(/quầy thu ngân/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Monthly payroll")).not.toBeInTheDocument();
  });
});

it("removes the PT view when membership changes without silently switching clubs", () => {
  const view = (id: string) => <MemoryRouter>
    <DealerPayrollTabV2 clubIds={[id]} clubs={[{id, name: id}]} />
  </MemoryRouter>;
  const page = render(view("club-1"));
  expect(screen.getByText("PT wages read-only")).toBeVisible();
  page.rerender(view("club-2"));
  expect(screen.queryByText("PT wages read-only")).not.toBeInTheDocument();
  expect(screen.getByRole("combobox")).toBeVisible();
});
