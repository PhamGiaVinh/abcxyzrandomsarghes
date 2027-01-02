import { useRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useBookingSeen } from "./useBookingSeen";

const h = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({supabase:{rpc:h.rpc}}));
vi.mock("@/lib/featureFlags", () => ({FEATURES:{bookingPersonalReads:true,chatInboxSummary:true}}));

let observe: IntersectionObserverCallback;
const messages = Array.from({length:61},(_,i)=>String(i));
function List({chat="chat", actor="agent"}:{chat?:string; actor?:string}) {
  const list = useRef<HTMLDivElement>(null);
  useBookingSeen(list,actor,"club",chat,messages);
  return <div ref={list}>{messages.map(id=><p key={id} data-booking-incoming={id}>{id}</p>)}</div>;
}
function display(ids:string[],height=80) {
  observe(ids.map(id=>({
    target:document.querySelector('[data-booking-incoming="'+id+'"]'),
    isIntersecting:height>0,intersectionRect:{height},boundingClientRect:{height:80},
  } as IntersectionObserverEntry)),{} as IntersectionObserver);
}
beforeEach(()=>{
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver",class {
    constructor(cb:IntersectionObserverCallback){observe=cb;}
    observe(){} disconnect(){}
  });
  h.rpc.mockReset().mockReturnValue({abortSignal:h.read});
  h.read.mockReset().mockResolvedValue({data:true,error:null});
});
afterEach(()=>{ cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals(); });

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
