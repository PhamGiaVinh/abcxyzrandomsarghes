import { MessageAttachment } from '@/components/groups/MessageAttachment';
import { useRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBookingSeen } from "./useBookingSeen";

const h = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({supabase:{rpc:h.rpc}}));
vi.mock("@/lib/featureFlags", () => ({FEATURES:{bookingPersonalReads:true,chatInboxSummary:true}}));

let observe: IntersectionObserverCallback;
const messages = Array.from({length:61},(_,i)=>String(i));
const denied=vi.fn();
function List({chat="chat", actor="agent", rows=messages,paused=false}:{paused?:boolean;chat?:string; actor?:string; rows?:string[]}) {
  const list = useRef<HTMLDivElement>(null);
  useBookingSeen(list,actor,"club",chat,rows,denied,paused);
  return <div ref={list}>{rows.map(id=><p key={id} data-booking-incoming={id}>{id}</p>)}</div>;
}
function display(ids:string[],height=80) {
  observe(ids.map(id=>({
    target:document.querySelector('[data-booking-incoming="'+id+'"]'),
    isIntersecting:height>0,intersectionRect:{height},boundingClientRect:{height:80},
  } as IntersectionObserverEntry)),{} as IntersectionObserver);
}
beforeEach(()=>{
  denied.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver",class {
    constructor(cb:IntersectionObserverCallback){observe=cb;}
    observe(){} unobserve(){} disconnect(){}
  });
  h.rpc.mockReset().mockReturnValue({abortSignal:h.read});
  h.read.mockReset().mockResolvedValue({data:true,error:null});
});
afterEach(()=>{ cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals(); });

it("suspends receipts during booking verification without losing confirmed ids",async()=>{
  const view=render(<List/>);
  display(["1"]);await vi.advanceTimersByTimeAsync(400);
  display(["2"]);await vi.advanceTimersByTimeAsync(180);
  view.rerender(<List paused/>);
  display(["3"]);await vi.advanceTimersByTimeAsync(500);
  expect(h.rpc).toHaveBeenCalledOnce();
  view.rerender(<List/>);
  display(["1","2"]);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).toHaveBeenCalledTimes(2);
  expect(h.rpc.mock.calls[1][1].p_messages).toEqual(["2"]);
});

it("acknowledges only dwelled, visible incoming ids and skips a quick scroll",async()=>{
  render(<List/>);
  display(["1","2"]);display(["2"],0);display(["3"],4);
  await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith("booking_mark_seen_v1",{
    p_actor:"agent",p_chat:"chat",p_club:"club",p_messages:["1"],
  });
  display(["1"]);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).toHaveBeenCalledOnce();
});
it("does not mark hidden, old actor or previous conversation bubbles",async()=>{
  const state=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  const view=render(<List/>);
  display(["1"]);await vi.advanceTimersByTimeAsync(400);
  state.mockReturnValue("visible");fireEvent(document,new Event("visibilitychange"));
  display(["2"]);view.rerender(<List actor="other" chat="other"/>);
  await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).not.toHaveBeenCalled();
});
it("batches a page, retries failed acknowledgements and publishes only confirmed changes",async()=>{
  const onSeen=vi.fn();
  window.addEventListener("booking-seen",onSeen);
  try {
    h.read.mockResolvedValueOnce({error:{code:"network"}});
    render(<List/>);display(messages);await vi.advanceTimersByTimeAsync(500);
    expect(onSeen).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15000);
    expect(h.rpc.mock.calls.map(([,args])=>args.p_messages.length)).toEqual([60,60,1]);
    expect(h.rpc.mock.calls[0]).toEqual(h.rpc.mock.calls[1]);
    expect(onSeen).toHaveBeenCalledTimes(2);
  } finally { window.removeEventListener("booking-seen",onSeen); }
});
it("cancels an in-flight acknowledgement on navigation",async()=>{
  h.read.mockImplementationOnce(()=>new Promise(()=>{}));
  const view=render(<List/>);
  display(["1"]);await vi.advanceTimersByTimeAsync(500);
  act(()=>view.unmount());
  expect(h.read.mock.calls[0][0].aborted).toBe(true);
});

it("retains dwell time across live inserts and observes new bubbles",async()=>{
  const view=render(<List rows={["1"]}/>);
  display(["1"]);await vi.advanceTimersByTimeAsync(200);
  view.rerender(<List rows={["1","2"]}/>);
  display(["2"]);await vi.advanceTimersByTimeAsync(180);
  expect(h.rpc.mock.calls.map(([,a])=>a.p_messages)).toEqual([["1"]]);
  await vi.advanceTimersByTimeAsync(200);
  expect(h.rpc.mock.calls.map(([,a])=>a.p_messages)).toEqual([["1"],["2"]]);
});

it("keeps an in-flight read when history is prepended and drains the next batch",async()=>{
  let finish!:(value:unknown)=>void;
  h.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  const view=render(<List rows={["2"]}/>);
  display(["2"]);await vi.advanceTimersByTimeAsync(400);
  view.rerender(<List rows={["1","2"]}/>);
  expect(h.read.mock.calls[0][0].aborted).toBe(false);
  display(["1","2"]);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).toHaveBeenCalledOnce();
  finish({data:true});await vi.advanceTimersByTimeAsync(1);
  expect(h.rpc.mock.calls.map(([,a])=>a.p_messages)).toEqual([["2"],["1"]]);
});

it("keeps a failed read queued across a refresh but discards it on a reader change",async()=>{
  h.read.mockResolvedValue({error:{code:"network"}});
  const view=render(<List rows={["1"]}/>);
  display(["1"]);await vi.advanceTimersByTimeAsync(400);
  view.rerender(<List rows={["1","2"]}/>);
  await vi.advanceTimersByTimeAsync(15000);
  expect(h.rpc).toHaveBeenCalledTimes(2);
  expect(h.rpc.mock.calls[1]).toEqual(h.rpc.mock.calls[0]);
  view.rerender(<List actor="agent-b" rows={["1","2"]}/>);
  await vi.advanceTimersByTimeAsync(16000);
  expect(h.rpc).toHaveBeenCalledTimes(2);
  display(["1"]);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc.mock.calls[2][1]).toEqual({p_actor:"agent-b",p_chat:"chat",p_club:"club",p_messages:["1"]});
});

it("ignores delayed visibility from a replaced bubble and a stale reader",async()=>{
  const view=render(<List rows={["1"]}/>);
  const old=document.querySelector("[data-booking-incoming]")!;
  display(["1"]);await vi.advanceTimersByTimeAsync(200);
  view.rerender(<List rows={[]}/>);
  view.rerender(<List rows={["1"]}/>);
  display(["1"]);
  observe([{target:old,isIntersecting:false} as IntersectionObserverEntry],{} as IntersectionObserver);
  await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).toHaveBeenCalledOnce();
  view.rerender(<List actor="agent-b" rows={["1"]}/>);
  display(["1"]);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc.mock.calls.map(([,a])=>a.p_actor)).toEqual(["agent","agent-b"]);
});

it("stops retries after access is denied and lets a new reader start independently",async()=>{
  h.read.mockResolvedValueOnce({status:403,error:{code:"42501"}});
  const seen=vi.fn();
  window.addEventListener("booking-seen",seen);
  try {
    const view=render(<List rows={["1"]}/>);
    display(["1"]);await vi.advanceTimersByTimeAsync(400);
    view.rerender(<List rows={["1","2"]}/>);
    fireEvent(window,new Event("online"));
    display(["2"]);await vi.advanceTimersByTimeAsync(31000);
    expect(h.rpc).toHaveBeenCalledOnce();
    expect(seen).not.toHaveBeenCalled();
    expect(denied).toHaveBeenCalledOnce();
    view.rerender(<List actor="agent-b" rows={["1","2"]}/>);
    display(["1"]);await vi.advanceTimersByTimeAsync(400);
    expect(h.rpc.mock.calls.map(([,a])=>a.p_actor)).toEqual(["agent","agent-b"]);
    expect(seen).toHaveBeenCalledOnce();
  } finally {window.removeEventListener("booking-seen",seen);}
});

it('does not turn a temporary receipt failure into loss of access',async()=>{
  h.read.mockResolvedValueOnce({status:503,error:{code:'unavailable'}});
  render(<List rows={['1']}/>);
  display(['1']);await vi.advanceTimersByTimeAsync(400);
  expect(denied).not.toHaveBeenCalled();
});

it('ignores late denials after changing the active booking',async()=>{
  let finish!:(value:unknown)=>void;
  h.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  const view=render(<List rows={['1']}/>);
  display(['1']);await vi.advanceTimersByTimeAsync(400);
  view.rerender(<List chat="other" rows={['2']}/>);
  await act(async()=>finish({status:403,error:{code:'42501'}}));
  expect(denied).not.toHaveBeenCalled();
  display(['2']);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc.mock.calls.map(([,args])=>args.p_chat)).toEqual(['chat','other']);
});

it('only acknowledges a loaded, visible thumbnail and drops stale dwell timers on renewal',async()=>{
  function Photo({url}:{url:string}){
    const list=useRef<HTMLDivElement>(null);
    const imageRef=useBookingSeen(list,'agent','club','chat',messages);
    return <div ref={list}><MessageAttachment type="image" url={url} imageRef={imageRef} bookingIncoming="photo"/></div>;
  }
  const view=render(<Photo url="https://test.invalid/first"/>);
  const image=()=>view.container.querySelector('img')!;
  expect(image()).not.toHaveAttribute('data-booking-incoming');
  fireEvent.error(image());
  await vi.advanceTimersByTimeAsync(500);
  expect(h.rpc).not.toHaveBeenCalled();
  view.rerender(<Photo url="https://test.invalid/second"/>);
  fireEvent.load(image());
  expect(image()).toHaveAttribute('data-booking-incoming','photo');
  display(['photo']);await vi.advanceTimersByTimeAsync(150);
  view.rerender(<Photo url="https://test.invalid/third"/>);
  expect(image()).not.toHaveAttribute('data-booking-incoming');
  await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.load(image());
  display(['photo']);await vi.advanceTimersByTimeAsync(400);
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith('booking_mark_seen_v1',{
    p_actor:'agent',p_club:'club',p_chat:'chat',p_messages:['photo'],
  });
});
