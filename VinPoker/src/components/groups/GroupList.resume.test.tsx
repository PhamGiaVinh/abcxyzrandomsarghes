import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { GroupList } from "./GroupList";

const fixture = vi.hoisted(() => ({ membership: vi.fn(), refresh: () => {}, status: (_status:string)=>{} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({user:{id:"actor"}}) }));
vi.mock("./CreateGroupDialog", () => ({CreateGroupDialog:()=>null}));
vi.mock("./DiscoverGroupsDialog", () => ({DiscoverGroupsDialog:()=>null}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{
  channel: () => {
    const ch = {on: (_event:string, _scope:unknown, fn:()=>void) => {fixture.refresh=fn; return ch}, subscribe:(fn:(status:string)=>void)=>{fixture.status=fn;return ch}};
    return ch;
  },
  removeChannel: vi.fn(),
  from: (table:string) => {
    const q = {select:()=>q,eq:()=>q,in:()=>q,is:()=>q,order:()=>q,limit:()=>q,
      abortSignal:()=>table==="chat_group_members" ? fixture.membership() :
        {data:table==="chat_groups"?[{id:"g",name:"PRIVATE GROUP",updated_at:"2026-12-01"}]:[]}};
    return q;
  }
}}));
afterEach(()=>{vi.restoreAllMocks();fixture.membership.mockReset()});

it("hides stale groups while membership is rechecked after returning to the app",async()=>{
  let resolve!:(rows:unknown)=>void;
  fixture.membership.mockResolvedValueOnce({data:[{group_id:"g"}]})
    .mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  render(<MemoryRouter><GroupList/></MemoryRouter>);
  await screen.findByText("PRIVATE GROUP");
  fireEvent(window,new Event("pagehide"));
  expect(screen.queryByText("PRIVATE GROUP")).toBeNull();
  await act(async()=>{fixture.refresh()});
  expect(fixture.membership).toHaveBeenCalledTimes(1);
  await act(async()=>{fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}))});
  expect(fixture.membership).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("PRIVATE GROUP")).toBeNull();
  await act(async()=>resolve({data:[]}));
  expect(screen.queryByText("PRIVATE GROUP")).toBeNull();
});

it("does not read offline and reloads the active group list when connectivity returns",async()=>{
  const online=vi.spyOn(navigator,"onLine","get").mockReturnValue(false);
  fixture.membership.mockResolvedValue({data:[{group_id:"g"}]});
  await act(async()=>{render(<MemoryRouter><GroupList/></MemoryRouter>)});
  expect(fixture.membership).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  fireEvent(window,new Event("online"));
  await screen.findByText("PRIVATE GROUP");
  expect(fixture.membership).toHaveBeenCalledTimes(1);
});

it("reconciles membership on Realtime rejoin even when the network never went offline",async()=>{
  fixture.membership.mockResolvedValueOnce({data:[{group_id:"g"}]}).mockResolvedValue({data:[]});
  render(<MemoryRouter><GroupList/></MemoryRouter>);
  await screen.findByText("PRIVATE GROUP");
  await act(async()=>fixture.status("SUBSCRIBED"));
  expect(screen.queryByText("PRIVATE GROUP")).toBeNull();
  expect(fixture.membership).toHaveBeenCalledTimes(2);
});
