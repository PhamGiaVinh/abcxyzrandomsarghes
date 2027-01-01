import {fireEvent,render,screen,waitFor,cleanup} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {StaffPtFund} from "./StaffPtFund";
const h=vi.hoisted(()=>({rpc:vi.fn(),pay:true}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("@/components/cashier/PayrollDelegation",()=>({usePayrollActions:()=>({rights:{pay:h.pay}})}));
const club=crypto.randomUUID(),actor=crypto.randomUUID(),staff=crypto.randomUUID();
const row={staff_id:staff,club_id:club,full_name:"PT TEST",employment_type:"part_time",balance_vnd:30000,accrued_minutes:30,current_shift_open:false};
const list={data:{club_id:club,actor_id:actor,staff:[row]}};
const mount=()=>render(<QueryClientProvider client={new QueryClient()}><StaffPtFund club={club} actor={actor} clubName="TEST" epoch={1}/></QueryClientProvider>);
const calls=()=>h.rpc.mock.calls.filter(([n])=>n==="confirm_staff_pt_cash_v1").map(([,a])=>a);
const reply=(request:string)=>({data:{payment_id:crypto.randomUUID(),request_id:request,actor_id:actor,staff_id:staff,club_id:club,
 source:"staff_fund",payment_method:"cash",amount_vnd:30000,minutes_paid:30}});
beforeEach(()=>{sessionStorage.clear();h.rpc.mockReset();h.pay=true});
afterEach(cleanup);
it("does not fetch balances for a viewer",()=>{
 h.pay=false;mount();expect(h.rpc).not.toHaveBeenCalled();
});
it("rejects a response from a different club",async()=>{
 h.rpc.mockResolvedValue({data:{...list.data,club_id:crypto.randomUUID()}});
 mount();await screen.findByRole("alert");expect(screen.queryByText("PT TEST")).toBeNull();
});
it("recovers a lost receipt by checking only, including after an employee disappears",async()=>{
 h.rpc.mockImplementation(async n=>{if(n==="staff_pt_fund_list_v1")return list;throw Error("offline")});
 const view=mount();
 fireEvent.click(await screen.findByText("Xem phiếu"));
 expect(calls()).toHaveLength(0);
 const button=screen.getByText("Xác nhận đã chi tiền mặt");
 fireEvent.click(button);fireEvent.click(button);
 await screen.findByText("Kiểm tra khoản chi PT đã lưu");
 expect(calls()).toHaveLength(1);
 view.unmount();
 const first=calls()[0];
 h.rpc.mockImplementation(async n=>n==="staff_pt_fund_list_v1"?{data:{...list.data,staff:[]}}:reply(first.p_request_id));
 mount();
 fireEvent.click(await screen.findByText("Kiểm tra khoản chi PT đã lưu"));
 await screen.findByRole("status");
 expect(calls()[1]).toEqual({...first,p_check_only:true});
 expect(sessionStorage.length).toBe(0);
});
it("keeps the same request across missing receipt, explicit retry and mismatched response",async()=>{
 h.rpc.mockImplementation(async n=>n==="staff_pt_fund_list_v1"?list:{data:null});
 mount();fireEvent.click(await screen.findByText("Xem phiếu"));fireEvent.click(screen.getByText("Xác nhận đã chi tiền mặt"));
 fireEvent.click(await screen.findByText("Kiểm tra khoản chi PT đã lưu"));
 const retry=await screen.findByText("Xác nhận lại cùng mã chi");
 await waitFor(()=>expect(retry).toBeEnabled());
 expect(calls()[1].p_check_only).toBe(true);
 h.rpc.mockResolvedValueOnce(reply(crypto.randomUUID()));
 fireEvent.click(retry);
 await screen.findByRole("alert");
 expect(calls()[2]).toEqual(calls()[0]);
 expect(sessionStorage.length).toBe(1);
 expect(screen.queryByRole("status")).toBeNull();
});
