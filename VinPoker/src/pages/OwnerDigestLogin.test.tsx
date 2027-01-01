import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Auth from "./Auth";
import OwnerDailyDigest from "./OwnerDailyDigest";

const session = vi.hoisted(() => ({ user: null as null | { id: string }, signIn: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({
  user: session.user, isClubOwner: Boolean(session.user), loading: false,
}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithPassword: session.signIn } } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }), Trans: () => null }));
vi.mock("@/components/TosAgreementModal", () => ({ default: () => null }));
vi.mock("@/components/BackButton", () => ({ BackButton: () => null }));
vi.mock("@/lib/sound", () => ({ playSuccess: vi.fn(), playError: vi.fn() }));
vi.mock("@/ops/digest/OwnerSupportDay", () => ({ default: () => null }));

const path = "/club/admin/daily-digest";
const target = path + "?club=92000000-0000-4000-8000-000000000002&date=2026-12-01";
function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
afterEach(() => { cleanup(); session.user = null; session.signIn.mockReset(); });

it("retains only the selected club and day when sent to login", async () => {
  render(<MemoryRouter initialEntries={[target + "&extra=ignore"]}><Routes>
    <Route path={path} element={<OwnerDailyDigest />} />
    <Route path="/auth" element={<Location />} />
  </Routes></MemoryRouter>);
  const result = await screen.findByRole("status", {}, { timeout: 3000 });
  expect(result.textContent).toBe("/auth?next=" + encodeURIComponent(target));
});

function mount(next: string) {
  return render(<MemoryRouter initialEntries={["/auth?next=" + encodeURIComponent(next)]}>
    <Routes><Route path="/auth" element={<Auth />} /><Route path="*" element={<Location />} /></Routes>
  </MemoryRouter>);
}
it("preserves the report on successful password sign-in", async () => {
  session.signIn.mockResolvedValue({ error: null });
  const { container } = mount(target);
  fireEvent.change(container.querySelector('input[type="email"]')!, { target: { value: "owner@example.test" } });
  fireEvent.change(container.querySelector('input[type="password"]')!, { target: { value: "fixture-only" } });
  fireEvent.click(screen.getByRole("button", { name: "auth.signIn" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe(target));
});
it("keeps the report when auth state updates first", async () => {
  session.user = { id: "owner" };
  mount(target);
  expect((await screen.findByRole("status")).textContent).toBe(target);
});
it.each([path + "/other", target + "&club=another", path + "?date=bad", target + "#extra"])(
  "ignores noncanonical targets %s", async next => {
    session.user = { id: "owner" };
    mount(next);
    expect((await screen.findByRole("status")).textContent).toBe("/account");
  },
);
