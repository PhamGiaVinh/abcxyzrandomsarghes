import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SeatReceiptDialog } from "./SeatReceiptDialog";

const client = vi.hoisted(() => ({ rpc: vi.fn(), functions: { invoke: vi.fn() } }));
vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({ useSupabaseClient: () => client }));
const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
  receiptCode: "OLD", qrValue: "OLD", cashierScope: { registrationId: "reg", clubId: "club", tournamentId: "tour" } };
const row = { id: "reg", tournament_id: "tour", receipt_code: "NEW", table_number: 3, seat_number: 4,
  status: "confirmed", receipt_is_historical: false };
function show(overrides = {}, historical = false) {
  client.functions.invoke.mockResolvedValue({ data: { receipt: {
    registration_id: "reg", receipt_code: "NEW", qr_value: "NEW", payment_state: "confirmed", status: "confirmed",
    club: { name: "TEST", address: null, logo_url: null }, player_name: "TEST", tournament_name: "TEST",
    completed_at: null, completed_at_source: null, reference_code: null, total_pay: 100, starting_stack: 500,
    table_number: 3, seat_number: 4,
  } } });
  client.rpc.mockReturnValue({ abortSignal: async () => ({ data: { ok: true, rows: [{ ...row, ...overrides }] } }) });
  render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={historical ? { ...receipt, receiptCode: "NEW", cashierScope: { ...receipt.cashierScope, historical } } : receipt} />);
}
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

it("refreshes the QR by registration and refuses a second move before print", async () => {
  const win = { close: vi.fn(), document: { write: vi.fn() } };
  vi.spyOn(window, "open").mockReturnValue(win as unknown as Window);
  show();
  expect(screen.queryByText("OLD")).toBeNull();
  expect(await screen.findByText("NEW")).toBeVisible();
  expect(document.querySelector("svg[height='150']")).toBeTruthy();
  expect(client.functions.invoke).toHaveBeenCalledWith("get-buyin-receipt", expect.objectContaining({ body: { registration_id: "reg" } }));
  expect(client.rpc).toHaveBeenCalledWith("cashier_tour_worklist_v1", expect.objectContaining({ p_query: "reg", p_club_id: "club", p_tournament_id: "tour" }));
  client.rpc.mockReturnValue({ abortSignal: async () => ({ data: { ok: true, rows: [{ ...row, seat_number: 5 }] } }) });
  fireEvent.click(screen.getByRole("button", { name: /^In$/i }));
  await screen.findByRole("alert");
  expect(win.document.write).not.toHaveBeenCalled();
  expect(win.close).toHaveBeenCalled();
});
it.each([{ tournament_id: "other" }, { id: "other" }, { receipt_is_historical: true }, { status: "cancelled" }])(
  "withholds unverifiable cashier receipts %j", async change => {
    show(change);
    await screen.findByRole("alert");
    expect(screen.queryByText(/^(OLD|NEW)$/)).toBeNull();
    expect(screen.getByRole("button", { name: /^In$/i })).toBeDisabled();
  });

it("labels terminal history without exposing an active seat QR", async () => {
  show({ receipt_is_historical: true }, true);
  expect(await screen.findByText(/Phiếu lịch sử/)).toBeVisible();
  expect(client.functions.invoke).toHaveBeenCalledWith("get-buyin-receipt", expect.objectContaining({ body: { receipt_code: "NEW" } }));
  expect(document.querySelector("svg[height='150']")).toBeNull();
});
