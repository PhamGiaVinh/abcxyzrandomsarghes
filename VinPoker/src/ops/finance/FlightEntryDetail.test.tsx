import { FlightEntrySummary } from "./FlightEntrySummary";
import { act,cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import { FlightEntryDetail } from "./FlightEntryDetail";
import { parseEntryDetail } from "./flightEntryContract";

vi.mock("@/lib/featureFlags",()=>({FEATURES:{ownerFlightEntryDetail:true}}));
const h=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/SupabaseClientContext",()=>({useSupabaseClient:()=>h}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(k:string)=>k,i18n:{language:"en"}})}));
const uid=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const B=uid(2),C=uid(3),created="2026-12-29T10:12:34.123456Z";
const flight={buys:2,firstEntries:1,reentries:1,uniquePlayers:1};
const event={...flight,buys:3,firstEntries:2};
const scope={flight,event,asOf:created,clubId:uid(1),eventId:uid(4),tournamentId:B};
const flights=[{...flight,id:B,name:"Flight B"},{...flight,id:C,name:"Flight C",buys:1,reentries:0}];
const rows=[{id:uid(7),flight:C,created,code:"C-1",pay:"1000000",again:false},
 {id:uid(6),flight:B,created,code:"R-B2",pay:"9007199254740993",again:true},
 {id:uid(5),flight:B,created,code:"B-1",pay:"1000000",again:false}];
const all={flights,summary:scope,rows,count:3,kind:"all",selected:null,more:false};
beforeEach(()=>{h.rpc.mockReset().mockImplementation((_name,args)=>{
 const result=rows.filter(row=>(!args.p_flight_id||args.p_flight_id===row.flight)&&
    (args.p_kind==="all"||row.again===(args.p_kind==="again")));
 return {abortSignal:async()=>({data:{...all,rows:result,count:result.length,selected:args.p_flight_id,kind:args.p_kind}})};
})});
beforeEach(()=>{
 const scroll=Object.getOwnPropertyDescriptor(HTMLElement.prototype,"scrollIntoView");
 Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{value:vi.fn(),configurable:true});
 return ()=>{
  if(scroll)Object.defineProperty(HTMLElement.prototype,"scrollIntoView",scroll);
  else Reflect.deleteProperty(HTMLElement.prototype,"scrollIntoView");
 };
});
afterEach(cleanup);
async function open(){
 const view=render(<FlightEntryDetail scope={scope}/>);
 expect(h.rpc).not.toHaveBeenCalled();
 await act(async()=>{fireEvent.click(screen.getByText("flightDetail.open"));});
 return view;
}
it("drills from an event to B, then re-entries, then the empty C filter",async()=>{
 await open();await screen.findByText("C-1");
 expect(screen.getByText(/9,007,199,254,740,993/)).toBeVisible();
 fireEvent.click(screen.getByText("Flight B"));
 await screen.findByText("R-B2");
 expect(screen.queryByText("C-1")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"flightKpi.reentries"}));
 await screen.findByText("R-B2");
 expect(screen.queryByText("B-1")).toBeNull();
 fireEvent.click(screen.getByText("Flight C"));
 await screen.findByText("flightDetail.empty");
 expect(h.rpc).toHaveBeenLastCalledWith("get_flight_entry_detail_v1",{
  p_club_id:scope.clubId,p_tournament_id:B,p_event_id:scope.eventId,p_flight_id:C,p_kind:"again",
  p_before_id:null,p_before_time:null});
});
it("keeps the selected detail and warns on a newer KPI without requesting another page",async()=>{
 const view=await open();await screen.findByText("R-B2");
 view.rerender(<FlightEntryDetail scope={{...scope,asOf:"2026-12-29T11:00:00Z",event:{...event,buys:4,reentries:2}}}/>);
 expect(screen.getByText("flightDetail.changed")).toBeVisible();
 expect(h.rpc).toHaveBeenCalledTimes(1);
});
it("drops late rows after scope changes",async()=>{
 let finish!:(r:unknown)=>void;
 h.rpc.mockReturnValueOnce({abortSignal:()=>new Promise(r=>{finish=r})});
 const view=await open();
 view.rerender(<FlightEntryDetail scope={{...scope,clubId:uid(99)}}/>);
 await act(async()=>finish({data:all}));
 await screen.findByRole("alert");
 expect(screen.queryByText("C-1")).toBeNull();
});
it("retries an unavailable page without falling back to zero",async()=>{
 h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:null})});
 await open();await screen.findByRole("alert");
 fireEvent.click(screen.getByText("flightDetail.refresh"));
 await screen.findByText("C-1");
});
it("keeps the server cursor precise, including ties, and restores page one",async()=>{
 const total={buys:26,firstEntries:26,reentries:0,uniquePlayers:26};
 const list=Array.from({length:26},(_,i)=>({...rows[2],code:"Ticket "+i,id:uid(90-i)}));
 const sample={...all,summary:{...scope,event:total,flight:total},flights:[{...total,id:B,name:"Flight B"}],count:26};
 h.rpc.mockImplementation((_,args)=>({abortSignal:async()=>({data:{...sample,more:!args.p_before_id,
  rows:args.p_before_id?list.slice(25):list.slice(0,25)}})}));
 await open();fireEvent.click(await screen.findByText("flightDetail.next"));
 await screen.findByText("Ticket 25");
 const second=screen.getByRole("heading",{name:/flightKpi.event · flightKpi.buys/});
 expect(second).toHaveFocus();
 expect(second).toHaveTextContent("flightDetail.records · 26 / 26");
 expect(screen.getByRole("list")).toHaveAttribute("start","26");
 expect(h.rpc.mock.calls[1][1]).toMatchObject({p_before_time:created,p_before_id:uid(66)});
 fireEvent.click(screen.getByText("flightDetail.prev"));
 await waitFor(()=>expect(screen.getByText("Ticket 0")).toBeVisible());
 expect(screen.getByRole("heading")).toHaveTextContent("1–25 / 26");
 expect(screen.getByRole("heading")).toHaveFocus();
});
it.each([
 {summary:{...scope,clubId:uid(90)}},{summary:{...scope,eventId:uid(90)}},
 {summary:{...scope,tournamentId:C}},{flights:[flights[0],flights[0]]},
 {rows:[rows[0],rows[0],rows[2]]},{rows:[{...rows[0],flight:uid(8)},...rows.slice(1)]},
 {rows:[...rows].reverse()},{rows:[{...rows[0],pay:"-5"},...rows.slice(1)]},
 {rows:[{...rows[0],again:true},...rows.slice(1)]},
 {selected:C},{kind:"again"},{more:true},{count:30},
])("rejects inconsistent detail %#",bad=>{
 expect(()=>parseEntryDetail({...all,...bad},scope,null,"all")).toThrow();
});

it("opens the selected flight's re-entries directly from the KPI and closes on background",async()=>{
 h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:scope})});
 render(<FlightEntrySummary clubId={scope.clubId} tournamentId={B} revision="r1"/>);
 fireEvent.click(await screen.findByRole("button",{name:"flightKpi.flight · flightKpi.reentries"}));
 expect(await screen.findByText("R-B2")).toBeVisible();
 expect(screen.queryByText("C-1")).toBeNull();
 expect(h.rpc.mock.calls[1][1]).toMatchObject({p_flight_id:B,p_kind:"again"});
 const hidden=vi.spyOn(document,"hidden","get").mockReturnValue(true);
 try{fireEvent(document,new Event("visibilitychange"));expect(screen.queryByText("R-B2")).toBeNull();}
 finally{hidden.mockRestore()}
});

it.each([
  { rows:[{...rows[0],flight:B},...rows.slice(1)] },
  { rows:[rows[0],rows[1],{...rows[2],again:true}] },
  { summary:{...scope,event:{...event,uniquePlayers:3}} },
  { rows:[rows[0],{...rows[1],created:"2026-12-29T10:12:34.123457Z"},rows[2]] },
  { rows:[rows[0],{...rows[1],created:"2026-12-29T17:12:34.123456+07:00",id:uid(9)},rows[2]] },
])("hides contradictory flight rows instead of showing misleading receipts %#",async bad=>{
  h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:{...all,...bad}})});
  await open();
  expect(await screen.findByRole("alert")).toHaveTextContent("flightKpi.unknown");
  expect(screen.queryByText("R-B2")).toBeNull();
});

it("keeps valid sub-millisecond ordering even with a larger next ID",()=>{
  const ordered=[rows[0],{...rows[1],created:"2026-12-29T10:12:34.123455Z",id:uid(9)},
    {...rows[2],created:"2026-12-29T10:12:34.123454Z"}];
  expect(parseEntryDetail({...all,rows:ordered},scope,null,"all").rows).toEqual(ordered);
});

it("does not reopen receipt details after the event becomes unverified and recovers",async()=>{
  const panel=(revision:string)=><FlightEntrySummary clubId={scope.clubId} tournamentId={B} revision={revision}/>;
  h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:scope})});
  const view=render(panel("1"));
  fireEvent.click(await screen.findByRole("button",{name:"flightKpi.flight · flightKpi.reentries"}));
  await screen.findByText("R-B2");
  h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:{...scope,event:null}})});
  view.rerender(panel("2"));
  await screen.findByText("flightKpi.unknown");
  h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:scope})});
  await act(async()=>view.rerender(panel("3")));
  expect(screen.getByText("flightDetail.open")).toHaveAttribute("aria-expanded","false");
  expect(h.rpc).toHaveBeenCalledTimes(4);
});

it.each(["extra buy","skipped row","repeat id","changed mix","overdrawn flight","older snapshot"] as const)(
 "restarts a filtered review without mixing pages on %s",async problem=>{
 const total={buys:26,firstEntries:26,reentries:0,uniquePlayers:26};
 const list=Array.from({length:26},(_,i)=>({...rows[2],code:"Bill "+i,id:uid(90-i)}));
 const base={...all,kind:"first",summary:{...scope,event:total,flight:total},
   flights:[{...total,id:B,name:"Flight B"}],count:26};
 const split={buys:25,firstEntries:25,reentries:0,uniquePlayers:25};
 const paired={...base,summary:{...base.summary,flight:split},flights:[
   {...split,id:B,name:"Flight B"},{...flights[1]}]};
 const first=problem==="overdrawn flight"?paired:base;
 const extra={...total,buys:27,firstEntries:27,uniquePlayers:27};
 const changed=problem==="extra buy"?{...base,count:27,summary:{...scope,event:extra,flight:extra},
    flights:[{...extra,id:B,name:"Flight B"}]}:problem==="changed mix"?paired:first;
 const tail=problem==="skipped row"?[]:problem==="repeat id"?
   [{...list[25],id:list[0].id,created:"2026-12-29T10:12:34.123455Z"}]:
   problem==="extra buy"?[list[25],{...list[25],id:uid(64),code:"Bill 26"}]:list.slice(25);
 const next={...changed,rows:tail,summary:{...changed.summary,
   asOf:problem==="older snapshot"?"2026-12-29T10:12:34.123455Z":"2026-12-29T10:12:34.123457Z"}};
 h.rpc.mockImplementation((_,args)=>({abortSignal:async()=>({data:args.p_before_id?
   next:{...first,rows:list.slice(0,25),more:true}})}));
 render(<FlightEntryDetail scope={scope} drill={{selected:null,kind:"first"}}/>);
 fireEvent.click(await screen.findByText("flightDetail.next"));
 expect(await screen.findByRole("alert")).toHaveTextContent("flightDetail.restart");
 expect(screen.queryByText("Bill 25")).toBeNull();
 expect(screen.queryByText("flightDetail.empty")).toBeNull();
 fireEvent.click(screen.getByText("flightDetail.refresh"));
 await screen.findByText("Bill 0");
 expect(h.rpc.mock.calls[2][1]).toMatchObject({p_kind:"first",p_before_id:null,p_before_time:null});
 expect(h.rpc).toHaveBeenCalledTimes(3);
});

it("reselects B re-entries after filtering C, without resetting the filter on a background poll",async()=>{
 h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:scope})});
 const panel=(revision:string)=><FlightEntrySummary clubId={scope.clubId} tournamentId={B} revision={revision}/>;
 const view=render(panel("1"));
 const again=await screen.findByRole("button",{name:"flightKpi.flight · flightKpi.reentries"});
 fireEvent.click(again);
 await screen.findByText("R-B2");
 fireEvent.click(screen.getByText("Flight C"));
 await screen.findByText("flightDetail.empty");
 h.rpc.mockReturnValueOnce({abortSignal:async()=>({data:{...scope,asOf:"2026-12-29T10:13:00Z"}})});
 await act(async()=>view.rerender(panel("2")));
 expect(screen.getByText("flightDetail.empty")).toBeVisible();
 expect(h.rpc).toHaveBeenCalledTimes(4);
 fireEvent.click(again);
 expect(h.rpc).toHaveBeenCalledTimes(5);
 expect(h.rpc.mock.calls[4][1]).toMatchObject({p_club_id:scope.clubId,p_flight_id:B,p_kind:"again",p_before_id:null,p_before_time:null});
 expect(await screen.findByText("R-B2")).toBeVisible();
 expect(screen.queryByText("B-1")).toBeNull();
 expect(screen.queryByText("C-1")).toBeNull();
});

it("discards a pending C response when reselecting the original B metric",async()=>{
 const view=render(<FlightEntryDetail scope={scope} drill={{selected:B,kind:"again"}}/>);
 await screen.findByText("R-B2");
 let release!:(response:unknown)=>void;
 let pending!:AbortSignal;
 h.rpc.mockReturnValueOnce({abortSignal:(signal:AbortSignal)=>{
  pending=signal;
  return new Promise(resolve=>{release=resolve});
 }});
 fireEvent.click(screen.getByText("Flight C"));
 expect(pending.aborted).toBe(false);
 view.rerender(<FlightEntryDetail scope={scope} drill={{selected:B,kind:"again"}}/>);
 expect(pending.aborted).toBe(true);
 await screen.findByText("R-B2");
 await act(async()=>release({data:{...all,rows:[],count:0,selected:C,kind:"again"}}));
 expect(screen.getByText("R-B2")).toBeVisible();
 expect(screen.queryByText("flightDetail.empty")).toBeNull();
});

it("keeps the active flight and entry type with the receipts, including an empty filter",async()=>{
 await open();
 expect(screen.getByRole("heading")).toHaveTextContent("flightKpi.event · flightKpi.buys");
 expect(screen.getByRole("heading")).toHaveTextContent("flightDetail.records · 3");
 expect(screen.getByRole("heading")).not.toHaveTextContent("flightDetail.page");
 expect(screen.getByRole("heading")).not.toHaveFocus();
 fireEvent.click(screen.getByText("Flight B"));
 await screen.findByText("R-B2");
 fireEvent.click(screen.getByRole("button",{name:"flightKpi.reentries"}));
 await screen.findByText("R-B2");
 expect(screen.getByRole("heading")).toHaveTextContent("Flight B · flightKpi.reentries");
 expect(screen.getByRole("heading")).toHaveTextContent("flightDetail.records · 1");
 expect(screen.getByRole("heading")).toHaveFocus();
 fireEvent.click(screen.getByText("Flight C"));
 await screen.findByText("flightDetail.empty");
 expect(screen.getByRole("heading")).toHaveTextContent("Flight C · flightKpi.reentries");
 expect(screen.getByRole("heading")).not.toHaveTextContent("1–0");
 expect(screen.getByRole("heading")).toHaveFocus();
});
it("keeps equal flight labels distinct through sorting, filters and receipts",async()=>{
 const same=flights.map((f,i)=>({...f,name:i?"  ĐÊM   HÀ NỘI  ".normalize("NFD"):"Đêm Hà Nội"}));
 h.rpc.mockImplementation((_name,args)=>{
  const result=rows.filter(row=>!args.p_flight_id||row.flight===args.p_flight_id);
  return {abortSignal:async()=>({data:{...all,flights:args.p_flight_id?[...same].reverse():same,
   rows:result,count:result.length,selected:args.p_flight_id}})};
 });
 await open();await screen.findByText("C-1");
 expect(screen.getByText("R-B2").closest("li")).toHaveTextContent("#00000002");
 expect(screen.getByText("C-1").closest("li")).toHaveTextContent("#00000003");
 fireEvent.click(screen.getByRole("button",{name:/#00000002/}));
 await screen.findByText("B-1");
 expect(screen.getByRole("heading")).toHaveTextContent("#00000002");
 expect(screen.getByRole("button",{name:/#00000002/})).toHaveAttribute("aria-pressed","true");
 expect(screen.queryByText("C-1")).toBeNull();
 expect(h.rpc.mock.calls.at(-1)?.[1].p_flight_id).toBe(B);
});
it("uses full IDs for colliding short codes and differentiates the event selector",async()=>{
 const other="20000000-0000-4000-8000-000000000002";
 const same=flights.map((f,i)=>({...f,id:i?other:B,name:"flightKpi.event"}));
 h.rpc.mockReturnValue({abortSignal:async()=>({data:{...all,flights:same,
  rows:rows.map(row=>row.flight===C?{...row,flight:other}:row)}})});
 await open();await screen.findByText("C-1");
 expect(screen.getByText("C-1").closest("li")).toHaveTextContent("#"+other);
 expect(screen.getByText("R-B2").closest("li")).toHaveTextContent("#"+B);
 expect(screen.getByText("flightKpi.event").closest("button")).toHaveAttribute("aria-pressed","true");
});
