import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import OwnerApprovals from "./OwnerSupportDayApprovals";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const club=crypto.randomUUID(),viewer=crypto.randomUUID(),creator=crypto.randomUUID();
const props={club,viewer,name:"Club A",onDenied:vi.fn()};
const as_of="2031-01-01T12:00:00+00:00";
const items=["shift","agenda","campaign","private"].map((kind,i)=>({
  kind,id:crypto.randomUUID(),creator,source:"fixture",revision:"2",stage:i===0?"publish":"review",
  deadline:"2031-01-01T13:00:00+00:00",...(i===0?{work_day:"2031-01-03"}:{}),
  ...(i>=2?{post_id:crypto.randomUUID(),send_at:"2031-01-01T14:00:00+00:00"}:{}),
}));
const data={viewer,club_id:club,as_of,items};
const open=()=>fireEvent.click(screen.getByRole("button",{name:/Xem việc cần duyệt/}));
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});
beforeEach(()=>{rpc.mockReset();props.onDenied.mockReset();});
const shift={...items[0],stage:"review",work_day:"2031-01-01"};
const state={club_id:club,work_date:shift.work_day,id:shift.id,actor:creator,solver:shift.source,
  revision:2,zone:"UTC",created_at:as_of,expires_at:shift.deadline,expired:false,
  can_review:true,can_publish:false,review:null,publication:null,
  roster:[{id:crypto.randomUUID(),full_name:"TEST Dealer",label:"Night",role:"Dealer",
    starts:shift.deadline,ends:"2031-01-01T21:00:00Z"}]};
const approvedShift={...state,can_review:false,can_publish:true,
  review:{proposal_id:shift.id,decision:"approved",reviewer:viewer}};
const publishedShift={...approvedShift,can_publish:false,publication:{
  proposal_id:shift.id,run_id:crypto.randomUUID(),publisher:viewer,published_at:as_of}};
const shiftInbox=(stage:string)=>({data:{...data,items:[{...shift,stage}]}});
async function openShift(value:unknown,stage="review"){
  rpc.mockResolvedValueOnce(shiftInbox(stage)).mockResolvedValueOnce(value);
  render(<OwnerApprovals {...props}/>);open();
  const show=await screen.findByRole("button",{name:"Xem phân ca"});
  await act(async()=>{fireEvent.click(show);});
}
it.each(["review","publish"])("shows both short gaps against the current roster at %s",async stage=>{
  const v=stage==="review"?state:approvedShift;
  await openShift({data:{...v,roster:[{...state.roster[0],rest:{before:599,after:0,overlap:false}}]}},stage);
  screen.getByText("Nghỉ trước ca 9 giờ 59 phút · Dưới 10 giờ");
  screen.getByText("Nghỉ sau ca 0 giờ 0 phút · Dưới 10 giờ");
  expect(rpc).toHaveBeenCalledTimes(2);
});
it("keeps overlap separate from a sufficient adjacent gap",async()=>{
  await openShift({data:{...state,roster:[{...state.roster[0],rest:{before:600,after:null,overlap:true}}]}});
  screen.getByText("Trùng ca trong lịch hiện tại. Không thể công bố khi còn trùng giờ.");
  expect(screen.queryByText(/Dưới 10 giờ/)).toBeNull();
});
it("identifies an older reader without claiming the schedule was checked",async()=>{
  await openShift({data:state});
  screen.getByText("Chưa đối chiếu thời gian nghỉ giữa các ca.");
});
const emptyReview={proposal_id:null,decision:null,reviewer:null,reviewed_at:null};
const emptyPublication={proposal_id:null,run_id:null,publisher:null,published_at:null};
it("reads the empty PostgreSQL records returned before review",async()=>{
  await openShift({data:{...state,review:emptyReview,publication:emptyPublication}});
  expect(screen.getByRole("button",{name:"Duyệt bản 2"})).toBeEnabled();
});
it.each([{roster:[{...state.roster[0],rest:{before:-1,after:null,overlap:false}}]},
  {roster:[{...state.roster[0],rest:{before:1,after:2}}]},
  {review:{...emptyReview,reviewer:viewer}},{publication:{...emptyPublication,run_id:crypto.randomUUID()}},
  {club_id:crypto.randomUUID()},{id:crypto.randomUUID()},{revision:3},{work_date:"2031-01-02"},
  {actor:viewer},{solver:"changed"},{expired:true},{can_review:false},{expires_at:"2031-01-01T13:00:01Z"}])(
  "hides an unverified roster %#",async change=>{
    await openShift({data:{...state,...change}});
    await screen.findByRole("alert");
    expect(screen.queryByText(/TEST Dealer/)).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
it("does not show publication if another reviewer approved",async()=>{
  await openShift({data:{...approvedShift,review:{...approvedShift.review,reviewer:creator}}},"publish");
  await screen.findByRole("alert");
  expect(screen.queryByRole("button",{name:/Công bố bản/})).toBeNull();
});
it("closes a denied shift and clears the inbox",async()=>{
  await openShift({data:state});
  rpc.mockResolvedValueOnce({status:403});
  fireEvent.click(await screen.findByRole("button",{name:"Từ chối"}));
  await waitFor(()=>expect(props.onDenied).toHaveBeenCalledOnce());
  expect(screen.queryByText(/TEST Dealer/)).toBeNull();
});
it("recovers approval and lost publication without resending",async()=>{
  await openShift({data:state});
  const button=await screen.findByRole("button",{name:"Duyệt bản 2"});
  rpc.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:approvedShift})
    .mockResolvedValueOnce(shiftInbox("publish")).mockResolvedValueOnce({data:approvedShift});
  fireEvent.click(button);fireEvent.click(button);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button",{name:"Tải lại đề xuất"}));
  await screen.findByText(/Phân ca · Chờ công bố/);
  fireEvent.click(screen.getByRole("button",{name:"Xem phân ca"}));
  const publish=await screen.findByRole("button",{name:"Công bố bản 2"});
  vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(publish);expect(rpc).toHaveBeenCalledTimes(6);
  rpc.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:publishedShift})
    .mockResolvedValueOnce({data:{...data,items:[]}});
  fireEvent.click(publish);fireEvent.click(publish);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button",{name:"Tải lại đề xuất"}));
  await screen.findByText(publishedShift.publication.run_id);
  expect(rpc.mock.calls.map(c=>c[0]).filter(k=>k==="assistant_publish_shifts" || k==="assistant_review_shifts"))
    .toEqual(["assistant_review_shifts","assistant_publish_shifts"]);
});
it("reloads after a verified rejection without publishing",async()=>{
  await openShift({data:state});
  const rejected={...approvedShift,can_publish:false,review:{...approvedShift.review,decision:"rejected"}};
  rpc.mockResolvedValueOnce({data:rejected}).mockResolvedValueOnce({data:rejected})
    .mockResolvedValueOnce({data:{...data,items:[]}});
  fireEvent.click(await screen.findByRole("button",{name:"Từ chối"}));
  await screen.findByText(/Không có việc chờ duyệt/);
  expect(rpc).toHaveBeenNthCalledWith(3,"assistant_review_shifts",{
    p_club:club,p_day:shift.work_day,p_id:shift.id,p_revision:2,p_decision:"rejected"});
});
const task={...items[1],source:"parse-tournament-schedule"};
const inbox={...data,items:[task]};
const draft={club_id:club,viewer,owner:true,zone:"Asia/Ho_Chi_Minh",id:task.id,revision:2,
  actor:creator,source:task.source,audience:"club_calendar",expired:false,expires_at:task.deadline,
  decision:null,reviewer:null,receipt:null,rows:[{club_id:club,name:"TEST Floor",start_time:"2031-01-04T12:00:00Z",
    game_type:"nlh",buy_in:100000,starting_stack:20000}]};
const approve={...draft,decision:"approve",reviewer:viewer};
async function showAgenda(detail:unknown,initial=inbox){
  vi.stubEnv("VITE_ASSISTANT_AGENDA_CLUBS",club);
  rpc.mockResolvedValueOnce({data:initial}).mockResolvedValueOnce(detail);
  render(<OwnerApprovals {...props}/>);open();
  const show=await screen.findByRole("button",{name:"Duyệt lịch giải từ ảnh"});
  expect(rpc).toHaveBeenCalledTimes(1);
  await act(async()=>{fireEvent.click(show);});
}
it("matches the same PostgreSQL deadline across UTC and club offsets",async()=>{
  await showAgenda({data:{...draft,expires_at:"2031-01-01T20:00:00.488804+07:00"}},
    {...inbox,items:[{...task,deadline:"2031-01-01T13:00:00.488804+00:00"}]});
  expect(screen.getByRole("button",{name:"Duyệt bản 2"})).toBeEnabled();
});
it.each([{id:crypto.randomUUID()},{revision:3},{actor:crypto.randomUUID()},{source:"changed"},
  {owner:false},{audience:"other"},{expired:true},{expires_at:"2031-01-01T13:00:00.000001Z"},
  {decision:"approve",reviewer:creator}])("never offers a different proposal %#",async change=>{
  await showAgenda({data:{...draft,...change}});
  await screen.findByRole("alert");
  expect(screen.queryByText("TEST Floor")).toBeNull();
  expect(screen.queryByRole("button",{name:/Duyệt bản|Công bố bản/})).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});
it("clears the parent after agenda access is withdrawn",async()=>{
  await showAgenda({status:403,error:{code:"42501"}});
  await waitFor(()=>expect(props.onDenied).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(task.id)).toBeNull();
});
it("reconciles a lost approval then reloads the inbox without publishing",async()=>{
  await showAgenda({data:draft});
  const button=await screen.findByRole("button",{name:"Duyệt bản 2"});
  rpc.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:approve})
    .mockResolvedValueOnce({data:{...inbox,items:[{...task,stage:"publish"}]}});
  fireEvent.click(button);fireEvent.click(button);
  const alert=await screen.findByRole("alert");
  fireEvent.click(alert.parentElement!.querySelector("button")!);
  await screen.findByText(/Lịch giải · Chờ công bố/);
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(["assistant_approval_inbox","assistant_tour_agenda",
    "assistant_decide_agenda","assistant_tour_agenda","assistant_approval_inbox"]);
  expect(rpc.mock.calls[2][1]).toEqual({p_club:club,p_id:task.id,p_revision:2,p_action:"approve"});
});
it("drops rejected schedules after reading the server decision",async()=>{
  await showAgenda({data:draft});
  const rejected={...draft,decision:"reject",reviewer:viewer};
  rpc.mockResolvedValueOnce({data:rejected}).mockResolvedValueOnce({data:rejected})
    .mockResolvedValueOnce({data:{...inbox,items:[]}});
  fireEvent.click(screen.getByRole("button",{name:"Từ chối"}));
  await screen.findByText(/Không có việc chờ duyệt/);
  expect(rpc.mock.calls[2][1].p_action).toBe("reject");
  expect(screen.queryByText("TEST Floor")).toBeNull();
});
it("reads the published receipt before removing the inbox item",async()=>{
  await showAgenda({data:approve},{...inbox,items:[{...task,stage:"publish"}]});
  const button=await screen.findByRole("button",{name:"Công bố bản 2"});
  const tournament=crypto.randomUUID();
  const published={...approve,receipt:{ok:true,count:1,actor_id:viewer,request_id:task.id,
    tournaments:[{club_id:club,tournament_id:tournament,ok:true}]}};
  vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(button);expect(rpc).toHaveBeenCalledTimes(2);
  rpc.mockResolvedValueOnce({data:published}).mockResolvedValueOnce({data:published})
    .mockResolvedValueOnce({data:{...inbox,items:[]}});
  fireEvent.click(button);
  await screen.findByText(/Không có việc chờ duyệt/);
  expect(screen.getByText(tournament)).toBeTruthy();
  expect(rpc.mock.calls[2][1].p_action).toBe("publish");
});
it("reads live work on demand and clears the old scope on switch",async()=>{
 rpc.mockResolvedValue({data});
 const view=render(<OwnerApprovals {...props}/>);
 expect(rpc).not.toHaveBeenCalled();open();
 await screen.findByText(items[0].id);
 expect(rpc).toHaveBeenCalledWith("assistant_approval_inbox",{p_club:club});
 expect(screen.getAllByRole("link").map(a=>a.getAttribute("href"))).toEqual(["/floor","/marketing"]);
 view.rerender(<OwnerApprovals {...props} club={crypto.randomUUID()}/>);
 expect(screen.queryByText(items[0].id)).toBeNull();
});
it("clears on denial and notifies the parent",async()=>{
 rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({status:403});
 render(<OwnerApprovals {...props}/>);open();await screen.findByText(items[1].id);
 fireEvent.click(screen.getByRole("button",{name:/Tải lại/}));
 await waitFor(()=>expect(props.onDenied).toHaveBeenCalledTimes(1));
 expect(screen.queryByText(items[1].id)).toBeNull();
});
it.each([{...data,viewer:creator},{...data,club_id:creator},{...data,items:[items[1],items[1]]},
 {...data,items:[{...items[0],deadline:as_of}]},{...data,items:[{...items[0],creator:viewer}]}])
 ("rejects mismatched or stale data %#",async bad=>{
 rpc.mockResolvedValue({data:bad});render(<OwnerApprovals {...props}/>);open();
 await screen.findByRole("alert");expect(screen.queryByRole("link")).toBeNull();
});
it("does not mistake an empty list for a failed load",async()=>{
 rpc.mockResolvedValue({data:{...data,items:[]}});render(<OwnerApprovals {...props}/>);open();
 await screen.findByText(/Không có việc chờ duyệt/);
});
it("drops the open roster and action buttons when its deadline passes",async()=>{
 const deadline="2031-01-01T12:00:00.400+00:00";
 rpc.mockResolvedValueOnce({data:{...data,items:[{...shift,deadline}]}})
   .mockResolvedValueOnce({data:{...state,expires_at:deadline,roster:[{...state.roster[0],starts:deadline}]}});
 render(<OwnerApprovals {...props}/>);open();
 fireEvent.click(await screen.findByRole("button",{name:"Xem phân ca"}));
 await screen.findByText(/TEST Dealer/);await screen.findByRole("alert");
 expect(screen.queryByRole("button",{name:"Xem phân ca"})).toBeNull();
 expect(screen.queryByText(/TEST Dealer/)).toBeNull();
 expect(screen.queryByRole("button",{name:"Duyệt bản 2"})).toBeNull();
});
