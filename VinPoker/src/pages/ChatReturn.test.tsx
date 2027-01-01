import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import StaffAppShell from "@/components/staff-app/StaffAppShell";
import Auth from "./Auth";
import ChatInbox from "./ChatInbox";

const session = vi.hoisted(() => ({
  user: null as { id: string } | null, enabled: true, signIn: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: session.user, loading: false }) }));
vi.mock("@/hooks/staff/useStaffLink", () => ({ useStaffLink: () => ({ source: "live", loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithPassword: session.signIn } } }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: {
  staffApp: true, pushNoticeResume: true, get workChat() { return session.enabled; },
} }));
vi.mock("@/lib/sound", () => ({ playSuccess: vi.fn(), playError: vi.fn() }));

function Destination() {
  const { pathname, search, hash, state } = useLocation();
  return <output data-testid="location">{pathname}{search}{hash}{state ? JSON.stringify(state) : ""}</output>;
}

function App({ entry, state }: { entry: string; state?: unknown }) {
  return <MemoryRouter initialEntries={[state ? {pathname: entry, state} : entry]}>
    <Destination />
    <Routes>
      <Route path="/auth" element={<Auth />} />
      <Route path="/inbox" element={session.user ? null : <ChatInbox />} />
      <Route path="/staff/*" element={session.user ? null : <StaffAppShell />} />
      <Route path="*" element={null} />
    </Routes>
  </MemoryRouter>;
}

beforeEach(() => {
  session.user = null;
  session.enabled = true;
  session.signIn.mockReset().mockResolvedValue({ error: null });
});

it.each([["/inbox", "player"], ["/staff/messages", "staff"]])(
  "returns to %s only after session hydration, without carrying filters or message content", async (path, portal) => {
    const entry = path + "?club=old&text=private#thread";
    const view = render(<App entry={entry} />);
    const current = () => screen.getByTestId("location").textContent;
    expect(current()).toBe("/auth" + JSON.stringify({ chatPortal: portal }));
    fireEvent.change(document.querySelector('input[type=email]')!, {target:{value:"test@example.invalid"}});
    fireEvent.change(document.querySelector('input[type=password]')!, {target:{value:"fixture"}});
    await act(async () => { fireEvent.click(document.querySelector('[role=tabpanel] button')!); });
    expect(session.signIn).toHaveBeenCalledOnce();
    expect(current()).toMatch(/^\/auth/);
    session.user = {id:"test"};
    view.rerender(<App entry={entry}/>);
    expect(current()).toBe(path);
  }
);

it.each([
  ["staff", false, "/account"], ["unknown", true, "/account"],
  ["/dm/other", true, "/account"], ["https://example.invalid", true, "/account"],
])("falls back for unavailable portal %s", (chatPortal, enabled, expected) => {
  session.user = {id:"test"};
  session.enabled = Boolean(enabled);
  render(<App entry="/auth" state={{chatPortal}}/>);
  expect(screen.getByTestId("location").textContent).toBe(expected);
});

it("keeps push navigation ahead of inbox resume", () => {
  const pushHash = "#push=10000000-0000-4000-8000-000000000001";
  session.user = {id:"test"};
  render(<App entry="/auth" state={{chatPortal:"player", pushHash}}/>);
  expect(screen.getByTestId("location").textContent).toBe("/notifications"+pushHash);
});

it.each([["/staff/messages", false], ["/staff/salary", true]])(
  "keeps the default sign-in for %s when chat resume is unavailable", (entry, enabled) => {
    session.enabled = Boolean(enabled);
    render(<App entry={String(entry)}/>);
    expect(screen.getByTestId("location").textContent).toBe("/auth");
  }
);
