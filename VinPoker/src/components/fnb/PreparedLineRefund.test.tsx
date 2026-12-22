import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PreparedLineRefund } from "./PreparedLineRefund";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

it("sends the selected line once, with no client amount, and reads back the liability", async () => {
  const onChanged = vi.fn();
  const props = { orderId: "order", lineId: "line", label: "2× Trà", onChanged };
  const receipt = { order_id: "order", line_id: "line", status: "refund_due", refund_id: "receipt", refund_due_vnd: 60004 };
  rpc.mockResolvedValue({ data: receipt, error: null });
  const view = render(<PreparedLineRefund {...props} cancelled={false} />);
  fireEvent.click(screen.getByText("Hủy món đã làm"));
  const confirm = screen.getByText("Xác nhận hủy món");
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " Pha sai " } });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(await screen.findByText("receipt")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("fnb_cancel_prepared_line", {p_order_id:"order",p_line_id:"line",p_reason:"Pha sai"});
  expect(onChanged).toHaveBeenCalledOnce();
  view.unmount();
  render(<PreparedLineRefund {...props} cancelled />);
  expect(await screen.findByText("receipt")).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith("fnb_get_line_refund_due", {p_order_id:"order",p_line_id:"line"});
  expect(screen.queryByText("Hủy món đã làm")).toBeNull();
});
