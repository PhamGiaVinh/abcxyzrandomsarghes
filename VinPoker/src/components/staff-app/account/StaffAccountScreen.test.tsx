import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StaffAccountScreen } from "./StaffAccountScreen";

const select = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ signOut: vi.fn() }) }));
vi.mock("@/components/LanguageSwitcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("../StaffNotLinkedScreen", () => ({ StaffNotLinkedScreen: () => null }));
vi.mock("@/hooks/staff/useStaffLink", () => ({
  useStaffLink: () => {
    const staff = { staffId:"a", clubName:"Lotus", department:"service", fullName:"Test A",
      employmentType:"full_time", monthlySalaryVnd:9876543, status:"active" };
    return { staff, isStaff:true, setSelectedStaffId:select, memberships:[staff,{...staff, staffId:"b", clubName:"River"}] };
  },
}));
it("keeps pay amounts off the profile and switches by membership", () => {
  const view = render(<StaffAccountScreen/>);
  expect(view.container.textContent).not.toMatch(/9[.,]876[.,]543|Cấu hình lương/);
  fireEvent.click(screen.getByRole("button",{name:/River/}));
  expect(select).toHaveBeenCalledWith("b");
});
