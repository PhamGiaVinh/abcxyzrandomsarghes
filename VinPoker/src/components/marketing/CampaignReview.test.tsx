import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {expect,it,vi,beforeEach} from "vitest";
import {CampaignReview} from "./CampaignReview";
const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const club=crypto.randomUUID(),post=crypto.randomUUID(),id=crypto.randomUUID();
const snapshot={post,club,creator:null,source:"auto_event",title:"Event",body:"Test campaign",media:[],hashtags:[],targets:{telegram:"TEST-A"}};
const data={id,club_id:club,post_id:post,revision:new Date().toISOString(),send_at:new Date().toISOString(),expires_at:new Date().toISOString(),snapshot};
const props={club,post,when:null,close:vi.fn(),refresh:vi.fn()};
beforeEach(()=>{rpc.mockReset();props.refresh.mockClear();props.close.mockClear()});
it.each([true,false])("requires explicit review before decision %s",async(accept)=>{
 rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:{status:accept?"ok":"rejected"}});
 render(<CampaignReview {...props}/>);
 await screen.findByText("Test campaign");
 expect(screen.getByText(/TEST-A/)).toBeTruthy();
 expect(rpc).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByText(accept?"Duyệt và xếp lịch":"Từ chối bản này"));
 await waitFor(()=>expect(props.refresh).toHaveBeenCalledOnce());
 expect(rpc).toHaveBeenLastCalledWith("assistant_campaign_decide",{p_club:club,p_review:id,p_accept:accept});
});
it("does not render a foreign club preview",async()=>{
 rpc.mockResolvedValueOnce({data:{...data,club_id:crypto.randomUUID()}});
 render(<CampaignReview {...props}/>);
 await screen.findByRole("alert");
 expect(screen.queryByText("Test campaign")).toBeNull();
});
it("never asserts a result after a dropped decision response",async()=>{
 rpc.mockResolvedValueOnce({data}).mockRejectedValueOnce(Error("lost"));
 render(<CampaignReview {...props}/>);
 fireEvent.click(await screen.findByText("Duyệt và xếp lịch"));
 await screen.findByRole("alert");
 expect(props.refresh).not.toHaveBeenCalled();
 expect(screen.queryByText("Duyệt và xếp lịch")).toBeNull();
});

import {CampaignReviewHistory} from "./CampaignReview";
const item = {...data, reviewer:crypto.randomUUID(), decided:new Date().toISOString(), approved:true};
it("pages by decision ID and hides history after a foreign response",async()=>{
 const items=Array.from({length:10},()=>({...item,id:crypto.randomUUID()}));
 rpc.mockResolvedValueOnce({data:{club,items,more:true}})
    .mockResolvedValueOnce({data:{club,items:[{...item,approved:false}],more:false}})
    .mockResolvedValueOnce({data:{club,items:[{...item,snapshot:{...snapshot,club:crypto.randomUUID()}}],more:false}});
 render(<CampaignReviewHistory club={club}/>);
 fireEvent.click(screen.getByText("Lịch sử phê duyệt"));
 fireEvent.click(await screen.findByText("Cũ hơn"));
 await screen.findByText("Từ chối");
 expect(rpc).toHaveBeenLastCalledWith("assistant_campaign_history",{p_club:club,p_before:items[9].id});
 fireEvent.click(screen.getByText("Mới hơn"));
 await screen.findByRole("alert");
 expect(screen.queryByText("Test campaign")).toBeNull();
});
it("does not show a delayed first club history on switching clubs",async()=>{
 let finish!:(x:unknown)=>void;
 const other=crypto.randomUUID();
 rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
   .mockResolvedValueOnce({data:{club:other,items:[],more:false}});
 const view=render(<CampaignReviewHistory club={club}/>);
 fireEvent.click(screen.getByText("Lịch sử phê duyệt"));
 view.rerender(<CampaignReviewHistory club={other}/>);
 finish({data:{club,items:[item],more:false}});
 await screen.findByText("Chưa có quyết định.");
 expect(screen.queryByText("Test campaign")).toBeNull();
});

import {PrivateCampaign} from "./CampaignReviewPrivate";
it.each([false,true])("binds the preview reaction choice (%s) to private approval",async(reaction)=>{
  vi.stubEnv("VITE_ASSISTANT_PRIVATE_BOT_IDS",JSON.stringify({[club]:411}));
  try {
    const batch=crypto.randomUUID();
    const item={batch,body:snapshot.body,recipients:1};
    const receipt={binding:crypto.randomUUID(),revision:3,state:"suppressed"};
    rpc.mockResolvedValueOnce({data:item}).mockResolvedValueOnce({data:null})
      .mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:[receipt]})
      .mockResolvedValueOnce({data:{batch,total:1,accepted:0,responded:0,evidence:[]}});
    render(<PrivateCampaign club={club} review={id} body={snapshot.body} schedule="08:00"/>);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Xem trước tin riêng"));
    const approve=await screen.findByText("Duyệt gửi tin riêng");
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Lịch dự kiến 08:00")).toBeTruthy();
    const toggle=screen.getByRole("checkbox",{name:/Thêm nút phản hồi/});
    expect((toggle as HTMLInputElement).checked).toBe(false);
    if(reaction) fireEvent.click(toggle);
    fireEvent.click(approve);
    await screen.findByText(/Đã loại khỏi lượt gửi/);
    await screen.findByText(/Chưa tính được tỷ lệ/);
    expect(rpc).toHaveBeenCalledWith(reaction?"assistant_private_approve_reaction":"assistant_private_approve",{p_club:club,p_batch:batch});
    expect(screen.queryByText("Duyệt gửi tin riêng")).toBeNull();
  }finally{vi.unstubAllEnvs();}
});
it("rejects changed content before private approval",async()=>{
  vi.stubEnv("VITE_ASSISTANT_PRIVATE_BOT_IDS",JSON.stringify({[club]:411}));
  try {
    rpc.mockResolvedValueOnce({data:{batch:crypto.randomUUID(),body:"changed",recipients:1}});
    render(<PrivateCampaign club={club} review={id} body={snapshot.body} schedule="08:00"/>);
    fireEvent.click(screen.getByText("Xem trước tin riêng"));
    await screen.findByRole("alert");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Duyệt gửi tin riêng")).toBeNull();
  }finally{vi.unstubAllEnvs();}
});

it("requires explicit stop, then reloads the batch stop record without reapproving",async()=>{
  vi.stubEnv("VITE_ASSISTANT_PRIVATE_BOT_IDS",JSON.stringify({[club]:411}));
  try {
    const batch=crypto.randomUUID();
    const recipient={binding:crypto.randomUUID(),revision:1,state:"queued"};
    const totals={batch,total:1,accepted:0,responded:0,evidence:[],stopped:null};
    rpc.mockResolvedValueOnce({data:{batch,body:snapshot.body,recipients:1}})
      .mockResolvedValueOnce({data:[recipient]}).mockResolvedValueOnce({data:totals})
      .mockResolvedValueOnce({data:true})
      .mockResolvedValueOnce({data:[{...recipient,state:"suppressed"}]})
      .mockResolvedValueOnce({data:{...totals,stopped:1}});
    render(<PrivateCampaign club={club} review={id} body={snapshot.body} schedule="08:00"/>);
    fireEvent.click(screen.getByText("Xem trước tin riêng"));
    fireEvent.click(await screen.findByText("Dừng gửi tin riêng"));
    expect(rpc).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByText("Xác nhận dừng"));
    await screen.findByText(/Đã dừng gửi tin riêng/);
    expect(rpc).toHaveBeenCalledWith("assistant_private_stop",{p_club:club,p_batch:batch});
    expect(screen.queryByText("Dừng gửi tin riêng")).toBeNull();
    expect(screen.queryByText("Duyệt gửi tin riêng")).toBeNull();
  }finally{vi.unstubAllEnvs();}
});
