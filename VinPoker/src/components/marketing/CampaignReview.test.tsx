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
