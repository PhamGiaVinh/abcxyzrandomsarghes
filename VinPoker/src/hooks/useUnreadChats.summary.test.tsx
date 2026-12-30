import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseInboxSummary } from "@/lib/chatInboxSummary";
import { useUnreadChats } from "./useUnreadChats";

const h = vi.hoisted(() => ({
  actor: "00000000-0000-4000-8000-000000000001",
  read: vi.fn(), rpc: vi.fn(), sound: vi.fn(), status:vi.fn(), events: new Map<string, (change?:unknown) => void>(),
}));
vi.mock("@/hooks/useAuth", () => ({useAuth: () => ({user: {id:h.actor}, session:null})}));
vi.mock("@/lib/featureFlags", () => ({ FEATURES:{chatInboxSummary:true,chatThreadSound:true} }));
vi.mock("@/lib/notifySound", () => ({playNotifySound:h.sound}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{
  rpc:h.rpc,
  channel: () => {
    const channel = {
      on: (_:string, scope:{table:string}, fn:(change?:unknown)=>void) => {h.events.set(scope.table, fn);return channel;},
      subscribe: (fn?:(status:string)=>void) => {h.status.mockImplementation(fn ?? (()=>{}));return channel;},
    };
    return channel;
  }, removeChannel: vi.fn(),
}}));

const id = "00000000-0000-4000-8000-000000000002";
const latest = {sender_id:id,kind:"text",created_at:"2026-12-29T08:00:00Z",content:"quiet"};
const threads = ["dm","group","booking"].map((space,i)=>({space,id,unread:[501,700,3][i],latest:null}));
beforeEach(() => {
  localStorage.clear();h.sound.mockClear();
  h.read.mockReset().mockResolvedValue({data:{actor:h.actor,threads}});
  h.rpc.mockReset().mockReturnValue({abortSignal:h.read});
});
afterEach(cleanup);

it("keeps spaces separate even with the same id and never requests preview text for navigation",async()=>{
  const hook=renderHook(()=>useUnreadChats());
  await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  expect(hook.result.current.conversations).toBe(3);
  expect(hook.result.current.perChat).toEqual({[id]:3});
  expect(h.rpc).toHaveBeenCalledWith("chat_inbox_summary_v1",{p_previews:false});
});

it("refreshes after a read on another device and drops private previews when membership changes",async()=>{
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[{...threads[1],latest}]}});
  const hook=renderHook(()=>useUnreadChats(true));
  await waitFor(()=>expect(hook.result.current.spaces?.group[id]?.latest?.content).toBe("quiet"));
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[{...threads[1],unread:0,latest}]}});
  act(()=>h.events.get("chat_group_members")!({eventType:"UPDATE"}));
  await waitFor(()=>expect(hook.result.current.conversations).toBe(0));
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[]}});
  act(()=>h.events.get("chat_group_members")!({eventType:"UPDATE"}));
  await waitFor(()=>expect(hook.result.current.spaces?.group).toEqual({}));
  expect(h.sound).not.toHaveBeenCalled();
});

it("rejects mixed actors, duplicate rows and unexpected previews",()=>{
  expect(()=>parseInboxSummary({actor:id,threads},h.actor,true)).toThrow();
  expect(()=>parseInboxSummary({actor:h.actor,threads:[...threads,threads[0]]},h.actor,true)).toThrow();
  expect(()=>parseInboxSummary({actor:h.actor,threads:[{...threads[1],latest}]},h.actor,false)).toThrow();
});

it("removes stale content on a failed refresh and recovers on reconnect",async()=>{
  const hook=renderHook(()=>useUnreadChats(true));
  await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  h.read.mockResolvedValueOnce({error:{message:"failed"}});
  await act(()=>hook.result.current.refresh());
  expect(hook.result.current.error).toBeTruthy();
  expect(hook.result.current.spaces).toBeUndefined();
  act(()=>{window.dispatchEvent(new Event("online"));});
  await waitFor(()=>expect(hook.result.current.error).toBeNull());
  expect(hook.result.current.spaces?.dm[id].unread).toBe(501);
});

it("silences only the chosen thread without hiding counters or suppressing a different space",async()=>{
  localStorage.setItem("vbacker:quiet:v1:"+h.actor+":dm:"+id,"1");
  const hook=renderHook(()=>useUnreadChats());
  await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  async function update(dm:number,group:number){
    const next=[{...threads[0],unread:dm},{...threads[1],unread:group},threads[2]];
    h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:next}});
    await act(()=>hook.result.current.refresh());
  }
  await update(502,700);
  expect(hook.result.current.count).toBe(1205);
  expect(h.sound).not.toHaveBeenCalled();
  await update(500,701);
  await update(500,701);
  expect(h.sound).toHaveBeenCalledTimes(1);
  localStorage.clear();
  await update(501,701);
  expect(h.sound).toHaveBeenCalledTimes(2);
});

it.each(["rejoin","local","focus"] as const)("reconciles silently on %s without waiting for the poll",async mode=>{
  const hook=renderHook(()=>useUnreadChats());
  await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[threads[2]]}});
  act(()=>{
    if(mode==="rejoin") h.status("SUBSCRIBED");
    else window.dispatchEvent(new Event(mode==="local"?"chat-receipt":"focus"));
  });
  await waitFor(()=>expect(hook.result.current.count).toBe(3));
  expect(hook.result.current.conversations).toBe(1);
  expect(h.sound).not.toHaveBeenCalled();
});

it("hides revoked group content immediately and ignores a late pre-removal snapshot",async()=>{
  const prior={data:{actor:h.actor,threads:[{...threads[1],latest},threads[2]]}};
  h.read.mockResolvedValueOnce(prior);
  const hook=renderHook(()=>useUnreadChats(true));
  await waitFor(()=>expect(hook.result.current.spaces?.group[id]?.latest?.content).toBe("quiet"));
  let finish!:(value:unknown)=>void;
  let fresh!:(value:unknown)=>void;
  h.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockImplementationOnce(()=>new Promise(resolve=>{fresh=resolve;}));
  await act(async()=>{void hook.result.current.refresh();});
  await act(async()=>{h.events.get("chat_group_members")!({eventType:"DELETE",old:{user_id:h.actor,group_id:id}});});
  expect(hook.result.current.spaces?.group[id]).toBeUndefined();
  expect(hook.result.current.spaces?.booking[id].unread).toBe(3);
  expect(hook.result.current.count).toBe(3);
  expect(hook.result.current.conversations).toBe(1);
  await act(async()=>finish(prior));
  expect(hook.result.current.spaces?.group[id]).toBeUndefined();
  await act(async()=>fresh({data:{actor:h.actor,threads:[]}}));
  expect(hook.result.current.count).toBe(0);
  expect(h.sound).not.toHaveBeenCalled();
});

it("keeps the group when another member leaves",async()=>{
  const hook=renderHook(()=>useUnreadChats(true));
  await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  act(()=>h.events.get("chat_group_members")!({eventType:"DELETE",old:{user_id:id,group_id:id}}));
  expect(hook.result.current.spaces?.group[id].unread).toBe(700);
  await waitFor(()=>expect(h.read).toHaveBeenCalledTimes(2));
});

it.each([
  ["chat_group_members",{eventType:"DELETE",old:{}}],
  ["chat_groups",{eventType:"DELETE",old:{id}}],
  ["chat_groups",{eventType:"UPDATE",new:{id,deleted_at:latest.created_at}}],
] as const)("retires revoked previews on %s even while refresh is pending",async(table,event)=>{
  const hook=renderHook(()=>useUnreadChats(true));
  await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[threads[0],threads[2]]}});
  act(()=>h.events.get(table)!(event));
  expect(hook.result.current.spaces?.group).toEqual({});
  expect(hook.result.current.count).toBe(504);
  expect(hook.result.current.conversations).toBe(2);
  await waitFor(()=>expect(h.read).toHaveBeenCalledTimes(2));
});

it("retires previews immediately offline and ignores a late result even after another device reads",async()=>{
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[{...threads[1],latest}]}});
  const hook=renderHook(()=>useUnreadChats(true));
  await waitFor(()=>expect(hook.result.current.spaces?.group[id].latest?.content).toBe("quiet"));
  let finish!:(v:unknown)=>void;
  h.read.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}));
  act(()=>h.events.get("chat_group_members")!({eventType:"UPDATE"}));
  await waitFor(()=>expect(h.read).toHaveBeenCalledTimes(2));
  act(()=>window.dispatchEvent(new Event("offline")));
  expect(hook.result.current.spaces).toBeUndefined();
  expect(hook.result.current.error).toBeTruthy();
  await act(async()=>{h.status("SUBSCRIBED");await hook.result.current.refresh()});
  expect(h.read).toHaveBeenCalledTimes(2);
  h.read.mockResolvedValueOnce({data:{actor:h.actor,threads:[]}});
  act(()=>window.dispatchEvent(new Event("online")));
  await waitFor(()=>expect(hook.result.current.conversations).toBe(0));
  await act(async()=>finish({data:{actor:h.actor,threads}}));
  expect(hook.result.current.count).toBe(0);
  expect(hook.result.current.error).toBeNull();
  expect(h.sound).not.toHaveBeenCalled();
});

it("waits for connectivity when mounted offline", async()=>{
  const net=vi.spyOn(navigator,"onLine","get").mockReturnValue(false);
  try {
    const hook=renderHook(()=>useUnreadChats(true));
    await waitFor(()=>expect(hook.result.current.error).toBeTruthy());
    expect(h.read).not.toHaveBeenCalled();
    net.mockReturnValue(true);
    // A suspended phone may miss the online event.
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(()=>expect(hook.result.current.count).toBe(1204));
  } finally {net.mockRestore()}
});
