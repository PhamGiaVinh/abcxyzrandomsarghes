import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StaffSalaryScreen } from "./StaffSalaryScreen";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), session: {} }));
vi.mock("@/hooks/useAuth", () => ({useAuth: () => ({ user: {id:"actor"}, session:mock.session })}));
vi.mock("@/hooks/staff/useStaffLink", () => ({ useStaffLink: () => ({
  source:"live", isStaff:true, staff:{staffId:"staff",clubId:"club",userId:"actor",clubName:"Lotus"},
})}));
vi.mock("@/lib/staffApp/dataSource", () => ({staffDataSource:()=>"live"}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{rpc:mock.rpc}}));
vi.mock("../StaffNotLinkedScreen", () => ({StaffNotLinkedScreen:()=>null}));

const pay = (balance:number) => ({data:{
  staff_id:"staff",club_id:"club",employment_type:"part_time",hourly_rate_vnd:50000,
  accrued_minutes:60,balance_vnd:balance,last_reset_at:null,current_shift_open:false,
  current_shift_start:null,monthly_salary_vnd:null,recent_payments:[],
}});
const mount = () => {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><StaffSalaryScreen/></QueryClientProvider>);
  return client;
};
beforeEach(()=>{mock.rpc.mockReset().mockResolvedValue(pay(50000))});
afterEach(()=>{vi.restoreAllMocks();onlineManager.setOnline(true);});

it("hides balance on background and waits for a new read even on immediate resume",async()=>{
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  mount();
  await screen.findByText("50.000đ");
  let resolve!:(data:unknown)=>void;
  mock.rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  visibility.mockReturnValue("hidden");
  fireEvent(document,new Event("visibilitychange"));
  expect(screen.queryByText("50.000đ")).toBeNull();
  visibility.mockReturnValue("visible");
  fireEvent(document,new Event("visibilitychange"));
  expect(screen.queryByText("50.000đ")).toBeNull();
  await waitFor(()=>expect(mock.rpc).toHaveBeenCalledTimes(2));
  await act(async()=>resolve(pay(62000)));
  await screen.findByText("62.000đ");
});

it("does not reuse an unfinished read after a network change",async()=>{
  let resolve!:(data:unknown)=>void;
  mock.rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  const network=vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
  mount();
  await waitFor(()=>expect(mock.rpc).toHaveBeenCalledTimes(1));
  network.mockReturnValue(false);
  fireEvent(window,new Event("offline"));
  expect(screen.getByRole("alert")).toHaveTextContent("Mất kết nối");
  network.mockReturnValue(true);
  fireEvent(window,new Event("online"));
  await screen.findByText("50.000đ");
  await act(async()=>resolve(pay(123456)));
  expect(screen.queryByText("123.456đ")).toBeNull();
  expect(mock.rpc).toHaveBeenCalledTimes(2);
});

it("does not claim payroll is finalized when payment history is empty",async()=>{
  mount();
  await screen.findByText("50.000đ");
  expect(screen.queryByText("Đã chốt")).toBeNull();
});

it("labels bank transfer receipts and keeps private notes out of the screen",async()=>{
  mock.rpc.mockResolvedValue({data:{...pay(50000).data,recent_payments:[{
    id:"receipt-1",paid_at:"2026-12-30T10:00:00Z",payment_method:"bank_transfer",minutes_paid:40,
    amount_vnd:37000,covered_from:null,covered_to:null,payment_reference:"internal note",
  }]}});
  mount();
  await screen.findByText("37.000đ");
  expect(screen.getByText("Chuyển khoản")).toBeVisible();
  expect(document.body).not.toHaveTextContent("internal note");
});
