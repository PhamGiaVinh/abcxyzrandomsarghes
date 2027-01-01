import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ServiceLocation } from "./ServiceLocation";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
it("clears prior location on moved seat, stale response and club switch", async () => {
  const view = render(<ServiceLocation club="a" order="x" status="pending" />);
  const click = () => fireEvent.click(screen.getByRole("button"));
  const data = {
    order: "x",
    status: "pending",
    destination: "current",
    tableNumber: 7,
    seatNumber: 4,
  };
  rpc.mockResolvedValueOnce({ data });
  click();
  await screen.findByText(/Bàn 7 · Ghế 4/);
  expect(rpc).toHaveBeenCalledWith("assistant_fnb_service_location", {
    p_club: "a",
    p_order: "x",
  });
  for (
    const patch of [{ destination: "review" }, { order: "y" }, {
      status: "paid",
    }]
  ) {
    rpc.mockResolvedValueOnce({ data: { ...data, ...patch } });
    click();
    await screen.findByText(/Không giao theo ghế cũ/);
    expect(screen.queryByText(/Bàn 7/)).toBeNull();
  }
  rpc.mockResolvedValueOnce({ data });
  click();
  await screen.findByText(/Bàn 7/);
  view.rerender(<ServiceLocation club="b" order="y" status="pending" />);
  expect(screen.queryByText(/Bàn 7/)).toBeNull();
});
it("expires a seat 15s from the click even when the reply took 14s", async () => {
  vi.useFakeTimers();
  try {
    const view = render(<ServiceLocation club="a" order="x" status="paid" />);
    rpc.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(current), 14000)));
    fireEvent.click(screen.getByRole("button"));
    await act(() => vi.advanceTimersByTimeAsync(14000));
    expect(screen.getByText(/Bàn 7 · Ghế 4/)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByText(/Bàn 7/)).toBeNull();
    view.unmount();
  } finally {
    vi.useRealTimers();
  }
});

const current = { data: { order:"x", status:"paid", destination:"current", tableNumber:7, seatNumber:4 } };
it.each(["timeout", "pagehide", "visibilitychange"])("discards delayed coordinates after %s, including after retry", async reason => {
  vi.useFakeTimers();
  try {
    render(<ServiceLocation club="a" order="x" status="paid" />);
    let reply!: (value: typeof current) => void;
    rpc.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    const button = screen.getByRole("button");
    fireEvent.click(button);
    if (reason === "timeout") await act(() => vi.advanceTimersByTimeAsync(15000));
    else fireEvent(reason === "pagehide" ? window : document, new Event(reason));
    expect(button).toBeEnabled();
    rpc.mockResolvedValueOnce({ data: { ...current.data, destination:"review" } });
    await act(async () => { fireEvent.click(button); });
    await act(async () => { reply(current); });
    expect(screen.queryByText(/Bàn 7/)).toBeNull();
    expect(screen.getByText(/Không giao theo ghế cũ/)).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});
it("removes a verified seat when the page leaves the foreground", async () => {
  render(<ServiceLocation club="a" order="x" status="paid" />);
  rpc.mockResolvedValueOnce(current);
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText(/Bàn 7/);
  fireEvent(document, new Event("visibilitychange"));
  expect(screen.queryByText(/Ghế 4/)).toBeNull();
});
