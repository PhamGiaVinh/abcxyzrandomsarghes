import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Inventory from "./OwnerSupportDayInventory";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const slot = {
  id: crypto.randomUUID(),
  resource: crypto.randomUUID(),
  club_id: "a",
  label: "Twin",
  kind: "room",
  capacity: 3,
  reserved: 2,
  price: 500,
  revision: 4,
  starts_at: "2099-01-02T10:00:00+00:00",
};
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const set = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
it("previews a scoped update, retains reservations and rejects stale edits", async () => {
  rpc.mockResolvedValueOnce({ data: [slot] }).mockResolvedValueOnce({
    error: { code: "40001" },
  });
  const view = render(<Inventory club="a" />);
  set("Từ ngày (UTC)", "2099-01-01");
  click("Xem 7 ngày");
  await screen.findByText("Twin");
  click("Chỉnh sửa");
  expect(screen.getByLabelText("Sức chứa").getAttribute("min")).toBe("2");
  set("Giá (VND)", "700");
  click("Xem lại");
  expect(rpc).toHaveBeenCalledTimes(1);
  click("Xác nhận lưu");
  await screen.findByText(/Dữ liệu đã thay đổi/);
  expect(rpc).toHaveBeenLastCalledWith(
    "assistant_inventory_save",
    expect.objectContaining({
      p_club: "a",
      p_revision: 4,
      p_price: 700,
      p_resource: slot.resource,
      p_start: slot.starts_at,
    }),
  );
  view.rerender(<Inventory club="b" />);
  expect(screen.queryByText("Twin")).toBeNull();
});
it("does not display another club's slots", async () => {
  rpc.mockResolvedValueOnce({ data: [slot] });
  render(<Inventory club="b" />);
  click("Xem 7 ngày");
  await screen.findByText(/Không tải được/);
  expect(screen.queryByText("Twin")).toBeNull();
});
it("adds the next night to the same room without copying reserved units", async () => {
  const next = {
    ...slot,
    id: crypto.randomUUID(),
    reserved: 0,
    starts_at: "2099-01-03T10:00:00.000Z",
    revision: 1,
  };
  rpc.mockResolvedValueOnce({ data: [slot] }).mockResolvedValueOnce({
    data: next,
  });
  render(<Inventory club="a" />);
  set("Từ ngày (UTC)", "2099-01-01");
  click("Xem 7 ngày");
  await screen.findByText("Twin");
  click("Thêm đêm kế tiếp");
  click("Xem lại");
  expect(screen.getByText(/Đã đặt 0\/3/)).toBeTruthy();
  click("Xác nhận lưu");
  await screen.findByText(/Đã lưu Twin/);
  expect(rpc).toHaveBeenLastCalledWith(
    "assistant_inventory_save",
    expect.objectContaining({
      p_club: "a",
      p_resource: slot.resource,
      p_revision: 0,
      p_start: next.starts_at,
      p_capacity: 3,
    }),
  );
});
