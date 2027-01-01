import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import OpsSupportDay from "./OpsSupportDay";

const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/ops/auth/OpsAuthProvider",()=>({useOpsAuth:()=>({user:{id:"owner"},loading:false,verificationRevision:1})}));
vi.mock("@/integrations/supabase/opsClient",()=>({opsClient:{rpc}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:()=>{throw Error("wrong session");}}}));

it("uses the Ops session for the frozen cohort and clears it on denied refresh",async()=>{
  const club=crypto.randomUUID(),day="2026-12-01",id=crypto.randomUUID();
  const asOf="2026-12-02T07:00:00+07:00";
  rpc.mockResolvedValueOnce({data:{
    day,revision:2,timezone:"Asia/Ho_Chi_Minh",start:"2026-12-01T06:00:00+07:00",endExclusive:"2026-12-02T06:00:00+07:00",
    opened:0,closed:0,waiting:0,assigned:0,backlog:0,sources:{opened:[],closed:[],waiting:[],assigned:[]},
    registrations:{players:[id],created:[id],bot:[],paid:[id],movements:[],reentries:[],
      seatCheck:{asOf,states:{[id]:"waiting"},botPaid:[]}},
  }}).mockResolvedValueOnce({data:{club,day,revision:2,asOf,states:{[id]:"closed"}}})
    .mockResolvedValueOnce({status:403,error:{}});
  render(<OpsSupportDay club={club} day={day}/>);
  fireEvent.click(screen.getByText("Xem báo cáo CSKH"));
  const button=await screen.findByRole("button",{name:"Kiểm tra lại ghế"});
  fireEvent.click(button);
  const totals=await screen.findByRole("status");
  expect(Array.from(totals.children,row=>row.textContent)).toEqual(["Chờ ghế 0","Cần kiểm tra 0","Thay đổi 1"]);
  expect(rpc).toHaveBeenLastCalledWith("assistant_owner_paid_seats",{p_club:club,p_day:day,p_revision:2});
  fireEvent.click(button);
  await screen.findByText("Chỉ chủ CLB có quyền xem báo cáo này.");
  expect(screen.queryByText(/Đã thu đủ, đang chờ ghế/)).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});
