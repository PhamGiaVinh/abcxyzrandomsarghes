import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import SeriesIntelligence from "./SeriesIntelligence";

vi.mock("@/components/series-intelligence/OwnerCommandCenter", () => ({ OwnerCommandCenter: () => null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "owner" }, isClubOwner: true, loading: false }) }));
const flags = vi.hoisted(() => ({ forwardLayerMonteCarlo: true, seriesTurnoutForecast: true }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: flags }));
vi.mock("@/components/series-intelligence/TurnoutForecastPanel", () => ({
  TurnoutForecastPanel: ({ onForecastFeed }: { onForecastFeed: (feed: object) => void }) =>
    <button onClick={() => onForecastFeed({})}>Gửi dự báo thử</button>,
}));
vi.mock("@/components/series-intelligence/MonteCarloPanel", () => ({
  MonteCarloPanel: ({ forecastFeed }: { forecastFeed?: object }) =>
    <div>{forecastFeed ? "Có dự báo thử" : "Không có dự báo thử"}<input aria-label="Kịch bản" /></div>,
}));

beforeEach(() => { flags.seriesTurnoutForecast = true; });
const view = () => render(<MemoryRouter><SeriesIntelligence /></MemoryRouter>);
it("withdraws the feed immediately without resetting the simulation or reusing stale data", () => {
  view();
  const toggle = screen.getByLabelText("Dự báo lượt tham dự");
  fireEvent.change(screen.getByLabelText("Kịch bản"), { target: { value: "123" } });
  fireEvent.click(screen.getByText("Gửi dự báo thử"));
  expect(screen.getByText("Có dự báo thử")).toBeTruthy();
  fireEvent.click(toggle);
  expect(screen.queryByText("Gửi dự báo thử")).toBeNull();
  expect(screen.getByText("Không có dự báo thử")).toBeTruthy();
  expect(screen.getByDisplayValue("123")).toBeTruthy();
  fireEvent.click(toggle);
  expect(screen.getByText("Gửi dự báo thử")).toBeTruthy();
  expect(screen.getByText("Không có dự báo thử")).toBeTruthy();
});

it("respects the global off switch", () => {
  flags.seriesTurnoutForecast = false;
  view();
  expect(screen.queryByLabelText("Dự báo lượt tham dự")).toBeNull();
  expect(screen.queryByText("Gửi dự báo thử")).toBeNull();
});
