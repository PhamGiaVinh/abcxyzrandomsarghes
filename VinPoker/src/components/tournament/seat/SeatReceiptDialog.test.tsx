import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeatReceiptDialog } from "./SeatReceiptDialog";
const mocks = vi.hoisted(() => ({ worklist: vi.fn(), floor: vi.fn(), canvas: vi.fn(), save: vi.fn(), client: {rpc:vi.fn(),from:vi.fn()}, receipt: vi.fn() }));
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

  it("writes a static HTML title and assigns a historical code only as text", async () => {
    const document = { write: vi.fn(), close: vi.fn(), title: "" };
    const printWindow = { document, focus: vi.fn(), print: vi.fn(), close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
    const historicalCode = '</title><script>window.bad=1</script><title>';

    mocks.receipt.mockResolvedValue({ tournamentName:"TEST", playerName:"TEST", tableNumber:1, seatNumber:2,
      receiptCode:"SEAT-QR", qrValue:"SEAT-QR", confirmationCode:historicalCode });
    render(<SeatReceiptDialog open onOpenChange={vi.fn()} receipt={{
      tournamentName: "TEST", playerName: "TEST", tableNumber: 1, seatNumber: 2,
      receiptCode: "SEAT-QR", qrValue: "SEAT-QR", confirmationCode: historicalCode,
    }} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^In$/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /^In$/i }));

    await waitFor(() => expect(document.write).toHaveBeenCalledWith(expect.stringContaining("<title>Buy-in Receipt</title>")));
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

  const cashier = { ...receipt, cashierScope:{clubId:'club',tournamentId:'tour'}, payment_state:'confirmed',
    receipt_code:'LIVE',qr_value:'LIVE',table_number:1,seat_number:2 };
  beforeEach(() => {
    mocks.client.from.mockReset().mockImplementation(()=>{
      const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockReturnThis(),
        maybeSingle:vi.fn().mockResolvedValue({data:{seat_id:'current-seat'},error:null})};
      return query;
    });
    mocks.worklist.mockReset();
    mocks.receipt.mockReset();
    mocks.client.rpc.mockReset().mockImplementation(() => ({abortSignal: mocks.worklist}));
  });
  const list = (history:boolean,id='reg')=>({error:null,data:{ok:true,rows:[{id,tournament_id:'tour',status:'confirmed',
    receipt_code:'LIVE',table_number:1,seat_number:2,receipt_is_historical:history}]}});
  it('blocks a print when Floor busts the entry after opening the ticket',async()=>{
    mocks.receipt.mockResolvedValue(cashier);
    mocks.worklist.mockResolvedValueOnce(list(false)).mockResolvedValue(list(true));
    const popup={document:{write:vi.fn()},close:vi.fn()};
    vi.spyOn(window,'open').mockReturnValue(popup as unknown as Window);
    render(<SeatReceiptDialog open receipt={cashier} onOpenChange={vi.fn()}/>);
    await waitFor(()=>expect(document.querySelector('svg[width="150"]')).toBeTruthy());
    fireEvent.click(screen.getByRole('button',{name:/^In$/i}));
    await waitFor(()=>expect(popup.close).toHaveBeenCalled());
    expect(popup.document.write).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
  it('rechecks the seat after PDF capture and discards a stale image',async()=>{
    mocks.receipt.mockResolvedValue(cashier);
    mocks.worklist.mockResolvedValueOnce(list(false)).mockResolvedValueOnce(list(false)).mockResolvedValue(list(true));
    mocks.canvas.mockReset().mockResolvedValue({width:100,height:100,toDataURL:()=>'data:image/png;base64,TEST'});
    mocks.save.mockReset();
    render(<SeatReceiptDialog open receipt={cashier} onOpenChange={vi.fn()}/>);
    await waitFor(()=>expect(screen.getByRole('button',{name:/PDF/})).toBeEnabled());
    fireEvent.click(screen.getByRole('button',{name:/PDF/}));
    await screen.findByRole('alert');
    expect(mocks.canvas).toHaveBeenCalledTimes(1);
    expect(mocks.worklist).toHaveBeenCalledTimes(3);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('prints a retired seat only as history with a readable code and no seating QR',async()=>{
    mocks.receipt.mockResolvedValue(cashier);
    mocks.worklist.mockResolvedValue(list(true));
    const popup={document:{write:vi.fn(),close:vi.fn(),title:''},focus:vi.fn(),print:vi.fn(),close:vi.fn()};
    vi.spyOn(window,'open').mockReturnValue(popup as unknown as Window);
    render(<SeatReceiptDialog open receipt={{...cashier,seatHistory:true}} onOpenChange={vi.fn()}/>);
    await screen.findByText(/Phiếu lịch sử/i);
    expect(mocks.receipt).toHaveBeenCalledWith(mocks.client,{receiptCode:'LIVE'});
    fireEvent.click(screen.getByRole('button',{name:/^In$/i}));
    await waitFor(()=>expect(popup.document.write).toHaveBeenCalled());
    const html=popup.document.write.mock.calls[0][0];
    expect(html).toContain('Phiếu lịch sử');
    expect(html).toContain('LIVE');
    expect(html).not.toContain('<svg');
  });
  it('hides the seating QR when the cashier list returns another entry',async()=>{
    mocks.receipt.mockResolvedValue(cashier);
    mocks.worklist.mockResolvedValue(list(false,'other'));
    render(<SeatReceiptDialog open receipt={cashier} onOpenChange={vi.fn()}/>);
    await screen.findByRole('alert');
    expect(document.querySelector('svg[width="150"]')).toBeNull();
  });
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

  it('hides a confirmed QR when the player no longer has a seated entry',async()=>{
    const {cashierScope,...player}=cashier;
    mocks.receipt.mockResolvedValue(player);
    const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockReturnThis(),
      maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
    mocks.client.from.mockReturnValue(query);
    render(<SeatReceiptDialog open playerView receipt={player} onOpenChange={vi.fn()}/>);
    await screen.findByRole('alert');
    expect(mocks.client.from).toHaveBeenCalledWith('tournament_entries');
    expect(query.eq).toHaveBeenCalledWith('registration_id','reg');
    expect(query.eq).toHaveBeenCalledWith('status','seated');
    expect(query.eq).toHaveBeenCalledWith('seat_number',2);
    expect(document.querySelector('svg[width="150"]')).toBeNull();
  });
  it("refreshes the open player dialog after a move and drops a superseded ticket", async () => {
    vi.useFakeTimers();
    const original = {registrationId:"reg2",receiptCode:"OLD",qrValue:"OLD",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    const initial = {...original,registration_id:"reg2",status:"confirmed",payment_state:"confirmed",receipt_code:"OLD",qr_value:"OLD"};
    mocks.receipt.mockReset().mockResolvedValueOnce(initial).mockResolvedValueOnce({...initial,
      receiptCode:"NEW",qrValue:"NEW",receipt_code:"NEW",qr_value:"NEW",tableNumber:3,seatNumber:7})
      .mockResolvedValue({...initial, registration_id:"initial"});
    const view=render(<SeatReceiptDialog open playerView receipt={original} onOpenChange={vi.fn()} />);
    try {
      await act(async()=>{});
      expect(screen.getByRole("dialog")).toHaveAccessibleDescription("Bàn 1 · Ghế 2");
      await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
      expect(screen.getByRole("dialog")).toHaveAccessibleDescription("Bàn 3 · Ghế 7");
      expect(mocks.receipt).toHaveBeenLastCalledWith(mocks.client,{registrationId:"reg2"});
      await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByRole("button",{name:/PDF/})).toBeDisabled();
      expect(screen.queryByText("Bàn 3 · Ghế 7")).toBeNull();
    } finally { view.unmount(); }
  });

  it("resolves a moved player by registration and blocks printing after a further move", async () => {
    const original = {registrationId:"reg2",receiptCode:"OLD",qrValue:"OLD",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    const moved = {...original,registration_id:"reg2",status:"confirmed",payment_state:"confirmed",
      receiptCode:"NEW",qrValue:"NEW",receipt_code:"NEW",qr_value:"NEW",tableNumber:3,seatNumber:7};
    mocks.receipt.mockResolvedValueOnce(moved).mockResolvedValue({...moved,
      receiptCode:"NEXT",qrValue:"NEXT",receipt_code:"NEXT",qr_value:"NEXT",seatNumber:8});
    const popup={document:{write:vi.fn(),close:vi.fn(),title:''},focus:vi.fn(),print:vi.fn(),close:vi.fn()};
    vi.spyOn(window,'open').mockReturnValue(popup as unknown as Window);
    render(<SeatReceiptDialog open playerView receipt={original} onOpenChange={vi.fn()} />);
    await waitFor(()=>expect(screen.getByRole("dialog")).toHaveAccessibleDescription("Bàn 3 · Ghế 7"));
    expect(mocks.receipt).toHaveBeenNthCalledWith(1,mocks.client,{registrationId:"reg2"});
    fireEvent.click(screen.getByRole("button",{name:/^In$/i}));
    await waitFor(()=>expect(popup.close).toHaveBeenCalled());
    expect(mocks.receipt).toHaveBeenNthCalledWith(2,mocks.client,{registrationId:"reg2"});
    expect(popup.document.write).not.toHaveBeenCalled();
    expect(screen.queryByText("Bàn 3 · Ghế 7")).toBeNull();
  });

  it("resolves a cashier reprint by registration and blocks printing after a further move", async () => {
    const original = {registrationId:"reg2",receiptCode:"OLD",qrValue:"OLD",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    const moved = {...original,registration_id:"reg2",status:"confirmed",payment_state:"confirmed",
      table_number:3,seat_number:7,receiptCode:"NEW",qrValue:"NEW",receipt_code:"NEW",qr_value:"NEW",tableNumber:3,seatNumber:7};
    mocks.receipt.mockResolvedValueOnce(moved).mockResolvedValue({...moved,
      receiptCode:"NEXT",qrValue:"NEXT",receipt_code:"NEXT",qr_value:"NEXT",seatNumber:8});
    const popup={document:{write:vi.fn(),close:vi.fn(),title:''},focus:vi.fn(),print:vi.fn(),close:vi.fn()};
    vi.spyOn(window,'open').mockReturnValue(popup as unknown as Window);
    mocks.worklist.mockResolvedValue({error:null,data:{ok:true,rows:[{id:'reg2',tournament_id:'tour',
      receipt_code:'NEW',status:'confirmed',receipt_is_historical:false,table_number:3,seat_number:7}]}});
    render(<SeatReceiptDialog open receipt={{...original,cashierScope:{clubId:'club',tournamentId:'tour'}}} onOpenChange={vi.fn()} />);
    await waitFor(()=>expect(screen.getByRole("button",{name:/^In$/i})).toBeEnabled());
    expect(mocks.receipt).toHaveBeenNthCalledWith(1,mocks.client,{registrationId:"reg2"});
    fireEvent.click(screen.getByRole("button",{name:/^In$/i}));
    await waitFor(()=>expect(popup.close).toHaveBeenCalled());
    expect(mocks.receipt).toHaveBeenNthCalledWith(2,mocks.client,{registrationId:"reg2"});
    expect(popup.document.write).not.toHaveBeenCalled();
    expect(screen.queryByText("Bàn 3 · Ghế 7")).toBeNull();
  });

  it.each([null,"","OTHER"])("hides the old player ticket if the active code cannot verify QR %s",async qr=>{
    const receipt={registrationId:"reg2",receiptCode:"OLD",qrValue:"OLD",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    mocks.receipt.mockResolvedValue({...receipt,registration_id:"reg2",status:"confirmed",payment_state:"confirmed",receipt_code:"NEW",qr_value:qr});
    render(<SeatReceiptDialog open playerView receipt={receipt} onOpenChange={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Bàn 1 · Ghế 2")).toBeNull();
  });

  it("places only the newly verified seat in the player dialog description", async () => {
    const receipt={registrationId:"reg",receiptCode:"CODE",qrValue:"CODE",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    mocks.receipt.mockResolvedValue({...receipt,registration_id:"reg",receipt_code:"CODE",qr_value:"CODE",status:"confirmed",payment_state:"confirmed",tableNumber:3,seatNumber:7});
    render(<SeatReceiptDialog open playerView receipt={receipt} onOpenChange={vi.fn()} />);
    await waitFor(()=>expect(screen.getByRole("dialog")).toHaveAccessibleDescription("Bàn 3 · Ghế 7"));
  });
  it("hides the player ticket when the second read reports a refund", async () => {
    const receipt={registrationId:"reg",receiptCode:"CODE",qrValue:"CODE",tournamentName:"TEST",playerName:"TEST",tableNumber:1,seatNumber:2};
    mocks.receipt.mockResolvedValue({...receipt,registration_id:"reg",receipt_code:"CODE",qr_value:"CODE",status:"confirmed",payment_state:"refunded"});
    render(<SeatReceiptDialog open playerView receipt={receipt} onOpenChange={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Bàn 1 · Ghế 2")).toBeNull();
  });
});
