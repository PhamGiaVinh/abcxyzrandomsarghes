import { fireEvent, render, screen } from "@testing-library/react";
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
