import {fireEvent,render,screen} from "@testing-library/react";
import {expect,it,vi,beforeEach} from "vitest";
import {ShiftProposal} from "./ShiftProposal";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const club=crypto.randomUUID(), day="2030-01-01",dealer=crypto.randomUUID();
const start=day+"T21:00:00+07:00",end="2030-01-02T03:00:00+07:00";
const payload={p_club_id:club,p_work_date:day,p_solver_version:"test",p_params:{},p_assignments:[
  {dealer_id:dealer,template_id:crypto.randomUUID(),scheduled_start_at:start,scheduled_end_at:end,
    role:"Dealer",score:null,reason:{reasons:[]}},
]};
const initial={club_id:club,work_date:day,revision:0};
const saved={...initial,id:crypto.randomUUID(),actor:crypto.randomUUID(),solver:"test",zone:"Asia/Ho_Chi_Minh",
 revision:1,created_at:start,roster:[{id:dealer,full_name:"Test Dealer",role:"Dealer",label:"Night",starts:start,ends:end}]};
beforeEach(()=>rpc.mockReset());
it("shows the server rest warning on the planner decision path",async()=>{
 rpc.mockResolvedValueOnce({data:{...saved,can_review:true,
   roster:[{...saved.roster[0],rest:{before:null,after:481,overlap:false}}]}});
 render(<ShiftProposal payload={payload} disabled={false}/>);
 fireEvent.click(screen.getByText(/Đề xuất phân ca/));
 await screen.findByText("Nghỉ sau ca 8 giờ 1 phút · Dưới 10 giờ");
 expect(rpc).toHaveBeenCalledTimes(1);
});
it("submits a single scoped proposal and never calls the publication or notification path",async()=>{
 rpc.mockResolvedValueOnce({data:initial}).mockImplementationOnce(async(_,args)=>({data:{...saved,id:args.p_request}}));
 render(<ShiftProposal payload={payload} disabled={false}/>);
 expect(rpc).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText(/Đề xuất phân ca/));
 const save=await screen.findByText(/Lưu đề xuất từ/);
 fireEvent.click(save);fireEvent.click(save);
 await screen.findByText(/Test Dealer/);
 expect(screen.getByText(/Đã lưu đề xuất/)).toBeDisabled();
 expect(rpc).toHaveBeenCalledTimes(2);
 expect(rpc).toHaveBeenLastCalledWith("assistant_propose_shifts",{...payload,p_expected:0,p_request:expect.any(String)});
});
it("requires a refresh after a lost reply and drops prior club state",async()=>{
 rpc.mockResolvedValueOnce({data:initial}).mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:saved});
 const view=render(<ShiftProposal payload={payload} disabled={false}/>);
 fireEvent.click(screen.getByText(/Đề xuất phân ca/));
 fireEvent.click(await screen.findByText(/Lưu đề xuất từ/));
 await screen.findByRole("alert");
 expect(screen.queryByText(/Lưu đề xuất từ/)).toBeNull();
 fireEvent.click(screen.getByText("Tải lại đề xuất"));
 await screen.findByText(/Test Dealer/);
 view.rerender(<ShiftProposal payload={{...payload,p_club_id:crypto.randomUUID()}} disabled={false}/>);
 expect(screen.queryByText(/Test Dealer/)).toBeNull();
});
it("reviews the displayed revision once without publishing",async()=>{
 rpc.mockResolvedValueOnce({data:{...saved,can_review:true}}).mockResolvedValueOnce({data:{...saved,
   review:{proposal_id:saved.id,reviewer:crypto.randomUUID(),decision:"approved"},can_review:false}});
 render(<ShiftProposal payload={payload} disabled={false}/>);
 fireEvent.click(screen.getByText(/Đề xuất phân ca/));
 const approve=await screen.findByText("Duyệt bản 1");
 fireEvent.click(approve);fireEvent.click(approve);
 await screen.findByText(/Đã duyệt/);
 expect(rpc).toHaveBeenCalledTimes(2);
 expect(rpc).toHaveBeenLastCalledWith("assistant_review_shifts",{p_club:club,p_day:day,p_id:saved.id,p_revision:1,p_decision:"approved"});
 expect(screen.queryByText("Từ chối bản 1")).toBeNull();
});
it.each([false,true])("recovers publication without resending, lost response %s",async lost=>{
 const reviewer=crypto.randomUUID(),refresh=vi.fn();
 const approved={...saved,can_publish:true,review:{proposal_id:saved.id,reviewer,decision:"approved"}};
 const publication={proposal_id:saved.id,run_id:crypto.randomUUID(),publisher:reviewer,published_at:start};
 rpc.mockResolvedValueOnce({data:approved});
 if(lost)rpc.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:{...approved,can_publish:false,publication}});
 else rpc.mockResolvedValueOnce({data:publication});
 const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValue(true);
 try{
  render(<ShiftProposal payload={payload} disabled={false} onPublished={refresh}/>);
  fireEvent.click(screen.getByText(/Đề xuất phân ca/));
  const button=await screen.findByText("Công bố bản 1");
  fireEvent.click(button);
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(button);fireEvent.click(button);
  if(lost){
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Tải lại đề xuất"));
  }
  expect((await screen.findByRole("status")).textContent).toContain(publication.run_id);
  expect(screen.queryByText("Công bố bản 1")).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls.filter(([name])=>name==="assistant_publish_shifts")).toEqual([
    ["assistant_publish_shifts",{p_club_id:club,p_work_date:day,p_id:saved.id,p_revision:1}]]);
 }finally{confirm.mockRestore();}
});
