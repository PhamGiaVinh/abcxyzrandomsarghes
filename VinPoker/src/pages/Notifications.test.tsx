import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Notifications from "./Notifications";

const inbox = vi.hoisted(() => ({
  items: [], unreadCount: 0, loading: false, refresh: vi.fn(),
}));
vi.mock("@/hooks/useNotifications", () => ({ useNotifications: () => inbox }));

const page = () => <MemoryRouter><Notifications /></MemoryRouter>;
beforeEach(() => {
  vi.useFakeTimers();
  inbox.refresh.mockReset().mockResolvedValue(undefined);
  inbox.loading = false;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("recovers missed deliveries while the inbox stays open and stops on unmount", async () => {
  const view = render(page());
  expect(inbox.refresh).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(inbox.refresh).toHaveBeenCalledTimes(1);
  view.unmount();
  window.dispatchEvent(new Event("focus"));
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(inbox.refresh).toHaveBeenCalledTimes(1);
});

it("skips hidden or offline reads and coalesces resume events", async () => {
  const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  render(page());
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  online.mockReturnValue(false);
  visible.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(inbox.refresh).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("focus"));
  document.dispatchEvent(new Event("visibilitychange"));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(inbox.refresh).toHaveBeenCalledTimes(1);
});

it("does not interrupt an active read and uses the current account on return", async () => {
  inbox.loading = true;
  const view = render(page());
  window.dispatchEvent(new Event("focus"));
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  const previous = inbox.refresh;
  inbox.refresh = vi.fn().mockResolvedValue(undefined);
  inbox.loading = false;
  view.rerender(page());
  window.dispatchEvent(new Event("focus"));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(previous).not.toHaveBeenCalled();
  expect(inbox.refresh).toHaveBeenCalledTimes(1);
});
