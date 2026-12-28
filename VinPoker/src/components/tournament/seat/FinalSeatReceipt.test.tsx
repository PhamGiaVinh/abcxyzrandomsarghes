import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinalSeatReceipt } from "./FinalSeatReceipt";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const props = {
  tournamentId: "e37c07ea-8a72-41fe-ad3a-8207d1a41991",
  actorId: "935da0e8-0194-4916-8029-287f763f1000",
  name: "TEST Final",
};
const ticket = { playerId: props.actorId, tournamentId: props.tournamentId,
  receiptCode: "FD-TEST", tableNumber: 1, seatNumber: 5, seedStack: 20000 };
const respond = (data: unknown) => rpc.mockReturnValueOnce({ abortSignal: async () => ({ data, error: null }) });
afterEach(() => { cleanup(); rpc.mockReset(); });

it("reads the current seat again on reopen and hides an expired QR", async () => {
  respond(ticket);
  respond(null);
  render(<FinalSeatReceipt {...props} />);
  fireEvent.click(screen.getByText("Xem phiếu ghế Final Day"));
  expect(await screen.findByText("Bàn 1 · Ghế 5")).toBeTruthy();
  expect(screen.getByText(/20\.000/)).toBeTruthy();
  expect(rpc).toHaveBeenCalledWith("my_final_receipt_v1", { p_tournament_id: props.tournamentId });
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(screen.getByText("Xem phiếu ghế Final Day"));
  expect(await screen.findByText(/Chưa có phiếu/)).toBeTruthy();
  expect(screen.queryByText("Bàn 1 · Ghế 5")).toBeNull();
});

it.each(["playerId", "tournamentId"])("rejects a mismatched %s and allows retry", async field => {
  respond({ ...ticket, [field]: "309cb5a3-df2f-4f4e-90e9-bf80dfe26326" });
  respond(ticket);
  render(<FinalSeatReceipt {...props} />);
  fireEvent.click(screen.getByText("Xem phiếu ghế Final Day"));
  fireEvent.click(await screen.findByText("Thử lại"));
  expect(await screen.findByText("Bàn 1 · Ghế 5")).toBeTruthy();
});
