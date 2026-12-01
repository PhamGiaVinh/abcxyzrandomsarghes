import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ loading: false, rolesLoading: false, isAdmin: false, isClubAdmin: false, isClubOwner: false }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { seriesDecisionLog: true, seriesDecisionPacketV1: true } }));
vi.mock("@/components/series-intelligence/SeriesCaptureConsole", () => ({ SeriesCaptureConsole: () => <div>capture</div> }));
vi.mock("@/components/series-intelligence/DecisionRoomV1", () => ({ DecisionRoomV1: () => <div>verified decision room</div> }));
import SeriesDecisionLogAdmin from "./SeriesDecisionLogAdmin";

const view = () => <MemoryRouter initialEntries={["/series"]}><Routes>
  <Route path="/series" element={<SeriesDecisionLogAdmin />} />
  <Route path="/" element={<div>home redirect</div>} />
</Routes></MemoryRouter>;

beforeEach(() => Object.assign(auth, { loading: false, rolesLoading: false, isAdmin: false, isClubAdmin: false, isClubOwner: false }));

describe("Series decision log role readiness", () => {
  it("waits for server-backed owner lookup before redirecting or showing the room", () => {
    auth.rolesLoading = true;
    const result = render(view());
    expect(screen.queryByText("home redirect")).toBeNull();
    expect(screen.queryByText("verified decision room")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Đang xác minh quyền CLB");
    auth.rolesLoading = false;
    auth.isClubOwner = true;
    result.rerender(view());
    expect(screen.getByText("verified decision room")).toBeInTheDocument();
  });

  it("still denies a resolved unauthorized account", () => {
    render(view());
    expect(screen.getByText("home redirect")).toBeInTheDocument();
    expect(screen.queryByText("verified decision room")).toBeNull();
  });
});
