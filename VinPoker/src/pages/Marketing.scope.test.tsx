import {act, fireEvent, render, screen} from "@testing-library/react";
import {MemoryRouter, useNavigate} from "react-router-dom";
import {beforeEach, expect, it, vi} from "vitest";
import Marketing from "./Marketing";

const h=vi.hoisted(()=>({ actor:"first",owner:"a",rpc:vi.fn(),clubs:["a","b"] }));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:h.actor},isClubOwner:true})}));
vi.mock("@/hooks/useOperationalCapabilities",()=>({useOperationalCapabilities:()=>({
  allows:()=>true,hasFacet:(key:string,id:string)=>key==="can_owner"?id===h.owner:h.clubs.includes(id)
})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock("@/components/marketing/PostComposer",()=>({
  PostComposer:({clubId,enabledChannels}:{clubId:string;enabledChannels:string[]})=>
    <div><output>{clubId+":"+enabledChannels.join(",")}</output><textarea aria-label="draft"/></div>
}));
function Nav(){
  const navigate=useNavigate();
  return <button onClick={()=>navigate("/marketing?club=b")}>go B</button>;
}
const view=(search="")=><MemoryRouter initialEntries={["/marketing"+search]}><Nav/><Marketing/></MemoryRouter>;
beforeEach(()=>{
  h.actor="first";h.owner="a";h.clubs=["a","b"];
  h.rpc.mockReset().mockImplementation(async(name,args)=>{
    if(name==="marketing_my_clubs")return {data:["a","b"].map(id=>({id,name:"Club "+id}))};
    if(name==="marketing_list_enabled_channels")return {data:{channels:[args.p_club_id==="a"?"telegram":"facebook"]}};
    throw Error("unexpected write");
  });
});
it("opens the selected marketing club with no owner tools inherited from A",async()=>{
  render(view("?club=b"));
  expect(await screen.findByText("b:facebook")).toBeVisible();
  expect(screen.getAllByRole("tab")).toHaveLength(2);
  expect(h.rpc.mock.calls).toEqual([["marketing_my_clubs"],["marketing_list_enabled_channels",{p_club_id:"b"}]]);
});
it.each(["","?club=missing","?club=a&club=b","?club="])("requires explicit selection for ambiguous or stale URLs %s",async query=>{
  render(view(query));
  await screen.findByRole("combobox");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(h.rpc.mock.calls).toEqual([["marketing_my_clubs"]]);
});
it("drops scoped form state and ignores a late channel list when changing club",async()=>{
  let finish!:(value:unknown)=>void;
  const normal=h.rpc.getMockImplementation()!;
  h.rpc.mockImplementation((name,args)=>args?.p_club_id==="a"?new Promise(resolve=>{finish=resolve}):normal(name,args));
  render(view("?club=a"));
  await screen.findByRole("combobox");
  expect(screen.getAllByRole("tab")).toHaveLength(5);
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"A only"}});
  fireEvent.click(screen.getByText("go B"));
  expect(await screen.findByText("b:facebook")).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue("");
  await act(async()=>finish({data:{channels:["telegram"]}}));
  expect(screen.getByText("b:facebook")).toBeVisible();
  expect(screen.getAllByRole("tab")).toHaveLength(2);
});
it("ignores removed membership even if the marketing list still has that club",async()=>{
  const r=render(view("?club=a"));
  await screen.findByText("a:telegram");
  h.actor="second";h.owner="";h.clubs=["b"];
  r.rerender(view("?club=a"));
  expect(screen.queryByRole("textbox")).toBeNull();
  await screen.findByRole("combobox");
  expect(screen.queryByRole("tab")).toBeNull();
  expect(h.rpc.mock.calls.map(x=>x[0])).toEqual(["marketing_my_clubs","marketing_list_enabled_channels","marketing_my_clubs"]);
});

it("keeps the club and draft on channel failure, then retries only its channel lookup",async()=>{
  const normal=h.rpc.getMockImplementation()!;
  h.rpc.mockImplementationOnce(normal).mockResolvedValueOnce({error:{code:"503"}});
  render(view("?club=b"));
  expect(await screen.findByRole("alert")).toHaveTextContent("marketing.channelError");
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"River draft"}});
  fireEvent.click(screen.getByText("common.retry"));
  expect(await screen.findByText("b:facebook")).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue("River draft");
  expect(h.rpc.mock.calls.slice(1)).toEqual(Array(2).fill(["marketing_list_enabled_channels",{p_club_id:"b"}]));
});
