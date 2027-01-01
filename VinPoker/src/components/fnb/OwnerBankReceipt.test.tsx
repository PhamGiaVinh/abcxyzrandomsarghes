import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OwnerBankReceipt } from "./OwnerBankReceipt";

const api = vi.hoisted(() => ({ from: vi.fn(), receipt: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: api.from } }));
vi.mock("@/lib/fnbReceipt", () => ({ readFnbReceipt: api.receipt }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const scope = { actorId: "owner", clubId: "club", from: "2026-12-01", to: "2026-12-31", epoch: 1 };
const receipt = { orderId: "id", clubId: "club", reference: "FNB-12345678", paymentMethod: "bank_transfer",
  paidAt: "2026-12-31T16:59:59.999Z", total: 80000, items: [{ id: "line", name: "Trà", quantity: 2, unitPrice: 40000 }] };

function setup(rows = [{ id: "id" }], owner = true, result: unknown = receipt) {
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: owner ? {id:"club"} : null }),
    gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), then: vi.fn((ok: (value: unknown) => void) => ok({ data: rows })) };
  api.from.mockReturnValue(query);
  api.receipt.mockResolvedValue(result);
  const view = render(<OwnerBankReceipt {...scope} report={{}} />);
  fireEvent.change(screen.getByLabelText("Mã chuyển khoản F&B"), {target:{value:" fnb-12345678 "}});
  fireEvent.click(screen.getByRole("button", { name: "Tra cứu" }));
  return { query, view };
}

it("looks up the exact club and reference and clears the result when the user edits it", async () => {
  const {query} = setup();
  await screen.findByText(/Trà/);
  expect(query.eq).toHaveBeenCalledWith("owner_id", "owner");
  expect(query.eq).toHaveBeenCalledWith("club_id", "club");
  expect(query.eq).toHaveBeenCalledWith("reference_code", "FNB-12345678");
  expect(query.gte).toHaveBeenCalledWith("paid_at", "2026-12-01T00:00:00+07:00");
  expect(query.lt).toHaveBeenCalledWith("paid_at", "2026-12-31T17:00:00.000Z");
  expect(api.receipt).toHaveBeenCalledWith(expect.anything(), "club", "id");
  fireEvent.change(screen.getByLabelText("Mã chuyển khoản F&B"), {target:{value:"FNB-1"}});
  expect(screen.queryByText(/Trà/)).toBeNull();
});

it.each([["other club", false, [{id:"id"}]], ["ambiguous", true, [{id:"a"},{id:"b"}]]] as const)
  ("does not read details for %s", async (_, owner, rows) => {
    setup([...rows], owner);
    await screen.findByText(/Không tìm thấy/);
    expect(api.receipt).not.toHaveBeenCalled();
  });

it.each([{paidAt:"2026-12-31T17:00:00Z"}, {reference:"FNB-00000000"}, {clubId:"other"}, {paymentMethod:"cash"}])
  ("rejects a receipt outside the selected scope %j", async change => {
    setup();
    api.receipt.mockResolvedValue({...receipt, ...change});
    await screen.findByText(/Không tìm thấy/);
    expect(screen.queryByText(/Trà/)).toBeNull();
  });

it("discards details on session rotation", async () => {
  const {view} = setup();
  await screen.findByText(/Trà/);
  view.rerender(<OwnerBankReceipt {...scope} epoch={2} report={{}} />);
  expect(screen.queryByText(/Trà/)).toBeNull();
});

it("retires a cancelled receipt on the next report even if net totals are unchanged", async () => {
  const {view, query} = setup();
  await screen.findByText(/Trà/);
  query.then.mockImplementationOnce(ok => ok({data: []}));
  view.rerender(<OwnerBankReceipt {...scope} report={{}} />);
  await screen.findByText(/không còn/);
  expect(screen.queryByText(/Trà/)).toBeNull();
  expect(api.receipt).toHaveBeenCalledTimes(1);
});

it("marks only cancelled items and keeps the gross receipt distinct from any refund", async () => {
  setup(undefined, true, { ...receipt, items: [
    { id: "tea", name: "Trà", quantity: 1, unitPrice: 40000, cancelled: true },
    { id: "coffee", name: "Cà phê", quantity: 1, unitPrice: 40000 },
  ] });
  expect(await screen.findByText(/Trà · Đã hủy/)).toBeVisible();
  expect(screen.getByText("1 × Cà phê")).toBeVisible();
  expect(screen.getByText(/Đã thu ban đầu.*80.000/)).toBeVisible();
  expect(screen.getByText(/Kiểm tra chứng từ hoàn riêng/)).toBeVisible();
});
