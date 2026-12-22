import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Auth from "./Auth";
import ClubFinanceDashboard from "./ClubFinanceDashboard";

const state = vi.hoisted(() => ({ user: null as { id: string } | null, read: vi.fn(() => ({ summary: null, clubs: [] })), rolesLoading: false }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => state }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useClubFinanceSummary", () => ({
  useClubFinanceSummary: state.read,
}));

afterEach(() => {
  cleanup();
  state.read.mockClear();
  state.user = null;
  state.rolesLoading = false;
});

function Destination() {
  const location = useLocation();
  return <output>{location.pathname}{location.search}</output>;
}

function openRoute(entry: string, login = false) {
  render(<MemoryRouter initialEntries={[entry]}>
    <Routes>
      {login
        ? <Route path="/auth" element={<Auth />} />
        : <Route path="/club/admin/finance" element={<ClubFinanceDashboard />} />}
      <Route path="*" element={<Destination />} />
    </Routes>
  </MemoryRouter>);
}

it("sends a signed-out reader to login without forwarding club filters", () => {
  openRoute("/club/admin/finance?club=private&from=2026-12-01");
  expect(state.read).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("/auth?next=%2Fclub%2Fadmin%2Ffinance");
});

it("keeps a signed-in reader without the role outside finance", () => {
  state.user = { id: "reader" };
  openRoute("/club/admin/finance");
  expect(state.read).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("/");
});

it.each([
  ["/club/admin/finance", "/club/admin/finance"],
  ["/club/admin/finance?club=other", "/account"],
  ["//example.org/club/admin/finance", "/account"],
])("limits finance return to an exact route (%s)", (next, expected) => {
  state.user = { id: "reader" };
  openRoute("/auth?next=" + encodeURIComponent(next), true);
  expect(screen.getByRole("status").textContent).toBe(expected);
});

it("waits for the role lookup before choosing a destination", () => {
  state.rolesLoading = true;
  openRoute("/club/admin/finance");
  expect(state.read).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("Đang xác minh quyền CLB");
});
