import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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
