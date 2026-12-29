import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Auth from "@/pages/Auth";
import OwnerDailyDigest from "@/pages/OwnerDailyDigest";

const state = vi.hoisted(() => ({ signedIn: false, read: vi.fn(), clubs: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({
  user: state.signedIn ? { id: "owner" } : null,
  isClubOwner: state.signedIn, loading: false,
}) }));
vi.mock("@/lib/sound", () => ({ playSuccess: vi.fn(), playError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: {
  signInWithPassword: async () => {
    state.signedIn = true;
    return { error: null };
  },
} } }));
vi.mock("./ownerDailyDigestFixtures", async original => ({
  ...await original<object>(),
  ownerDailyDigestFixtureSource: { getLatest: state.read },
  ownerDailyDigestFixtureClubScopeSource: { listClubs: state.clubs },
}));
const fixtures = await vi.importActual<typeof import("./ownerDailyDigestFixtures")>("./ownerDailyDigestFixtures");
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  state.signedIn = false;
  vi.clearAllMocks();
});

it.each([[true, ""],[false, ""],[true, "&supportRevision=4#support-day"],[false, "&supportRevision=4#support-day"]] as const)(
  "report link after login, requested second club available = %s, source %s", async (available,source) => {
  vi.stubEnv("VITE_ASSISTANT_OWNER","true");
  const club = fixtures.OWNER_DIGEST_TEST_CLUB_B;
  const date = "2026-12-01";
  state.clubs.mockResolvedValue([
    { id: fixtures.OWNER_DIGEST_TEST_CLUB_A, name: "TEST A" },
    ...(available ? [{ id: club, name: "TEST B" }] : []),
  ]);
  const data = structuredClone(await fixtures.ownerDailyDigestFixtureSource.getLatest({clubId: club})) as {
    content_payload: {business_date: string};
  };
  data.content_payload.business_date = date;
  state.read.mockResolvedValue(data);
  render(<MemoryRouter initialEntries={["/club/admin/daily-digest?club=" + club + "&date=" + date + source]}>
    <Routes>
      <Route path="/auth" element={<Auth />} />
      <Route path="/club/admin/daily-digest" element={<OwnerDailyDigest />} />
    </Routes>
  </MemoryRouter>);
  const submit = await screen.findByRole("button", { name: "Đăng nhập" }, { timeout: 3500 });
  expect(state.clubs).not.toHaveBeenCalled();
  expect(state.read).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox"), {target:{value:"owner@example.test"}});
  fireEvent.change(document.querySelector('input[type="password"]')!, {target:{value:"fixture-only"}});
  fireEvent.click(submit);
  if (available) {
    const link = await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
    expect(link).toHaveAttribute("href", "/club/admin/finance?club=" + club + "&from=" + date + "&to=" + date);
    await screen.findByText(source ? "Xem báo cáo CSKH · Bản 4" : "Xem báo cáo CSKH");
    expect(state.read).toHaveBeenCalledTimes(1);
    expect(state.read).toHaveBeenCalledWith({clubId: club, reportDate: date});
  } else {
    await screen.findByText("Bạn không có quyền xem CLB này");
    expect(screen.queryByText(/Xem báo cáo CSKH/)).toBeNull();
    expect(state.read).not.toHaveBeenCalled();
  }
});
