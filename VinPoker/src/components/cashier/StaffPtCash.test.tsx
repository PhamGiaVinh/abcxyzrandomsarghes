import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import StaffPtCash from "./StaffPtCash";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => { cleanup(); sessionStorage.clear(); rpc.mockReset(); });

function open() {
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><StaffPtCash clubs={[{ id:"x", name:"Club X" }]} actor="a" /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText("CLB chi lương"), { target: { value: "x" } });
}
const staff = { staff_id:"s", club_id:"x", full_name:"TEST", employment_type:"part_time", balance_vnd:72000, accrued_minutes:120 };
function read(row = staff) {
  return { abortSignal: () => Promise.resolve({data:{ club_id:"x", staff:[row] }}) };
}

it("excludes a staff row from another club", async () => {
  rpc.mockReturnValue(read({...staff, club_id:"y"}));
  open();
  expect(await screen.findByText(/Không có số dư/)).toBeVisible();
  expect(screen.queryByText(/TEST/)).toBeNull();
});

it("keeps the original request after a lost response and reload at zero balance", async () => {
  let reject!: (error: Error) => void;
  rpc.mockReturnValueOnce(read()).mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  open();
  fireEvent.click(await screen.findByText("Kiểm tra khoản chi"));
  const button = screen.getByText("Xác nhận đã chi tiền mặt");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(screen.getByText("Đang xác nhận…")).toBeDisabled();
  expect(rpc).toHaveBeenCalledTimes(2);
  const intent = rpc.mock.calls[1][1];
  reject(new Error("offline"));
  await screen.findByText("Thử lại cùng yêu cầu");
  cleanup();
  const empty = read({...staff,balance_vnd:0,accrued_minutes:0});
  rpc.mockReturnValueOnce(empty).mockResolvedValueOnce({data:{
    payment_id:"receipt",actor_id:"a",club_id:"x",staff_id:"s",request_id:intent.p_request_id,
    amount_vnd:72000,minutes_paid:120,payment_method:"cash",
  }}).mockReturnValue(empty);
  open();
  fireEvent.click(await screen.findByText("Thử lại cùng yêu cầu"));
  expect(await screen.findByRole("status")).toHaveTextContent("receipt");
  expect(rpc.mock.calls[3][1]).toEqual(intent);
  expect(sessionStorage.length).toBe(0);
});
