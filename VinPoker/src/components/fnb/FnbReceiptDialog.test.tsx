import i18n from "@/i18n";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FnbReceiptDialog } from "./FnbReceiptDialog";
import type { FnbReceipt } from "@/lib/fnbReceipt";
const h = vi.hoisted(() => ({ read: vi.fn(),rpc:vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {rpc:h.rpc} }));
vi.mock("@/lib/fnbReceipt", () => ({ readFnbReceipt: h.read }));
const receipt: FnbReceipt = { orderId: "order-test", clubId: "club", clubName: "CLB TEST", reference: "REF",
  paidAt: "2026-12-05T04:00:00Z", tableLabel: "12", customerName: "Khách TEST",
  paymentMethod: "cash", complimentary: false, total: 90000,
  items: [{ id: "item", name: '<img src=x onerror="bad()">Trà đào', quantity: 2, unitPrice: 70000 }] };
beforeEach(() => { h.read.mockReset(); h.read.mockResolvedValue(receipt);h.rpc.mockReset();h.rpc.mockImplementation(async()=>({data:{actor_id:'owner',club_id:'club',point:'counter',revision:1,can_configure:true,copies:['customerCopy','counterCopy','archiveCopy'].map((key,i)=>({number:i+1,name:i18n.t('fnbReceipt.'+key),destination:i18n.t('fnbReceipt.'+key),printer_label:null}))},error:null})); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
const mount = () => render(<FnbReceiptDialog actorId="owner" clubId="club" orderId="order-test" onClose={() => {}} />);
it("renders three named copies, permits four, and retains the selected copy number for a reprint", async () => {
  mount();
  const preview = await screen.findByLabelText("Xem trước hóa đơn");
  expect(within(preview).getAllByRole("region")).toHaveLength(3);
  fireEvent.change(screen.getByLabelText("Số liên"), { target: { value: "4" } });
  expect(within(preview).getAllByRole("region")).toHaveLength(4);
  for (const id of [1, 2, 4]) fireEvent.click(screen.getByRole("checkbox", { name: "Liên " + id }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Đánh dấu bản in lại" }));
  expect(within(preview).getAllByRole("region")).toHaveLength(1);
  expect(within(preview).getByText("Liên 3/4 · Lưu hồ sơ")).toBeInTheDocument();
  expect(within(preview).getByText("BẢN IN LẠI")).toBeInTheDocument();
  expect(preview.querySelector("img")).toBeNull();
  expect(within(preview).getByText(/Trà đào/)).toHaveTextContent('<img src=x onerror="bad()">Trà đào');
});
it("shows a retryable error instead of printing missing receipt data", async () => {
  h.read.mockRejectedValueOnce(new Error("TEST unavailable"));
  mount(); await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "In các liên đã chọn" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tải lại hóa đơn" }));
  await screen.findByLabelText("Xem trước hóa đơn");
});
function windowFixture() {
  const doc = document.implementation.createHTMLDocument();
  const win = { closed: false, opener: window, document: doc, focus: vi.fn(), print: vi.fn(),
    close: vi.fn(() => { win.closed = true; }) };
  const open = vi.spyOn(window, "open").mockReturnValue(win as unknown as Window);
  return { win, open };
}
it("revalidates before printing and refuses to print an order canceled since preview", async () => {
  const { win } = windowFixture();
  mount(); await screen.findByLabelText("Xem trước hóa đơn");
  h.read.mockRejectedValueOnce(new Error("fnbReceipt.statusError"));
  fireEvent.click(screen.getByRole("button", { name: "In các liên đã chọn" }));
  await screen.findByText("Đơn chưa thanh toán hoặc đã hủy. Hãy kiểm tra lại tại quầy.");
  expect(win.close).toHaveBeenCalled();
  expect(win.print).not.toHaveBeenCalled();
});
it("replaces changed evidence in the preview and asks for a second review", async () => {
  const { win } = windowFixture();
  mount(); await screen.findByLabelText("Xem trước hóa đơn");
  h.read.mockResolvedValueOnce({ ...receipt, total: 80000 });
  fireEvent.click(screen.getByRole("button", { name: "In các liên đã chọn" }));
  await screen.findByText("Đơn đã thay đổi. Kiểm tra bản xem trước rồi bấm in lại.");
  expect(win.print).not.toHaveBeenCalled();
  expect(screen.getAllByText(/80.000/)).toHaveLength(3);
});
it("prints one popup for rapid repeated clicks and waits for fresh evidence", async () => {
  const { win, open } = windowFixture();
  mount(); await screen.findByLabelText("Xem trước hóa đơn");
  let finish!: (value: FnbReceipt) => void;
  h.read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const print = screen.getByRole("button", { name: "In các liên đã chọn" });
  fireEvent.click(print); fireEvent.click(print);
  expect(open).toHaveBeenCalledTimes(1);
  await act(async () => finish(receipt));
  await waitFor(() => expect(win.print).toHaveBeenCalledOnce());
  expect(win.document.querySelectorAll(".fnb-receipt-copy")).toHaveLength(3);
  expect(win.document.querySelector("img")).toBeNull();
});
it("closes its pending popup when the receipt scope unmounts", async () => {
  const { win } = windowFixture();
  const view = mount(); await screen.findByLabelText("Xem trước hóa đơn");
  let finish!: (value: FnbReceipt) => void;
  h.read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "In các liên đã chọn" }));
  view.unmount();
  await act(async () => finish(receipt));
  expect(win.close).toHaveBeenCalled();
  expect(win.print).not.toHaveBeenCalled();
});

it("uses the selected language for receipt labels and default copy names", async () => {
  await i18n.changeLanguage("en");
  try { mount(); const preview = await screen.findByLabelText("Receipt preview");
    expect(within(preview).getByText("Copy 1/3 · Customer")).toBeInTheDocument();
    expect(within(preview).getAllByText("Cash received")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Print selected copies" })).toBeInTheDocument();
  } finally { cleanup(); await i18n.changeLanguage("vi"); }
});

it('refuses a print when the shared configuration changes after preview',async()=>{
 const {win}=windowFixture();mount();await screen.findByLabelText('Xem trước hóa đơn');
 h.rpc.mockResolvedValueOnce({data:{actor_id:'owner',club_id:'club',point:'counter',revision:2,can_configure:true,copies:[{number:1,name:'Changed',destination:'Bếp',printer_label:null}]},error:null});
 fireEvent.click(screen.getByRole('button',{name:'In các liên đã chọn'}));await screen.findByText('Cấu hình đã thay đổi. Tải lại và kiểm tra các liên trước khi in.');
 expect(win.close).toHaveBeenCalled();expect(win.print).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'In các liên đã chọn'})).toBeDisabled();
});
it('cashier uses server names and destinations without editing shared configuration',async()=>{
 h.rpc.mockResolvedValue({data:{actor_id:'cashier',club_id:'club',point:'counter',revision:4,can_configure:false,copies:[{number:1,name:'Liên bếp nóng',destination:'Trạm nóng',printer_label:'BEP-01'}]},error:null});
 render(<FnbReceiptDialog actorId="cashier" clubId="club" orderId="order-test" onClose={()=>{}}/>);
 const preview=await screen.findByLabelText('Xem trước hóa đơn');await waitFor(()=>expect(within(preview).getByText('Nơi nhận: Trạm nóng')).toBeInTheDocument());
 expect(screen.getByLabelText('Tên liên 1')).toBeDisabled();expect(screen.getByLabelText('Số liên')).toBeDisabled();expect(screen.queryByRole('button',{name:'Lưu cấu hình chung'})).toBeNull();expect(screen.getByRole('checkbox',{name:'Liên 1'})).not.toBeDisabled();
});
