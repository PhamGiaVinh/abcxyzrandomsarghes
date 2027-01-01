import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BookingSupportImage } from "./BookingSupportImage";

vi.mock("@/lib/featureFlags",()=>({FEATURES:{bookingPersonalReads:true,chatInboxSummary:true}}));
const h=vi.hoisted(()=>({rpc:vi.fn(), lookup:vi.fn(), from:vi.fn(), download:vi.fn(), revoke:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc,storage:{from:h.from}}}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));

const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const props={actor:id(1),club:id(2),chat:id(3),message:id(4),incoming:true};
const path=id(5)+"/booking/"+props.chat+"/"+id(6)+".png";
const open=()=>fireEvent.click(screen.getByText("supportImage.open"));

beforeEach(()=>{
  vi.resetAllMocks();
  h.lookup.mockResolvedValue({data:path});
  h.rpc.mockReturnValue({abortSignal:h.lookup});
  h.from.mockReturnValue({download:h.download});
  h.download.mockResolvedValue({data:new Blob(["TEST"],{type:"image/png"})});
  class URLs extends URL { static createObjectURL=()=> "blob:sample"; static revokeObjectURL=h.revoke; }
  vi.stubGlobal("URL",URLs);
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});

it("downloads only on deliberate open and revokes the blob when leaving the app",async()=>{
  render(<BookingSupportImage {...props}/>);
  expect(h.rpc).not.toHaveBeenCalled();
  open();
  const image=await screen.findByRole("img");
  expect(image.getAttribute("src")).toBe("blob:sample");
  expect(h.rpc).toHaveBeenCalledWith("booking_support_image_v1",{
    p_actor:props.actor,p_club:props.club,p_chat:props.chat,p_message:props.message,
  });
  expect(h.from).toHaveBeenCalledWith("chat-private-v1");
  expect(h.download).toHaveBeenCalledWith(path,{},expect.objectContaining({cache:"no-store"}));
  fireEvent(window,new Event("pagehide"));
  expect(screen.queryByRole("img")).toBeNull();
  expect(h.revoke).toHaveBeenCalledWith("blob:sample");
});
it.each(["https://example.invalid/public.png",path.replace(props.chat,id(7)),null])("rejects a mismatched or unavailable reference",async data=>{
  h.lookup.mockResolvedValueOnce({data});
  render(<BookingSupportImage {...props}/>);
  open();await screen.findByRole("alert");
  expect(h.download).not.toHaveBeenCalled();
  expect(h.rpc).toHaveBeenCalledOnce();
});
it("discards late downloads on actor switch",async()=>{
  let finish!:(v:unknown)=>void;
  h.download.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  const view=render(<BookingSupportImage {...props}/>);
  await act(async()=>{open()});
  const signal=h.download.mock.calls[0][2].signal;
  view.rerender(<BookingSupportImage {...props} actor={id(9)}/>);
  expect(signal.aborted).toBe(true);
  await act(async()=>finish({data:new Blob(["late"],{type:"image/png"})}));
  expect(screen.queryByRole("img")).toBeNull();
});
it("removes a displayed image on revocation without retrying or changing the claim",async()=>{
  vi.useFakeTimers();
  render(<BookingSupportImage {...props}/>);
  await act(async()=>{open();await vi.advanceTimersByTimeAsync(5)});
  expect(screen.getByRole("img")).toBeVisible();
  h.lookup.mockResolvedValueOnce({error:{code:"42501"}});
  await act(()=>vi.advanceTimersByTimeAsync(22000));
  expect(h.revoke).toHaveBeenCalledOnce();
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByRole("alert")).toBeVisible();
  expect(h.rpc).toHaveBeenCalledTimes(3);
  expect(h.download).toHaveBeenCalledOnce();
});
it("refuses a file with the wrong type and allows explicit retry",async()=>{
  h.download.mockResolvedValueOnce({data:new Blob(["bad"],{type:"text/html"})});
  render(<BookingSupportImage {...props}/>);
  open();await screen.findByRole("alert");
  fireEvent.click(screen.getByText("chatInbox.retry"));
  await screen.findByRole("img");
  expect(h.lookup).toHaveBeenCalledTimes(3);
});

it("revokes the blob and notifies the queue on a denied image read receipt",async()=>{
  const onDenied=vi.fn();
  let observe!:IntersectionObserverCallback;
  vi.stubGlobal("IntersectionObserver",class {
    constructor(cb:IntersectionObserverCallback){observe=cb}
    observe(){} unobserve(){} disconnect(){}
  });
  render(<BookingSupportImage {...props} onDenied={onDenied}/>);
  open();
  const image=await screen.findByRole('img');
  vi.useFakeTimers();
  fireEvent.load(image);
  h.lookup.mockResolvedValueOnce({status:403,error:{code:'42501'}});
  await act(async()=>{
    const rect={...image.getBoundingClientRect(),height:90,width:90,toJSON:()=>({})};
    observe([{target:image,isIntersecting:true,intersectionRect:rect,boundingClientRect:rect,
      rootBounds:null,time:0,intersectionRatio:1}],{} as IntersectionObserver);
    await vi.advanceTimersByTimeAsync(400);
  });
  expect(h.rpc.mock.calls.at(-1)?.[0]).toBe('booking_mark_seen_v1');
  expect(onDenied).toHaveBeenCalledOnce();
  expect(screen.queryByRole('img')).toBeNull();
  expect(h.revoke).toHaveBeenCalledOnce();
});

it.each(["revoked","replaced","offline"])("does not reveal a file when access changes during download: %s",async mode=>{
  const onDenied=vi.fn();
  let finish!:(v:unknown)=>void;
  h.download.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  render(<BookingSupportImage {...props} onDenied={onDenied}/>);
  await act(async()=>{open()});
  expect(h.download).toHaveBeenCalledOnce();
  h.lookup.mockResolvedValueOnce(mode==="revoked"?{status:403,error:{code:"42501"}}:
    mode==="replaced"?{data:path.replace(id(6),id(8))}:{status:0,error:{message:"offline"}});
  await act(async()=>finish({data:new Blob(["late"],{type:"image/png"})}));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByRole("alert")).toBeVisible();
  expect(h.rpc.mock.calls.map(([name])=>name)).toEqual(["booking_support_image_v1","booking_support_image_v1"]);
  expect(h.download).toHaveBeenCalledOnce();
  expect(onDenied).toHaveBeenCalledTimes(mode==="revoked"?1:0);
  expect(h.revoke).not.toHaveBeenCalled();
});

it("ignores a late authorization after the user closes the preview",async()=>{
  let finish!:(v:unknown)=>void;
  const onDenied=vi.fn();
  h.lookup.mockResolvedValueOnce({data:path}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  render(<BookingSupportImage {...props} onDenied={onDenied}/>);
  await act(async()=>{open()});
  expect(h.lookup).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent(window,new Event("offline"));
  await act(async()=>finish({status:403,error:{code:"42501"}}));
  expect(onDenied).not.toHaveBeenCalled();
  expect(screen.queryByRole("img")).toBeNull();
});


it("uses the current queue handler without downloading again on parent refresh",async()=>{
  vi.useFakeTimers();
  const first=vi.fn(),latest=vi.fn();
  const view=render(<BookingSupportImage {...props} onDenied={first}/>);
  await act(async()=>{open();await vi.advanceTimersByTimeAsync(5)});
  expect(screen.getByRole("img")).toBeVisible();
  view.rerender(<BookingSupportImage {...props} onDenied={latest}/>);
  h.lookup.mockResolvedValueOnce({status:403,error:{code:"42501"}});
  await act(()=>vi.advanceTimersByTimeAsync(10000));
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
  expect(h.download).toHaveBeenCalledOnce();
  expect(screen.queryByRole("img")).toBeNull();
});
