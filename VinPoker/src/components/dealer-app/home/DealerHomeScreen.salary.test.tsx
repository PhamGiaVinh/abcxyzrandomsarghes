import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { DealerHomeScreen } from "./DealerHomeScreen";
import { FEATURES } from "@/lib/featureFlags";

const h = vi.hoisted(()=>({rpc:vi.fn(),session:{},actor:"me",club:"A",status:"active",source:"live"}));
vi.mock("@/lib/featureFlags",()=>({FEATURES:{dealerSelfSalary:true}}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:h.actor},session:h.session})}));
vi.mock("@/hooks/dealer/useDealerLink",()=>({useDealerLink:()=>({
  dealer:{dealerId:"dealer-"+h.club,clubId:h.club,userId:"me",clubName:"Club "+h.club,status:h.status},
  isDealer:true,loading:false,source:h.source,
})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("@/hooks/dealer/useTodayShift",()=>({useTodayShift:()=>({data:null})}));
vi.mock("@/hooks/dealer/useWeeklySchedule",()=>({useWeeklySchedule:()=>({data:[]})}));
vi.mock("./TableArrivalCard",()=>({TableArrivalCard:()=>null}));
vi.mock("./QuickActionGrid",()=>({QuickActionGrid:()=>null}));
vi.mock("./UpcomingShiftList",()=>({UpcomingShiftList:()=>null}));
const view=()=> <MemoryRouter><DealerHomeScreen/></MemoryRouter>;
const show=()=>screen.getByRole("button",{name:/Xem lương/});
const balance={dealer_id:"dealer-A",club_id:"A",employment_type:"part_time",hourly_rate_vnd:50200,
  accrued_minutes:30,balance_vnd:25100,current_shift_open:false,current_shift_start:null,
  recent_payments:[{paid_at:"2026-12-28T00:00:00Z",amount_vnd:123456}]};
beforeEach(()=>{
  Object.assign(FEATURES,{dealerSelfSalary:true});
  Object.assign(h,{session:{},actor:"me",club:"A",status:"active",source:"live"});
  h.rpc.mockReset().mockResolvedValue({data:balance});
});
afterEach(()=>{vi.restoreAllMocks()});

it("loads only on request, keeps receipts private and hides the estimate on demand",async()=>{
  render(view());
  expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.click(show());
  await screen.findByText(/25.100/);
  expect(h.rpc).toHaveBeenCalledTimes(1);
  expect(h.rpc).toHaveBeenCalledWith("get_my_pt_wage",{p_dealer_id:"dealer-A"});
  expect(document.body).toHaveTextContent(/tạm tính/i);
  expect(document.body).not.toHaveTextContent("123.456");
  expect(screen.getByRole("link",{name:/Chi tiết/})).toHaveAttribute("href","/dealer/salary");
  fireEvent.click(screen.getByRole("button",{name:/Ẩn lương/}));
  expect(document.body).not.toHaveTextContent("25.100");
});
it.each(["flag","profile","actor","preview"])("keeps salary unavailable for %s",kind=>{
  if(kind==="flag")Object.assign(FEATURES,{dealerSelfSalary:false});
  if(kind==="profile")h.status="inactive";
  if(kind==="actor")h.actor="other";
  if(kind==="preview")h.source="mock";
  render(view());
  expect(screen.queryByRole("button",{name:/Xem lương/})).toBeNull();
  expect(h.rpc).not.toHaveBeenCalled();
});
it.each(["club","session","hidden","offline"])("requires a new reveal after %s even with a late response",async kind=>{
  let resolve!:(v:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  const mounted=render(view());
  fireEvent.click(show());
  await waitFor(()=>expect(h.rpc).toHaveBeenCalledTimes(1));
  if(kind==="club")h.club="B";
  if(kind==="session")h.session={};
  if(kind==="hidden"){
    const state=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
    fireEvent(document,new Event("visibilitychange"));
    state.mockReturnValue("visible");fireEvent(document,new Event("visibilitychange"));
  }
  if(kind==="offline"){
    const state=vi.spyOn(navigator,"onLine","get").mockReturnValue(false);
    fireEvent(window,new Event("offline"));
    state.mockReturnValue(true);fireEvent(window,new Event("online"));
  }
  mounted.rerender(view());
  await act(async()=>resolve({data:balance}));
  expect(show()).toHaveAttribute("aria-expanded","false");
  expect(document.body).not.toHaveTextContent("25.100");
  expect(h.rpc).toHaveBeenCalledTimes(1);
});
it("separates saved net, period status and payout status without exposing breakdowns",async()=>{
  h.rpc.mockResolvedValueOnce({data:{dealer_id:"dealer-A",club_id:"A",employment_type:"full_time"}})
    .mockResolvedValueOnce({data:{dealer_id:"dealer-A",has_data:true,net_pay_vnd:432123,period_status:"locked",
      period_month:12,period_year:2026,payment_status:"unpaid",monthly_salary_vnd:765432}});
  render(view());fireEvent.click(show());
  await screen.findByText(/432.123/);
  expect(document.body).toHaveTextContent("12/2026");
  expect(document.body).toHaveTextContent("đã chốt");
  expect(document.body).toHaveTextContent("Chưa trả");
  expect(document.body).not.toHaveTextContent("765.432");
});
