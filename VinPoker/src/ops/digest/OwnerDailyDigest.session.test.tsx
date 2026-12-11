// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useLayoutEffect } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  read: vi.fn(), clubs: vi.fn(),
  user: { id: "owner-a" },
  session: { access_token: "test-session-a" },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, session: state.session, isClubOwner: true, loading: false }) }));
vi.mock("@/ops/auth/OpsAuthProvider", () => ({ useOpsAuth: () => ({ session: state.session }) }));
vi.mock("@/ops/auth/OpsCapabilityProvider", () => ({ useOpsCapabilities: () => ({
  refresh: vi.fn(), moduleClubIds: () => ["10000000-0000-4000-8000-000000000001"],
  clubs: [{ id: "10000000-0000-4000-8000-000000000001", name: "TEST A" }], loading: false,
}) }));
vi.mock("@/ops/workspace/OpsWorkspaceProvider", () => ({ useOpsWorkspace: () => ({ selectedClubId: "10000000-0000-4000-8000-000000000001" }) }));
vi.mock("./OwnerDigestAiPanel", () => ({ OwnerDigestAiPanel: () => null }));
vi.mock("./ownerDailyDigestFixtures", async original => ({
  ...await original<object>(),
  ownerDailyDigestFixtureSource: { getLatest: state.read },
  ownerDailyDigestFixtureClubScopeSource: { listClubs: state.clubs },
}));
import OwnerDailyDigest from "@/pages/OwnerDailyDigest";
import OpsOwnerDailyDigest from "./OpsOwnerDailyDigest";
const fixtures = await vi.importActual<typeof import("./ownerDailyDigestFixtures")>("./ownerDailyDigestFixtures");
const club = fixtures.OWNER_DIGEST_TEST_CLUB_A;
const report = await fixtures.ownerDailyDigestFixtureSource.getLatest({ clubId: club });
beforeEach(() => {
  state.user = { id: "owner-a" };
  state.session = { access_token: "test-session-a" };
  state.read.mockReset().mockResolvedValue(report);
  state.clubs.mockReset().mockResolvedValue([{ id: club, name: "TEST A" }]);
});
afterEach(cleanup);

// A layout observer sees the committed DOM before passive effects can hide it.
// Checking only after rerender would miss a stale report painted at the boundary.
function BoundaryObserver({ observe }: { observe: () => void }) {
  useLayoutEffect(observe);
  return null;
}
it.each(["primary-actor", "primary-session", "ops-session"] as const)(
  "%s retires the previous report in the first commit after identity changes",
  async kind => {
    const frames: boolean[] = [];
    let observe = false;
    const ui = () => <MemoryRouter initialEntries={[`/daily-digest?club=${club}`]}>
      {kind.startsWith("primary") ? <OwnerDailyDigest /> : <OpsOwnerDailyDigest />}
      <BoundaryObserver observe={() => {
        if (observe) frames.push(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" }) !== null);
      }} />
    </MemoryRouter>;
    const mounted = render(ui());
    await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
    const oldReads = state.read.mock.calls.length;
    state.read.mockImplementation(() => new Promise(() => {}));
    state.clubs.mockImplementation(() => new Promise(() => {}));
    if (kind === "primary-actor") state.user = { id: "owner-b" };
    else state.session = { access_token: "test-session-b" };
    observe = true;
    mounted.rerender(ui());
    expect(frames.length).toBeGreaterThan(0);
    expect(frames).not.toContain(true);
    expect(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" })).toBeNull();
    if (kind === "ops-session") await waitFor(() => expect(state.read.mock.calls.length).toBeGreaterThan(oldReads));
  },
);
