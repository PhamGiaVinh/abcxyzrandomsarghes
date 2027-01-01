import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGroupPin } from "./GroupPin";
import { FEATURES } from "@/lib/featureFlags";
const h=vi.hoisted(()=>({rpc:vi.fn(),revoke:vi.fn()}));
vi.mock("@/lib/featureFlags",()=>({FEATURES:{chatGroupPin:true}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(k:string)=>k})}));
const uid=(n:number)=>"10000000-0000-4000-8000-00000000000"+n;
const pin={actor:uid(1),room:uid(2),revision:uid(3),message:uid(4),content:"First post"};
const row={group_id:pin.room,id:uid(5),content:"Second post"};
function Thread({creator=true,room=pin.room}:{creator?:boolean;room?:string}){
  const p=useGroupPin(pin.actor,room,creator,h.revoke);
  return <>{p.banner}{p.action(row)}{p.action({...row,_optimistic:true})}
    <button onClick={()=>p.invalidate()}>remove</button></>;
}
beforeEach(()=>{
  h.revoke.mockReset();
  Object.assign(FEATURES,{chatGroupPin:true});
  h.rpc.mockReset().mockImplementation(()=>({abortSignal:()=>Promise.resolve({data:pin})}));
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it("makes no request when disabled",()=>{
  Object.assign(FEATURES,{chatGroupPin:false});
  render(<Thread/>); expect(h.rpc).not.toHaveBeenCalled();
});
it("lets a member view the whole message but not change it",async()=>{
  render(<Thread creator={false}/>);
  fireEvent.click(await screen.findByText(pin.content));
  expect(screen.queryByText("groupPin.remove")).toBeNull();
  expect(screen.queryByLabelText("groupPin.pin")).toBeNull();
  expect(screen.getByRole("dialog")).toHaveTextContent(pin.content);
});
it("submits the expected revision once and refreshes after a stale update",async()=>{
  render(<Thread/>);
  const button=await screen.findByLabelText("groupPin.pin");
  fireEvent.click(button);
  expect(h.rpc).toHaveBeenCalledTimes(1);
  h.rpc.mockImplementationOnce(()=>({abortSignal:()=>Promise.resolve({data:false})}));
  const confirm=screen.getByText("groupPin.replace");
  fireEvent.click(confirm);fireEvent.click(confirm);
  await screen.findByText("groupPin.changed");
  expect(h.rpc).toHaveBeenCalledTimes(3);
  expect(h.rpc.mock.calls[1]).toEqual(["set_group_pin_v1",{p_group:pin.room,p_message:row.id,p_expected:pin.revision}]);
});
it("clears the current pin after a server readback",async()=>{
  render(<Thread/>);fireEvent.click(await screen.findByLabelText("groupPin.remove"));
  h.rpc.mockImplementationOnce(()=>({abortSignal:()=>Promise.resolve({data:true})}))
    .mockImplementationOnce(()=>({abortSignal:()=>Promise.resolve({data:{...pin,message:null,content:null}})}));
  fireEvent.click(screen.getByText("groupPin.remove"));
  await waitFor(()=>expect(h.rpc).toHaveBeenCalledTimes(3));
  expect(h.rpc.mock.calls[1][1].p_message).toBeNull();
  expect(screen.queryByText(pin.content)).toBeNull();
});
it("drops content and revokes on loss of access",async()=>{
  render(<Thread/>);await screen.findByText(pin.content);
  h.rpc.mockImplementationOnce(()=>({abortSignal:()=>Promise.resolve({data:null,error:null})}));
  fireEvent.click(screen.getByText("remove"));
  expect(screen.queryByText(pin.content)).toBeNull();
  await waitFor(()=>expect(h.revoke).toHaveBeenCalledOnce());
});
it("rejects a different group and ignores stale completion",async()=>{
  let resolve!:(r:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>({abortSignal:()=>new Promise(r=>{resolve=r;})}));
  const view=render(<Thread/>);view.rerender(<Thread room={uid(7)}/>);
  await screen.findByText("groupPin.retry");
  await act(async()=>resolve({data:pin}));
  expect(screen.queryByText(pin.content)).toBeNull();
});
it("does not display a private attachment path",async()=>{
  h.rpc.mockImplementationOnce(()=>({abortSignal:()=>Promise.resolve({data:{...pin,content:"private-chat:v1:secret"}})}));
  render(<Thread/>);await screen.findByText("chatReply.attachment");
  expect(screen.queryByText(/secret/)).toBeNull();
});
