import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeatReceiptDialog } from "./SeatReceiptDialog";
const mocks = vi.hoisted(() => ({ floor: vi.fn(), canvas: vi.fn(), save: vi.fn(), client: { functions: { invoke: vi.fn() } } }));
vi.mock("./floorSeatTicketCore", () => ({ fetchFloorSeatTicketWithClient: mocks.floor }));
vi.mock("html2canvas", () => ({ default: mocks.canvas }));
vi.mock("jspdf", () => ({ jsPDF: class { addImage() {} save = mocks.save; } }));

vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({
  useSupabaseClient: () => mocks.client,
}));
describe("SeatReceiptDialog printing", () => {
  beforeEach(() => { mocks.client.functions.invoke.mockReset(); mocks.floor.mockReset(); mocks.canvas.mockReset(); mocks.save.mockReset(); });
  afterEach(() => { vi.restoreAllMocks(); });

  const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
    receiptCode: "SEAT-QR", qrValue: "SEAT-QR" };
  const verified = (reference = "REG") => ({ data: { receipt: {
    registration_id: "registration", reference_code: reference, receipt_code: "SEAT-QR", qr_value: "SEAT-QR",
    status: "confirmed", payment_state: "confirmed", player_name: "TEST", tournament_name: "TEST",
    table_number: 1, seat_number: 2, total_pay: 100000, starting_stack: 20000,
    club: { name: "Club", address: null, logo_url: null }, completed_at: null, completed_at_source: null,
  } }, error: null });
  const missing = { data: null, error: new Error("RECEIPT_NOT_FOUND") };

  it("withholds the original buy-in QR while pending and after denial until retry succeeds", async () => {
    mocks.client.functions.invoke.mockResolvedValueOnce(missing).mockResolvedValueOnce(verified());
    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    const print = screen.getByRole("button", { name: /^In$/i });
    expect(print).toBeDisabled();
    await screen.findByRole("alert");
    expect(screen.queryByText("TEST")).toBeNull();
    expect(screen.getByRole("button", { name: /PDF/i })).toBeDisabled();
    fireEvent.click(screen.getByText("Xác minh lại"));
    await waitFor(() => expect(print).toBeEnabled());
  });

  it.each([/^In$/i, /PDF/i])("blocks obsolete buy-in exports for %s", async (name) => {
    mocks.client.functions.invoke.mockResolvedValueOnce(verified()).mockResolvedValueOnce(missing);
    const popup = { close: vi.fn(), document: { write: vi.fn(), close: vi.fn() }, focus: vi.fn(), print: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    const button = screen.getByRole("button", { name });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await screen.findByRole("alert");
    expect(button).toBeDisabled();
    expect(popup.document.write).not.toHaveBeenCalled();
    expect(mocks.canvas).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    if (name.test("In")) expect(popup.close).toHaveBeenCalledOnce();
  });

  it("refuses to print a changed seat even when the receipt code is unchanged", async () => {
    const moved = verified();
    moved.data.receipt.seat_number = 4;
    mocks.client.functions.invoke.mockResolvedValueOnce(verified()).mockResolvedValueOnce(moved);
    const popup = { close: vi.fn(), document: { write: vi.fn() } };
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    const button = screen.getByRole("button", { name: /^In$/i });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await screen.findByRole("alert");
    expect(popup.close).toHaveBeenCalledOnce();
    expect(popup.document.write).not.toHaveBeenCalled();
  });

  it("does not export or fall back to printing when a seat is retired during capture", async () => {
    mocks.client.functions.invoke.mockResolvedValue(verified());
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    let finish!: (value: unknown) => void;
    mocks.canvas.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    const pdf = screen.getByRole("button", { name: /PDF/i });
    await waitFor(() => expect(pdf).toBeEnabled());
    fireEvent.click(pdf);
    await waitFor(() => expect(mocks.canvas).toHaveBeenCalledOnce());
    mocks.client.functions.invoke.mockResolvedValue(missing);
    await act(async () => finish({ width: 120, height: 300, toDataURL: () => "data:image/png;base64,AA==" }));
    await screen.findByRole("alert");
    expect(mocks.save).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("keeps the print lock until the delayed print runs", async () => {
    mocks.client.functions.invoke.mockResolvedValue(verified());
    const popup = { close: vi.fn(), document: { write: vi.fn(), close: vi.fn() }, focus: vi.fn(), print: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    const print = screen.getByRole("button", { name: /^In$/i });
    await waitFor(() => expect(print).toBeEnabled());
    fireEvent.click(print);
    await waitFor(() => expect(popup.document.write).toHaveBeenCalledOnce());
    expect(print).toBeDisabled();
    fireEvent.click(print);
    expect(open).toHaveBeenCalledOnce();
    await waitFor(() => expect(popup.print).toHaveBeenCalledOnce());
    expect(print).toBeEnabled();
  });

});
