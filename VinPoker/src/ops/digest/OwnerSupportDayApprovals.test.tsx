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
 expect(screen.getAllByRole("link").map(a=>a.getAttribute("href"))).toEqual(["/dealer-swing","/floor","/marketing","/marketing"]);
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
it("drops an expired snapshot instead of leaving old links visible",async()=>{
 rpc.mockResolvedValue({data:{...data,items:[{...items[0],deadline:"2031-01-01T12:00:00.400+00:00"}]}});
 render(<OwnerApprovals {...props}/>);open();
 await screen.findByRole("link");await screen.findByRole("alert");
 expect(screen.queryByRole("link")).toBeNull();
});
