import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { safeOpsDocumentTarget } from "@/ops/auth/opsSharedSessionNavigation";
import FnbKitchenDisplay from "./FnbKitchenDisplay";

const scope = vi.hoisted(() => ({ loading: true, user: null as null | { id: string }, clubs: [] }));
vi.mock("@/hooks/useFnbClubs", () => ({ useFnbClubs: () => scope }));
vi.mock("@/hooks/useFnbKitchen", () => ({ useFnbKitchen: () => ({}) }));
vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({}) }));

it("offers the kitchen login only after session resolution and keeps unassigned staff distinct", () => {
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
