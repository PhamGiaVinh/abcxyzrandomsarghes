import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ rpc: vi.fn(), insertNotice: vi.fn(), from: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "test-cashier" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc, from: mock.from } }));
vi.mock("@/components/cashier/registrations/ConfirmPaymentDialog", () => ({
  ConfirmPaymentDialog: ({ open, onConfirm }: { open: boolean; onConfirm: (mode: string) => void }) =>
    open ? <button onClick={() => onConfirm("random_balanced")}>Commit TEST confirmation</button> : null,
}));
vi.mock("@/components/cashier/registrations/CancelRegistrationDialog", () => ({ CancelRegistrationDialog: () => null }));
vi.mock("@/components/cashier/registrations/VoidRegistrationDialog", () => ({ VoidRegistrationDialog: () => null }));
vi.mock("@/components/tournament/seat/SeatReceiptDialog", () => ({
  SeatReceiptDialog: ({ open, receipt }: { open: boolean; receipt: { receiptCode: string } | null }) =>
    open ? <div role="status">Issued {receipt?.receiptCode}</div> : null,
}));
import { TournamentRegistrationsTab } from "./TournamentRegistrationsTab";
afterEach(cleanup);
it("shows the authoritative receipt without a browser write to another user's inbox", async () => {
  const row = { id: "test-reg", player_id: "test-player", tournament_id: "test-tour", club_id: "test-club",
    reference_code: "TEST-REF", total_pay: 560000, buy_in: 500000, platform_fixed_fee: 0, status: "pending",
    committed_at: "2026-12-07T01:00:00Z", transfer_proof_image_url: null, transfer_proof_submitted: false,
    player: { display_name: "TEST player", phone: null }, tournament: { name: "TEST tour", start_time: "2026-12-07T01:00:00Z" } };
  mock.insertNotice.mockResolvedValue({ error: { code: "42501" } });
  mock.rpc.mockResolvedValue({ data: { ok: true, receipt_code: "TEST-RECEIPT", table_number: 2, seat_number: 3, starting_stack: 10000 }, error: null });
  mock.from.mockImplementation((table: string) => {
    if (table === "notifications") return { insert: mock.insertNotice };
    const q = { select: () => q, order: () => q, limit: () => q, in: () => q, eq: () => q,
      then: (resolve: (value: unknown) => void) => Promise.resolve({ data: [row], error: null }).then(resolve) };
    return q;
  });
  render(<TournamentRegistrationsTab clubIds={["test-club"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Xác nhận" }));
  fireEvent.click(screen.getByRole("button", { name: "Commit TEST confirmation" }));
  await screen.findByText("Issued TEST-RECEIPT");
  await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith("confirm_registration_and_assign_seat", {
    p_registration_id: "test-reg", p_actor_user_id: "test-cashier", p_draw_mode: "random_balanced",
  }));
  expect(mock.insertNotice).not.toHaveBeenCalled();
});
