import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminStaking from "./AdminStaking";

const h = vi.hoisted(() => ({ nav: vi.fn(), auth: vi.fn() }));
vi.mock("react-router-dom", () => ({ useNavigate: () => h.nav }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: h.auth }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/admin/CashierCounter", () => ({ default: () => <div>TEST counter</div> }));
vi.mock("@/components/admin/FeeConfigManager", () => ({ default: () => null }));
vi.mock("@/components/admin/FeeRevenueDashboard", () => ({ default: () => null }));
vi.mock("@/components/admin/TournamentRegistrationsTab", () => ({ TournamentRegistrationsTab: () => null }));

const member = { user: { id: "actor" }, loading: false, rolesLoading: false, isStaffOps: false };
beforeEach(() => { h.nav.mockReset(); });
afterEach(cleanup);

it("keeps the deep link through session recovery and delayed admin roles", () => {
  h.auth.mockReturnValue({ loading: true, rolesLoading: true });
  const view = render(<AdminStaking />);
  h.auth.mockReturnValue({ ...member, rolesLoading: true });
  view.rerender(<AdminStaking />);
  expect(h.nav).not.toHaveBeenCalled();
  expect(screen.getByText("stakingAdmin.loading")).toBeInTheDocument();
  h.auth.mockReturnValue({ ...member, isStaffOps: true, isAdmin: true });
  view.rerender(<AdminStaking />);
  expect(screen.getByRole("tab", { name: "Cấu hình" })).toBeInTheDocument();
  expect(h.nav).not.toHaveBeenCalled();
});

it.each([{ authError: "session unavailable", user: null }, { rolesError: "roles unavailable" }])(
  "offers retry without redirect or staff content on unresolved access %o", (failure) => {
    h.auth.mockReturnValue({ ...member, ...failure });
    render(<AdminStaking />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Thử lại/);
    expect(screen.queryByText("TEST counter")).toBeNull();
    expect(h.nav).not.toHaveBeenCalled();
  },
);

it("keeps cashier operations separate from admin configuration", () => {
  h.auth.mockReturnValue({ ...member, isCashier: true, isStaffOps: true });
  render(<AdminStaking />);
  expect(screen.getByText("TEST counter")).toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: "Cấu hình" })).toBeNull();
});

it.each([[member, "/"], [{ ...member, user: null }, "/auth"]] as const)(
  "redirects only settled ineligible sessions %o", (auth, route) => {
    h.auth.mockReturnValue(auth);
    render(<AdminStaking />);
    expect(h.nav).toHaveBeenCalledWith(route);
    expect(screen.queryByText("TEST counter")).toBeNull();
  },
);
