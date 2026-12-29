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
it("shows player ETA conflicts only for the selected pickup and clears stale data", async () => {
  const pickup = { ...slot, kind: "ride", label: "Airport" };
  const entry = {
    slot: slot.id, club_id: "a", ride: crypto.randomUUID(), flight: "VN123",
    eta: "2099-01-02T17:15:00+07:00", source: "player", confirmed_at: slot.starts_at,
    needs_review: true, pickup: slot.starts_at,
  };
  const other = crypto.randomUUID();
  const manifest = (arrival: typeof entry) => ({
    club: "a", slot: slot.id, pickup: slot.starts_at, reserved: 2,
    orders: [{ride: entry.ride, pending: false, arrival}, {ride: other, pending: true, arrival: null}],
  });
  rpc.mockResolvedValueOnce({data: [pickup]}).mockResolvedValueOnce({data: manifest(entry)})
    .mockResolvedValueOnce({data: manifest({...entry, club_id: "b"})});
  render(<Inventory club="a" />);
  set("Từ ngày (UTC)", "2099-01-01");
  click("Xem 7 ngày");
  await screen.findByText("Airport");
  click("Xem đơn xe và chuyến bay");
  await screen.findByText("VN123");
  expect(screen.getByText("2 đơn giữ chỗ · 1 có giờ đến")).toBeTruthy();
  expect(screen.getByText("Đơn xe " + other)).toBeTruthy();
  expect(screen.getByText("Chưa có giờ đến.")).toBeTruthy();
  expect(screen.getByText(/Chờ duyệt hủy/)).toBeTruthy();
  expect(screen.getByText(/10:15 UTC/)).toBeTruthy();
  expect(screen.getByText(/Cần liên hệ khách/)).toBeTruthy();
  expect(rpc).toHaveBeenLastCalledWith("assistant_ride_manifest", {p_club:"a",p_slot:slot.id});
  click("Cập nhật danh sách xe");
  await screen.findByRole("alert");
  expect(screen.queryByText("VN123")).toBeNull();
});

it("checks cancellation clearance before releasing an order and resets on club change", async () => {
  rpc.mockClear();
  const order = {id:crypto.randomUUID(), journey:crypto.randomUUID(), club:"a", requested:slot.starts_at,kind:"room",label:"Suite",start:4070995200,units:2,price:1000};
  rpc.mockResolvedValueOnce({data:[order]}).mockResolvedValueOnce({data:"CANCELLED"});
  const view=render(<Inventory club="a"/>);
  click("Xem yêu cầu hủy phòng và xe");
  await screen.findByText(/Suite/);
  click("Kiểm tra điều kiện hủy");
  click("Xác nhận hủy đơn");
  expect(rpc).toHaveBeenCalledTimes(1);
  set("Mã đối soát","TEST-001");
  fireEvent.click(screen.getByRole("checkbox"));
  click("Xác nhận hủy đơn");
  await screen.findByText(/Đã hủy và trả chỗ/);
  expect(rpc).toHaveBeenLastCalledWith("assistant_service_cancel_decide",{
    p_club:"a",p_order:order.id,p_approve:true,p_clearance_ref:"TEST-001"
  });
  view.rerender(<Inventory club="b"/>);
  expect(screen.queryByText(/Đã hủy và trả chỗ/)).toBeNull();
});

it("requires owner confirmation and matches the actual room receipt", async () => {
  const start = "2024-01-02T10:00:00Z", order = crypto.randomUUID();
  const row = { order, club: "a", slot: slot.id, kind: "room", start, used: null, receipt: null };
  const used = "2024-01-02T11:15:00.000Z";
  rpc.mockResolvedValueOnce({ data: [{ ...slot, starts_at: start }] })
    .mockResolvedValueOnce({ data: [row] })
    .mockResolvedValueOnce({ data: { ...row, used, receipt: "HOTEL-7" } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    render(<Inventory club="a" />);
    set("Từ ngày (UTC)", "2024-01-01");
    click("Xem 7 ngày");
    await screen.findByText("Twin");
    click("Đối chiếu nhận phòng");
    await screen.findByText("Đơn " + order);
    set("Giờ thực tế (UTC)", "2024-01-02T11:15");
    set("Mã chứng từ nội bộ", "hotel-7");
    click("Xác nhận khách đã nhận phòng");
    expect(rpc.mock.calls.at(-1)?.[0]).toBe("assistant_usage_orders");
    click("Xác nhận khách đã nhận phòng");
    await screen.findByText(/Đã nhận phòng · 2024-01-02 11:15 UTC · HOTEL-7/);
    expect(rpc).toHaveBeenLastCalledWith("assistant_verify_usage", {
      p_club: "a", p_slot: slot.id, p_order: order, p_used: used, p_receipt: "HOTEL-7",
    });
  } finally { confirm.mockRestore(); }
});

it.each(["valid", "pending", "wrongClub", "wrongOrder", "lost"])("attests one room night with owner confirmation · %s", async mode => {
  rpc.mockClear();
  const start = "2024-01-02T10:00:00Z", order = crypto.randomUUID(), proof = crypto.randomUUID();
  const row = { club: mode === "wrongClub" ? "b" : "a", slot: slot.id, start, order,
    after: "2024-01-02T23:00:00Z", ready: mode !== "pending", proof: null, receipt: null };
  rpc.mockResolvedValueOnce({ data: [{ ...slot, starts_at: start }] }).mockResolvedValueOnce({ data: [row] });
  const view = render(<Inventory club="a" />);
  set("Từ ngày (UTC)", "2024-01-01");
  click("Xem 7 ngày");
  await screen.findByText("Twin");
  click("Đối chiếu đêm lưu trú");
  if (mode === "wrongClub") {
    await screen.findByText(/Chưa xác minh được đêm/);
    expect(screen.queryByText("Đơn " + order)).toBeNull();
    return;
  }
  await screen.findByText("Đơn " + order);
  if (mode === "pending") {
    expect(screen.getByText(/Có thể xác nhận từ/)).toBeTruthy();
    expect(screen.queryByLabelText("Mã chứng từ cho đêm này")).toBeNull();
    return;
  }
  const saved = { ...row, receipt: "NIGHT-42", proof };
  if (mode === "lost") rpc.mockRejectedValueOnce(new Error("connection lost")).mockResolvedValueOnce({ data: [saved] });
  else rpc.mockResolvedValueOnce({ data: { ...saved, order: mode === "wrongOrder" ? crypto.randomUUID() : order } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    set("Mã chứng từ cho đêm này", "night-42");
    click("Xác nhận khách đã lưu trú");
    expect(rpc.mock.calls.at(-1)?.[0]).toBe("assistant_room_night_orders");
    click("Xác nhận khách đã lưu trú");
    if (mode !== "valid") {
      await screen.findByText(/Chưa xác minh được đêm/);
      expect(screen.queryByText(/Đã xác minh · NIGHT/)).toBeNull();
      if (mode === "wrongOrder") return;
      click("Đối chiếu đêm lưu trú");
    }
    await screen.findByText("Mã xác nhận " + proof);
    expect(rpc.mock.calls.filter(([name]) => name === "assistant_verify_room_night")).toEqual([
      ["assistant_verify_room_night", { p_club: "a", p_slot: slot.id, p_order: order, p_receipt: "NIGHT-42" }],
    ]);
    view.rerender(<Inventory club="b" />);
    expect(screen.queryByText("Mã xác nhận " + proof)).toBeNull();
  } finally { confirm.mockRestore(); }
});
