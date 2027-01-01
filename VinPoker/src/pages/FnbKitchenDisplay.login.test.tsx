import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { safeOpsDocumentTarget } from "@/ops/auth/opsSharedSessionNavigation";
import FnbKitchenDisplay from "./FnbKitchenDisplay";

const scope = vi.hoisted(() => ({ loading: true, user: null as null | { id: string }, clubs: [] as { id: string; name: string }[] }));
vi.mock("@/hooks/useOperationalCapabilities", () => ({ useOperationalCapabilities: () => ({ loading: false, hasFacet: () => true }) }));
vi.mock("@/hooks/useFnbClubs", () => ({ useFnbClubs: () => scope }));
const kitchen = vi.hoisted(() => vi.fn(() => ({})));
vi.mock("@/hooks/useFnbKitchen", () => ({ useFnbKitchen: kitchen }));
vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({}) }));

it("offers the kitchen login only after session resolution and keeps unassigned staff distinct", () => {
  Object.assign(scope, { loading: true, user: null, clubs: [] });
  const page = () => <MemoryRouter><FnbKitchenDisplay /></MemoryRouter>;
  const { rerender } = render(page());
  const login = () => screen.queryByRole("link", { name: /Đăng nhập/ });
  expect(login()).toBeNull();
  scope.loading = false;
  rerender(page());
  const href = screen.getByRole("link", { name: /Đăng nhập/ }).getAttribute("href")!;
  const url = new URL(href, "https://vinpoker.invalid");
  expect(url.pathname).toBe("/auth");
  expect(safeOpsDocumentTarget(url.searchParams.get("next"))).toBe("/ops/fnb/kitchen");
  expect(screen.queryByText(/chưa được gán/)).toBeNull();
  scope.user = { id: "cook" };
  rerender(page());
  expect(login()).toBeNull();
  expect(screen.getByText(/chưa được gán/)).toBeTruthy();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

it("does not load another club when the kitchen link names an unavailable club", () => {
  Object.assign(scope, { loading: false, user: { id: "cook" }, clubs: [{ id: "a", name: "TEST A" }] });
  kitchen.mockClear();
  render(<MemoryRouter initialEntries={["/fnb/kitchen?club=b"]}><FnbKitchenDisplay /></MemoryRouter>);
  expect(kitchen).toHaveBeenCalledWith(undefined);
  expect(screen.getByText(/CLB đã chọn không khả dụng/)).toBeTruthy();
});

it("preserves just the requested kitchen club across login", () => {
  Object.assign(scope, { loading: false, user: null, clubs: [] });
  render(<MemoryRouter initialEntries={["/fnb/kitchen?club=b&t=stale"]}><FnbKitchenDisplay /></MemoryRouter>);
  const link = screen.getByRole("link", { name: /Đăng nhập/ });
  const url = new URL(link.getAttribute("href")!, "https://vinpoker.invalid");
  expect(safeOpsDocumentTarget(url.searchParams.get("next"))).toBe("/ops/fnb/kitchen?club=b");
});
