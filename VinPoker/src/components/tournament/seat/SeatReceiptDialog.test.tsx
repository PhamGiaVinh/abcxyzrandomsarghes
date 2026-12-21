import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeatReceiptDialog } from "./SeatReceiptDialog";
const mocks = vi.hoisted(() => ({ floor: vi.fn(), canvas: vi.fn(), save: vi.fn(), client: {}, receipt: vi.fn() }));
vi.mock("./floorSeatTicketCore", () => ({ fetchFloorSeatTicketWithClient: mocks.floor }));
vi.mock("html2canvas", () => ({ default: mocks.canvas }));
vi.mock("jspdf", () => ({ jsPDF: class { addImage() {} save = mocks.save; } }));

vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({
  useSupabaseClient: () => mocks.client,
}));
vi.mock("./buyinReceiptCore", () => ({
  fetchBuyinReceiptWithClient: mocks.receipt,
  toSeatReceiptData: (snapshot: unknown) => snapshot,
}));

describe("SeatReceiptDialog printing", () => {
  beforeEach(() => { mocks.receipt.mockReset().mockResolvedValue(null); mocks.floor.mockReset(); mocks.canvas.mockReset(); mocks.save.mockReset(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("writes a static HTML title and assigns a historical code only as text", () => {
    const document = { write: vi.fn(), close: vi.fn(), title: "" };
    const printWindow = { document, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
    const historicalCode = '</title><script>window.bad=1</script><title>';

    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={{
      tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "SEAT-QR", qrValue: "SEAT-QR", confirmationCode: historicalCode,
    }} />);
    fireEvent.click(screen.getByRole("button", { name: /^In$/i }));

    expect(document.write).toHaveBeenCalledWith(expect.stringContaining("<title>Buy-in Receipt</title>"));
    expect(document.write.mock.calls[0][0]).not.toContain(historicalCode);
    expect(document.title).toBe(historicalCode);
  });

  it("never prints an unverified or superseded floor ticket using the fallback", async () => {
    mocks.floor.mockRejectedValue(new Error("ticket_not_current"));
    const open = vi.spyOn(window, "open");
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={{
      tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "SEAT-QR", qrValue: "SEAT-QR", startingStack: 10000,
      floorSeatContext: { actorId: "actor", tournamentId: "tour", entryId: "entry" },
    }} />);
    try {
      expect(await screen.findByRole("alert")).toHaveTextContent("ticket_not_current");
      expect(screen.getByRole("button", { name: /^In$/i })).toBeDisabled();
      expect(screen.getByRole("button", { name: /PDF/ })).toBeDisabled();
      expect(open).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it("uses server stack-at-issue and rejects an old actor's late proof", async () => {
    let finishOld!: (value: unknown) => void;
    mocks.floor.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockResolvedValueOnce({ tournamentName: "TEST", playerName: "TEST", tableNumber: 2, seatNumber: 3,
        receiptCode: "NEW", qrValue: "NEW", startingStack: 20000 });
    const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "OLD", qrValue: "OLD", startingStack: 10000,
      floorSeatContext: { actorId: "actor-a", tournamentId: "tour", entryId: "entry" } };
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      expect(screen.getByRole("button", { name: /^In$/i })).toBeDisabled();
      view.rerender(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={{ ...receipt, receiptCode: "NEW",
        floorSeatContext: { ...receipt.floorSeatContext, actorId: "actor-b" } }} />);
      await waitFor(() => expect(mocks.floor).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled());
      await act(async () => { finishOld({ ...receipt, startingStack: 30000 }); });
      expect(screen.getByText("NEW")).toBeInTheDocument();
      expect(screen.queryByText("OLD")).not.toBeInTheDocument();
    } finally { view.unmount(); }
  });

  it("rechecks a floor ticket at export and closes the blank window if it became invalid", async () => {
    const floorSeatContext = { actorId: "actor", tournamentId: "tour", entryId: "entry" };
    const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "SEAT-QR", qrValue: "SEAT-QR", startingStack: 20000, floorSeatContext };
    mocks.floor.mockResolvedValueOnce(receipt).mockRejectedValueOnce(new Error("ticket_not_current"));
    const printWindow = { document: { write: vi.fn(), close: vi.fn(), title: "" }, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await waitFor(() => expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: /^In$/i }));
      expect(await screen.findByRole("alert")).toHaveTextContent("ticket_not_current");
      expect(printWindow.close).toHaveBeenCalledTimes(1);
      expect(printWindow.document.write).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: /^In$/i })).toBeDisabled();
    } finally { view.unmount(); }
  });

  it("does not save a PDF after unmount while capture is pending", async () => {
    const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "CODE", qrValue: "CODE", startingStack: 20000,
      floorSeatContext: { actorId: "actor", tournamentId: "tour", entryId: "entry" } };
    mocks.floor.mockResolvedValue(receipt);
    let finishCapture!: (value: unknown) => void;
    mocks.canvas.mockImplementation(() => new Promise((resolve) => { finishCapture = resolve; }));
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await waitFor(() => expect(screen.getByRole("button", { name: /PDF/ })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: /PDF/ }));
      await waitFor(() => expect(mocks.canvas).toHaveBeenCalledTimes(1));
      view.unmount();
      await act(async () => { finishCapture({ width: 100, height: 100, toDataURL: () => "data:image/png;base64,TEST" }); });
      expect(mocks.save).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it("does not let an old export denial poison a reopened same-scope proof", async () => {
    const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "CODE", qrValue: "CODE", startingStack: 20000,
      floorSeatContext: { actorId: "actor", tournamentId: "tour", entryId: "entry" } };
    let rejectOld!: (error: Error) => void;
    mocks.floor.mockResolvedValueOnce(receipt)
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectOld = reject; }))
      .mockResolvedValueOnce(receipt);
    const printWindow = { document: { write: vi.fn(), close: vi.fn(), title: "" }, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await waitFor(() => expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: /^In$/i }));
      await waitFor(() => expect(mocks.floor).toHaveBeenCalledTimes(2));
      view.rerender(<SeatReceiptDialog open={false} onOpenChange={vi.fn()} receipt={receipt} />);
      view.rerender(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
      await waitFor(() => expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled());
      await act(async () => { rejectOld(new Error("old-export-error")); });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled();
      expect(printWindow.close).toHaveBeenCalledTimes(1);
      expect(printWindow.document.write).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it.each(["reopen", "unmount"])("does not print a delayed window from an old dialog lifetime: %s", async (action) => {
    const receipt = { tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "CODE", qrValue: "CODE", startingStack: 20000,
      floorSeatContext: { actorId: "actor", tournamentId: "tour", entryId: "entry" } };
    mocks.floor.mockResolvedValue(receipt);
    const printWindow = { document: { write: vi.fn(), close: vi.fn(), title: "" }, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await waitFor(() => expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: /^In$/i }));
      await waitFor(() => expect(printWindow.document.write).toHaveBeenCalledTimes(1));
      if (action === "reopen") {
        view.rerender(<SeatReceiptDialog open={false} onOpenChange={vi.fn()} receipt={receipt} />);
        view.rerender(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
      } else view.unmount();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
      expect(printWindow.print).not.toHaveBeenCalled();
      expect(printWindow.close).toHaveBeenCalledTimes(1);
    } finally { view.unmount(); }
  });
});


describe("live buy-in receipt freshness", () => {
  const receipt = { registration_id: "reg", registrationId: "reg", tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
    receiptCode: "LIVE", qrValue: "LIVE", totalPay: 510000, status: "confirmed" };
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  it("refreshes a server-backed confirmed receipt after the cashier refunds it", async () => {
    vi.useFakeTimers(); mocks.receipt.mockReset().mockResolvedValueOnce(receipt).mockResolvedValue({ ...receipt, status: "refunded" });
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await act(async () => {});
      expect(screen.getByText("Đã xác nhận", { exact: true })).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByText("Đã hoàn tiền", { exact: true })).toBeInTheDocument();
      expect(screen.queryByText("Đã xác nhận", { exact: true })).not.toBeInTheDocument();
    } finally { view.unmount(); }
  });
  it("hides unverified live QR and disables export when a refresh is unavailable", async () => {
    vi.useFakeTimers(); mocks.receipt.mockReset().mockResolvedValueOnce(receipt).mockResolvedValue(null);
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await act(async () => {});
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.queryByText("Đã xác nhận", { exact: true })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^In$/i })).toBeDisabled();
      expect(screen.getByRole("button", { name: /PDF/ })).toBeDisabled();
    } finally { view.unmount(); }
  });
  it("rechecks live status before export and refuses a stale confirmed print", async () => {
    mocks.receipt.mockReset().mockResolvedValueOnce(receipt).mockResolvedValue({ ...receipt, status: "refunded" });
    const printWindow = { document: { write: vi.fn(), close: vi.fn(), title: "" }, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
    const view = render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={receipt} />);
    try {
      await act(async () => {});
      fireEvent.click(screen.getByRole("button", { name: /^In$/i }));
      await act(async () => {});
      expect(printWindow.close).toHaveBeenCalled();
      expect(printWindow.document.write).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toBeInTheDocument();
    } finally { view.unmount(); }
  });
  it.each([false,true])('compares server funding facts by value before printing; changed=%s',async changed=>{
    const funding={intent_id:'55555555-5555-4555-8555-555555555555',received:560000,applied:510000,unallocated:50000,
      returned_unallocated_amount:0,refunded_amount:0,net_received:560000,net_applied:510000};
    const original={...receipt,funding};
    const latest={...original,funding:changed?{...funding,unallocated:0,returned_unallocated_amount:50000,net_received:510000}:{...funding}};
    mocks.receipt.mockReset().mockResolvedValueOnce(original).mockResolvedValue(latest);
    const printWindow={document:{write:vi.fn(),close:vi.fn(),title:''},focus:vi.fn(),print:vi.fn(),close:vi.fn()};
    vi.spyOn(window,'open').mockReturnValue(printWindow as unknown as Window);
    const view=render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={original}/>);
    try{
      await act(async()=>{});fireEvent.click(screen.getByRole('button',{name:/^In$/i}));await act(async()=>{});
      if(changed){expect(printWindow.document.write).not.toHaveBeenCalled();expect(printWindow.close).toHaveBeenCalled();}
      else{expect(printWindow.document.write).toHaveBeenCalledTimes(1);expect(printWindow.close).not.toHaveBeenCalled();}
    }finally{view.unmount();}
  });

  it("places only the newly verified seat in the player dialog description", async () => {
    const receipt={registrationId:"reg",receiptCode:"CODE",qrValue:"CODE",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    mocks.receipt.mockResolvedValue({...receipt,registration_id:"reg",status:"confirmed",payment_state:"confirmed",tableNumber:3,seatNumber:7});
    render(<SeatReceiptDialog open playerView receipt={receipt} onOpenChange={vi.fn()} />);
    await waitFor(()=>expect(screen.getByRole("dialog")).toHaveAccessibleDescription("Bàn 3 · Ghế 7"));
  });
  it("hides the player ticket when the second read reports a refund", async () => {
    const receipt={registrationId:"reg",receiptCode:"CODE",qrValue:"CODE",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    mocks.receipt.mockResolvedValue({...receipt,registration_id:"reg",status:"confirmed",payment_state:"refunded"});
    render(<SeatReceiptDialog open playerView receipt={receipt} onOpenChange={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Bàn 1 · Ghế 2")).toBeNull();
  });
});
