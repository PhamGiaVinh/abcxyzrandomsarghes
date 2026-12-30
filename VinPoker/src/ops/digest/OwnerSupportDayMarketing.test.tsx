import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import OwnerApprovals from "./OwnerSupportDayApprovals";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const club=crypto.randomUUID(),viewer=crypto.randomUUID(),post=crypto.randomUUID(),review=crypto.randomUUID();
const props={club,viewer,name:"Club A",onDenied:vi.fn()};
const row={kind:"campaign",id:post,post_id:post,stage:"review",creator:crypto.randomUUID(),source:"auto_event",
  revision:"2031-01-01 12:00:00.123456+00",deadline:"2031-01-01T12:10:00+00:00",send_at:"2031-01-01T15:00:00+00:00"};
const batch={...row,id:crypto.randomUUID(),kind:"private"};
const campaign={club,viewer,kind:"campaign",id:post,post,review,revision:row.revision,send_at:row.send_at,
  task:row,status:"pending",content:{body:"TEST channel",title:null,media:[],hashtags:["#TEST"],targets:{telegram:"TEST_A"}}};
const direct={...campaign,kind:"private",id:batch.id,task:batch,content:{body:"TEST private",bot:987,recipients:4,eligible:3}};
const list=(items:unknown[])=>({data:{club_id:club,viewer,as_of:"2031-01-01T12:00:00+00:00",items}});
beforeEach(()=>{rpc.mockReset();props.onDenied.mockReset();vi.stubEnv("VITE_ASSISTANT_PRIVATE_BOT_IDS",JSON.stringify({[club]:987}));});
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});
async function open(value:unknown,privateMode=false){
  rpc.mockResolvedValueOnce(list([privateMode?batch:row])).mockResolvedValueOnce(value);
  render(<OwnerApprovals {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:"Xem việc cần duyệt"}));
  const button=await screen.findByRole("button",{name:privateMode?"Xem tin riêng":"Xem chiến dịch"});
  await act(async()=>{fireEvent.click(button);});
}
it.each([{club:viewer},{viewer:club},{post:review},{revision:"other"},{send_at:row.deadline},
  {task:{...row,creator:viewer}},{task:{...row,deadline:row.send_at}},{content:{...campaign.content,targets:{}}}])(
 "hides stale or unscoped content %#",async change=>{
  await open({data:{...campaign,...change}});
  screen.getByRole("alert");expect(screen.queryByText(/TEST channel/)).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});
it("only reads on open and confirms the channel separately from private sends",async()=>{
  await open({data:campaign});
  expect(rpc).toHaveBeenLastCalledWith("assistant_marketing_review_detail",{p_club:club,p_kind:"campaign",p_id:post,p_review:null});
  screen.getByText("TEST channel");screen.getByText(/TEST_A/);
  const button=screen.getByRole("button",{name:"Duyệt và xếp lịch"});
  vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(button);expect(rpc).toHaveBeenCalledTimes(2);
  rpc.mockResolvedValueOnce({data:{status:"ok"}}).mockResolvedValueOnce({data:{...campaign,status:"approved",decided:row.deadline}})
    .mockResolvedValueOnce(list([]));
  fireEvent.click(button);fireEvent.click(button);
  await screen.findByText(/Đã duyệt lịch đăng/);screen.getByText(review);
  expect(rpc).toHaveBeenNthCalledWith(3,"assistant_campaign_decide",{p_club:club,p_review:review,p_accept:true});
  expect(rpc).toHaveBeenCalledTimes(5);
});
it("shows a rejection only after its decision receipt",async()=>{
  await open({data:campaign});
  rpc.mockResolvedValueOnce({data:{status:"rejected"}}).mockResolvedValueOnce({data:{...campaign,status:"rejected",decided:row.deadline}})
    .mockResolvedValueOnce(list([]));
  fireEvent.click(screen.getByRole("button",{name:"Từ chối"}));
  await screen.findByText(/Đã từ chối chiến dịch/);screen.getByText(review);
  expect(rpc).toHaveBeenNthCalledWith(3,"assistant_campaign_decide",{p_club:club,p_review:review,p_accept:false});
});
it("hides private content for another bot",async()=>{
  await open({data:{...direct,content:{...direct.content,bot:988}}},true);
  screen.getByRole("alert");expect(screen.queryByText("TEST private")).toBeNull();
});
it("does not approve when no eligible recipient remains",async()=>{
  await open({data:{...direct,content:{...direct.content,eligible:0}}},true);
  expect(screen.getByRole("button",{name:"Duyệt gửi tin riêng"})).toBeDisabled();
});
it("reads the pinned private decision after disconnect, never re-queues",async()=>{
  await open({data:direct},true);screen.getByText(/3\/4/);
  vi.spyOn(window,"confirm").mockReturnValue(true);
  const button=screen.getByRole("button",{name:"Duyệt gửi tin riêng"});
  rpc.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:{...direct,status:"approved",decided:row.deadline}})
    .mockResolvedValueOnce(list([]));
  fireEvent.click(button);fireEvent.click(button);
  await screen.findByRole("alert");expect(screen.queryByText("TEST private")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Kiểm tra lại quyết định"}));
  await screen.findByText(/Đã duyệt tin riêng/);screen.getByText(batch.id);
  expect(rpc).toHaveBeenNthCalledWith(3,"assistant_private_approve",{p_club:club,p_batch:batch.id});
  expect(rpc).toHaveBeenNthCalledWith(4,"assistant_marketing_review_detail",{p_club:club,p_kind:"private",p_id:batch.id,p_review:review});
  expect(rpc).toHaveBeenCalledTimes(5);
});
it("does not accept an unrelated receipt",async()=>{
  await open({data:campaign});
  rpc.mockResolvedValueOnce({data:{status:"rejected"}}).mockResolvedValueOnce({data:{...campaign,review:viewer,status:"rejected",decided:row.deadline}});
  fireEvent.click(screen.getByRole("button",{name:"Từ chối"}));await screen.findByRole("alert");
  expect(screen.queryByText(viewer)).toBeNull();
});
it("clears the parent when owner access ends",async()=>{
  await open({status:403});await waitFor(()=>expect(props.onDenied).toHaveBeenCalledOnce());
  expect(screen.queryByText(post)).toBeNull();
});
