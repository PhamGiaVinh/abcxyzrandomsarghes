import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TicketConsent } from "./CustomerSupport";
import TelegramLink from "./TelegramLink";
const mock = vi.hoisted(() => ({ rpc: vi.fn(), user: { id: "u" } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mock.user }) }));
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { rpc: mock.rpc } }),
);
const token = "11111111-1111-4111-8111-111111111111";
const binding = "22222222-2222-4222-8222-222222222222";
const click = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(button);
  });
};
it("pairs and revokes only within the selected club, clears challenge on account switch", async () => {
  vi.stubEnv("VITE_ASSISTANT_BOTS", '{"a":"fixture_bot"}');
  for (
    const data of [
      null,
      token,
      binding,
      { ticket: token, shared: false },
      true,
      { ticket: token, shared: true },
      true,
      { ticket: token, shared: false },
      true,
      token,
      null,
    ]
  ) {
    mock.rpc.mockResolvedValueOnce({ data, error: null });
  }
  const panel = () => <TelegramLink clubId="a" />;
  const view = render(panel());
  await click("Liên kết Telegram");
  await screen.findByText("/start vp_" + token);
  fireEvent.change(screen.getByLabelText("Mã từ Telegram"), {
    target: { value: binding },
  });
  await click("Xác nhận");
  expect(mock.rpc).toHaveBeenCalledWith("assistant_link_confirm", {
    p_club: "a",
    p_code: binding,
  });
  await click("Kiểm tra phiếu hỗ trợ");
  await click("Chia sẻ cho phiếu này");
  expect(mock.rpc).toHaveBeenCalledWith("assistant_share_customer", {
    p_club: "a",
    p_binding: binding,
    p_ticket: token,
    p_share: true,
  });
  await click("Dừng chia sẻ");
  await screen.findByText("Chia sẻ cho phiếu này");
  await click("Hủy liên kết");
  expect(screen.getByText(/gỡ thông tin chuyến bay.*Đơn xe vẫn giữ nguyên/)).toBeTruthy();
  expect(mock.rpc).not.toHaveBeenCalledWith("assistant_unlink", expect.anything());
  await click("Xác nhận hủy");
  expect(mock.rpc).toHaveBeenCalledWith("assistant_unlink", {
    p_club: "a",
    p_binding: binding,
  });
  await click("Liên kết Telegram");
  await screen.findByText("/start vp_" + token);
  mock.user.id = "v";
  view.rerender(panel());
  expect(screen.queryByText("/start vp_" + token)).toBeNull();
  await screen.findByText("Liên kết Telegram");
  vi.unstubAllEnvs();
});

it("reads marketing separately and withdraws only the displayed revision", async () => {
  vi.stubEnv("VITE_ASSISTANT_BOTS", '{"a":"fixture_bot"}');
  mock.rpc.mockReset();
  for (const data of [binding,{enabled:false,revision:0},{enabled:true,revision:1},{enabled:false,revision:2}])
    mock.rpc.mockResolvedValueOnce({data});
  render(<TelegramLink clubId="a"/>);
  await click("Kiểm tra tin tiếp thị");
  expect(mock.rpc).toHaveBeenLastCalledWith("assistant_marketing_choice",{
    p_club:"a",p_binding:binding,p_expected:null,p_enabled:null,
  });
  await click("Đồng ý nhận tin tiếp thị");
  await click("Ngừng nhận tin tiếp thị");
  expect(mock.rpc).toHaveBeenLastCalledWith("assistant_marketing_choice",{
    p_club:"a",p_binding:binding,p_expected:1,p_enabled:false,
  });
  await screen.findByText("Đã tắt tin tiếp thị");
  vi.unstubAllEnvs();
});

it("links a new request only after the customer confirms the previous ticket",async()=>{
  vi.stubEnv("VITE_ASSISTANT_BOTS",'{"a":"fixture_bot"}');
  try {
    mock.rpc.mockReset();
    const item={ticket:token,previous:crypto.randomUUID(),closedAt:new Date().toISOString(),linked:false};
    for(const data of [binding,{ticket:token,shared:false},item,{...item,linked:true}])
      mock.rpc.mockResolvedValueOnce({data});
    render(<TelegramLink clubId="a"/>);
    await click("Kiểm tra phiếu hỗ trợ");
    await click("Tìm phiếu đã đóng gần nhất");
    expect(mock.rpc).toHaveBeenLastCalledWith("assistant_case_followup",{p_club:"a",p_binding:binding,p_ticket:token});
    await click("Xác nhận cùng vấn đề");
    expect(mock.rpc).toHaveBeenLastCalledWith("assistant_case_followup",{p_club:"a",p_binding:binding,p_ticket:token,p_previous:item.previous});
    await screen.findByText(/Đã ghi nhận yêu cầu tiếp nối/);
    expect(screen.getByText(/Chưa chia sẻ/)).toBeTruthy();
  } finally {vi.unstubAllEnvs();}
});

it("requires a separate confirmation before removing one closed transcript",async()=>{
  vi.stubEnv("VITE_ASSISTANT_BOTS",'{"a":"fixture_bot"}');
  try {
    mock.rpc.mockReset();
    for(const data of [binding,[{ticket:token,closed_at:new Date().toISOString()}],true])
      mock.rpc.mockResolvedValueOnce({data});
    render(<TelegramLink clubId="a"/>);
    await click("Quản lý nội dung phiếu đã đóng");
    await click("Xóa nội dung #11111111");
    await click("Bỏ qua");
    expect(mock.rpc).toHaveBeenCalledTimes(2);
    await click("Xóa nội dung #11111111");
    await click("Xác nhận xóa nội dung");
    expect(mock.rpc).toHaveBeenLastCalledWith("assistant_erase_transcript",{p_club:"a",p_binding:binding,p_ticket:token});
    await screen.findByText(/Đã xóa nội dung phiếu/);
  } finally {vi.unstubAllEnvs();}
});

it("requires a separate, revision-bound choice for the extended profile", async () => {
  vi.stubEnv("VITE_ASSISTANT_BOTS",'{"a":"fixture_bot"}');
  mock.rpc.mockReset();
  for (const data of [binding,{ticket:token,shared:false,revision:"77",activity:false},
    true,{ticket:token,shared:true,revision:"78",activity:true},true,
    {ticket:token,shared:false,revision:"79",activity:false}]) mock.rpc.mockResolvedValueOnce({data,error:null});
  render(<TelegramLink clubId="a"/>);
  await click("Kiểm tra phiếu hỗ trợ");
  await click("Chia sẻ kèm hoạt động tại CLB");
  expect(mock.rpc).toHaveBeenCalledWith("assistant_share_activity",{
    p_club:"a",p_binding:binding,p_ticket:token,p_expected:"77",
  });
  await screen.findByText("Đang chia sẻ thêm hoạt động tại CLB.");
  await click("Dừng chia sẻ");
  expect(mock.rpc).toHaveBeenCalledWith("assistant_share_customer",{
    p_club:"a",p_binding:binding,p_ticket:token,p_share:false,
  });
  expect(screen.queryByText("Đang chia sẻ thêm hoạt động tại CLB.")).toBeNull();
  expect(mock.rpc.mock.calls.some(([name])=>name==="assistant_marketing_choice")).toBe(false);
  vi.unstubAllEnvs();
});

it.each([true, false])("credits only the chosen order after explicit player confirmation · %s", async valid => {
  mock.rpc.mockReset();
  const order = "33333333-3333-4333-8333-333333333333";
  const row = { order, created: "2026-12-01T12:00:00Z", linked: false };
  for (const data of [{ ticket: token, shared: false }, [row], [{ ...row, order: valid ? order : token, linked: true }]]) {
    mock.rpc.mockResolvedValueOnce({ data, error: null });
  }
  render(<TicketConsent club="a" binding={binding} />);
  await click("Kiểm tra phiếu hỗ trợ");
  fireEvent.click(screen.getByText("Đơn F&B được nhân viên hỗ trợ"));
  await click("Tra đơn của tôi");
  await click("Chọn đơn #33333333");
  await click("Bỏ qua");
  expect(mock.rpc).toHaveBeenCalledTimes(2);
  await click("Chọn đơn #33333333");
  await click("Đúng, ghi nhận");
  expect(mock.rpc).toHaveBeenLastCalledWith("assistant_my_staff_food", {
    p_club: "a", p_ticket: token, p_binding: binding, p_order: order,
  });
  await screen.findByText(valid ? /Đã ghi nhận nguồn hỗ trợ/ : /Chưa xác minh được kết quả/);
});
