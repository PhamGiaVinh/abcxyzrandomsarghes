import {fireEvent,render,screen} from "@testing-library/react";
import {it,expect,vi,beforeEach} from "vitest";
import {MarketingStaffManager} from "./MarketingStaffManager";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));
const club=crypto.randomUUID(), user=crypto.randomUUID(), grant=crypto.randomUUID();
beforeEach(()=>{
 rpc.mockReset();
 rpc.mockImplementation(async (name:string,args:Record<string,unknown>)=>{
   if(name==="marketing_list_club_members")return {data:{members:[
     {user_id:user,name:"Manager",is_marketer:true},
     {user_id:crypto.randomUUID(),name:"Guest",is_marketer:false}]}};
   if(name==="assistant_campaign_delegates")return args.p_club===club?{data:{}}:{error:"forbidden"};
   if(name==="assistant_campaign_delegate")return {data:args.p_grant?{[user]:grant}:{}};
   throw Error("unexpected RPC");
 });
});
it("requires explicit confirmation and revokes only the displayed grant",async()=>{
 render(<MarketingStaffManager clubId={club}/>);
 fireEvent.click(await screen.findByText("Cấp quyền duyệt"));
 expect(rpc).toHaveBeenCalledTimes(2);
 fireEvent.click(screen.getByText("Xác nhận"));
 fireEvent.click(await screen.findByText("Thu hồi quyền duyệt"));
 expect(rpc).toHaveBeenLastCalledWith("assistant_campaign_delegate",{p_club:club,p_user:user,p_grant:true,p_expected:null});
 fireEvent.click(screen.getByText("Xác nhận"));
 await screen.findByText("Cấp quyền duyệt");
 expect(rpc).toHaveBeenLastCalledWith("assistant_campaign_delegate",{p_club:club,p_user:user,p_grant:false,p_expected:grant});
});
it("drops open confirmations on club switch and fails closed independently of membership",async()=>{
 const view=render(<MarketingStaffManager clubId={club}/>);
 fireEvent.click(await screen.findByText("Cấp quyền duyệt"));
 view.rerender(<MarketingStaffManager clubId={crypto.randomUUID()}/>);
 await screen.findByRole("alert");
 expect(screen.queryByText("Xác nhận")).toBeNull();
 expect(screen.queryByText("Cấp quyền duyệt")).toBeNull();
 expect(screen.getByText("Manager")).toBeTruthy();
});
