import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SeatDrawDialog } from "./SeatDrawDialog";

const drawRpc = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "floor-test" } }) }));
vi.mock("@/components/tournament/seat/SeatReceiptDialog", () => ({ SeatReceiptDialog: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: drawRpc,
    from: (table: string) => {
      const rows = table === "tournament_tables" ? [{ id: "t", status: "active", table_id: "t", max_seats: 9 }] : [];
      const query = Object.assign(Promise.resolve({ data: rows, error: null }), {
        select: () => query,
        eq: () => query,
      });
      return query;
    },
  },
}));

it("keeps a committed result visible and skips the next draw if Cashier flags it mid-batch", async () => {

  let complete!: (result: unknown) => void;
  drawRpc.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  const reviewIds = new Set<string>();
  render(<SeatDrawDialog open onOpenChange={() => {}} onDone={() => {}} onSubmit={() => {}}
    needsCashierReview={id => reviewIds.has(id)} tournamentId="tourA" tournamentName="TEST" tournamentDate={null}
    registrations={["A", "B"].map(id => ({ id, reference_code: id, player_name: id }))} />);
  await screen.findByText(/Đủ chỗ:/);
  fireEvent.click(screen.getByRole("button", { name: /Bốc thăm.*2 người/i }));
  await waitFor(() => expect(drawRpc).toHaveBeenCalledTimes(1));
  reviewIds.add("B");
  await act(async () => complete({ data: { ok: true, table_number: 1, seat_number: 2, receipt_code: "receipt-A" }, error: null }));
  expect(await screen.findByText(/Đối chiếu mã đăng ký với Thu ngân/)).toBeInTheDocument();
  expect(drawRpc).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Đóng" })).toBeEnabled();
});
