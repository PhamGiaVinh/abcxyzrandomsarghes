import {fireEvent, render, screen} from "@testing-library/react";
import {expect,it,vi,beforeEach} from "vitest";
import {CampaignDelivery} from "./CampaignReviewDelivery";
const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
const club=crypto.randomUUID(), id=crypto.randomUUID(), now=new Date().toISOString();
const item={attempt_id:id,post_id:crypto.randomUUID(),channel:"telegram",target:"TEST-A",attempted_at:now,
 followup_at:null,ready:true,reported:null,receipt:null,sent_at:null,actor:null,checked_at:null,outcome:null,evidence_ref:null};
const data={club,history:false,more:false,items:[item]};
beforeEach(()=>rpc.mockReset());
async function open() {
 render(<CampaignDelivery club={club}/>);
 fireEvent.click(screen.getByText("Đối soát gửi bài"));
 await screen.findByText(/TEST-A/);
}
function enter(){
 fireEvent.change(screen.getByLabelText("Kết quả kiểm tra"),{target:{value:"partial"}});
 expect(screen.getByText("Ghi nhận kết quả")).toBeDisabled();
 fireEvent.change(screen.getByLabelText("Mã bằng chứng"),{target:{value:"TEST-01"}});
 fireEvent.click(screen.getByText("Ghi nhận kết quả"));
}
it("records an observation and reloads without initiating another delivery",async()=>{
 rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:{...data,items:[]}});
 await open();
 enter();
 await screen.findByText("Không có lần gửi cần kiểm tra.");
 expect(rpc.mock.calls.map(c=>c[0])).toEqual(["assistant_campaign_delivery_list","assistant_campaign_review_delivery","assistant_campaign_delivery_list"]);
 expect(rpc.mock.calls[1][1]).toEqual({p_club:club,p_attempt:id,p_outcome:"partial",p_evidence:"TEST-01"});
});
it("handles lost response and a late conflicting receipt",async()=>{
 rpc.mockResolvedValueOnce({data}).mockRejectedValueOnce(Error("lost")).mockResolvedValueOnce({data:{...data,history:true,
 items:[{...item,actor:crypto.randomUUID(),checked_at:now,outcome:"partial",evidence_ref:"TEST-01",reported:"sent",receipt:"late-1",sent_at:now}]}});
 await open();
 enter();
 await screen.findByText(/Chưa xác nhận được/);
 fireEvent.click(screen.getByText("Đã đối soát"));
 await screen.findByText(/Biên nhận khác/);
 expect(screen.getByText(/late-1/)).toBeTruthy();
 expect(screen.queryByText("Ghi nhận kết quả")).toBeNull();
});
it("withholds controls during grace period and drops foreign data on refresh",async()=>{
 rpc.mockResolvedValueOnce({data:{...data,items:[{...item,ready:false}]}}).mockResolvedValueOnce({data:{...data,club:crypto.randomUUID()}});
 await open();
 expect(screen.queryByText("Ghi nhận kết quả")).toBeNull();
 fireEvent.click(screen.getByText("Tải lại"));
 await screen.findByRole("alert");
 expect(screen.queryByText(/TEST-A/)).toBeNull();
});
