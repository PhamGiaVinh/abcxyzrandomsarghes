import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {beforeEach,expect,it,vi} from "vitest";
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
beforeEach(()=>{rpc.mockReset();props.onDenied.mockReset();});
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
