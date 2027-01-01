import { act,fireEvent,render,screen,cleanup } from "@testing-library/react";
import { it,expect,vi,afterEach } from "vitest";
import { FlightEntrySummary } from "./FlightEntrySummary";
const client=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/SupabaseClientContext",()=>({useSupabaseClient:()=>client}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(k:string)=>k,i18n:{language:"vi"}})}));
const clubId="10000000-0000-4000-8000-000000000001";
const tournamentId="20000000-0000-4000-8000-000000000002";
const data={clubId,tournamentId,eventId:"30000000-0000-4000-8000-000000000003",asOf:"2026-12-29T12:00:00Z",
  flight:{buys:2,firstEntries:1,reentries:1,uniquePlayers:1},
  event:{buys:3,firstEntries:2,reentries:1,uniquePlayers:1}};
afterEach(()=>{ cleanup(); vi.useRealTimers(); client.rpc.mockReset(); });
function show(value:unknown){
 client.rpc.mockReturnValue({abortSignal:async()=>({data:value,error:null})});
 return render(<FlightEntrySummary clubId={clubId} tournamentId={tournamentId} revision="1"/>);
}
it("keeps first entries per flight distinct from people in the whole event",async()=>{
 show(data);
 expect(await screen.findByText("3")).toBeVisible();
 expect(screen.getAllByText("1")).toHaveLength(5);
});
it("rejects a different club",async()=>{
 show({...data,clubId:tournamentId});
 expect(await screen.findByRole("alert")).toBeVisible();
 expect(screen.queryByText("3")).toBeNull();
});
it("rejects an event where the breakdown cannot reconcile",async()=>{
 show({...data,event:{...data.event,reentries:2}});
 expect(await screen.findByRole("alert")).toBeVisible();
});

it("does not report a drop in buys on a delayed snapshot", async () => {
  const { rerender } = show(data);
  expect(await screen.findByText("3")).toBeVisible();
  const older = { ...data, asOf: "2026-12-29T11:59:00Z", event: data.flight };
  client.rpc.mockReturnValue({ abortSignal: async () => ({ data: older, error: null }) });
  await act(async () => {
    rerender(<FlightEntrySummary clubId={clubId} tournamentId={tournamentId} revision="2"/>);
  });
  expect(screen.getByText("3")).toBeVisible();
});

function slowReads(){
  vi.useFakeTimers();
  const reads:{signal:AbortSignal;respond:(data:unknown)=>void}[]=[];
  client.rpc.mockReturnValue({abortSignal:(signal:AbortSignal)=>new Promise(resolve=>{
    reads.push({signal,respond:value=>resolve({data:value,error:null})});
  })});
  const view=(revision:string,club=clubId)=><FlightEntrySummary clubId={club} tournamentId={tournamentId} revision={revision}/>;
  const {rerender,unmount}=render(view("1"));
  return {reads,refresh:(revision:string,club?:string)=>rerender(view(revision,club)),unmount};
}

it("keeps a slow read alive through the five-second poll and collapses bursts into one follow-up",async()=>{
  const {reads,refresh}=slowReads();
  await act(()=>vi.advanceTimersByTimeAsync(5000));
  refresh("2");refresh("3");refresh("4");
  expect(reads).toHaveLength(1);
  expect(reads[0].signal.aborted).toBe(false);
  expect(screen.getByRole("status")).toHaveTextContent("rakePanel.sync");
  await act(()=>vi.advanceTimersByTimeAsync(1500));
  await act(async()=>reads[0].respond(data));
  expect(screen.getByText("3")).toBeVisible();
  expect(reads).toHaveLength(2);
  await act(async()=>reads[1].respond({...data,asOf:"2026-12-29T12:00:09Z",event:{...data.event,buys:4,reentries:2}}));
  expect(screen.getByText("4")).toBeVisible();
  expect(screen.queryByRole("status")).toBeNull();
  expect(reads).toHaveLength(2);
});

it("keeps a hard deadline even during polls and ignores the late response after recovery",async()=>{
  const {reads,refresh}=slowReads();
  await act(()=>vi.advanceTimersByTimeAsync(5000));
  refresh("2");
  await act(()=>vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByRole("alert")).toHaveTextContent("flightKpi.unknown");
  expect(reads[0].signal.aborted).toBe(true);
  expect(reads).toHaveLength(2);
  await act(async()=>reads[1].respond(data));
  await act(async()=>reads[0].respond(null));
  expect(screen.getByText("3")).toBeVisible();
});

it("expires repeated timestamps independently of the rake feed and clears the warning on fresh data",async()=>{
  const {reads,refresh}=slowReads();
  await act(async()=>reads[0].respond(data));
  await act(()=>vi.advanceTimersByTimeAsync(12000));
  refresh("2");
  await act(async()=>reads[1].respond(data));
  await act(()=>vi.advanceTimersByTimeAsync(3000));
  expect(screen.getByRole("status")).toHaveTextContent("rakePanel.stale");
  refresh("3");
  await act(async()=>reads[2].respond({...data,asOf:"2026-12-29T12:00:16Z"}));
  expect(screen.queryByRole("status")).toBeNull();
});

it("drops the pending refresh and previous reading on club switch and unmount",async()=>{
  const {reads,refresh,unmount}=slowReads();
  await act(async()=>reads[0].respond(data));
  refresh("2");refresh("3");
  refresh("4",tournamentId);
  expect(screen.queryByText("3")).toBeNull();
  expect(reads[1].signal.aborted).toBe(true);
  await act(async()=>reads[1].respond(data));
  expect(reads).toHaveLength(3);
  refresh("5",tournamentId);
  unmount();
  expect(reads[2].signal.aborted).toBe(true);
  await act(()=>vi.advanceTimersByTimeAsync(20000));
  expect(reads).toHaveLength(3);
});

it("keeps the newer KPI when timestamps differ only in PostgreSQL microseconds", async()=>{
  const {reads,refresh}=slowReads();
  await act(async()=>reads[0].respond({...data,asOf:"2026-12-29T12:00:00.123457Z"}));
  refresh("2");
  await act(async()=>reads[1].respond({...data,event:data.flight,asOf:"2026-12-29T19:00:00.123456+07:00"}));
  expect(screen.getByText("3")).toBeVisible();
});

it("does not show three distinct players when two of three buys belong to one player",async()=>{
  show({...data,event:{...data.event,uniquePlayers:3}});
  const alert=await screen.findByRole("alert");
  expect(alert).toHaveTextContent("flightKpi.unknown");
  expect(screen.queryByText("3")).toBeNull();
  client.rpc.mockReturnValue({abortSignal:async()=>({data,error:null})});
  fireEvent.click(screen.getByRole("button",{name:"flightDetail.refresh"}));
  expect(await screen.findByText("3")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("allows a paid re-entry when the first seat was a free ticket",async()=>{
  const paid={buys:1,firstEntries:0,reentries:1,uniquePlayers:1};
  show({...data,flight:paid,event:paid});
  expect(await screen.findByText("flightKpi.event")).toBeVisible();
  expect(screen.getAllByText("0")).toHaveLength(2);
});

it("keeps the flight timestamp boundary across a failed read and a retry",async()=>{
  const {reads,refresh}=slowReads();
  await act(async()=>reads[0].respond(data));
  refresh("2");
  await act(()=>vi.advanceTimersByTimeAsync(10000));
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"flightDetail.refresh"}));
  await act(async()=>reads[2].respond({...data,asOf:"2026-12-29T11:59:59Z",event:data.flight}));
  expect(screen.getByRole("alert")).toBeVisible();
  refresh("3");
  await act(async()=>reads[3].respond({...data,asOf:"2026-12-29T12:00:25Z"}));
  expect(screen.getByText("3")).toBeVisible();
});

it("does not reset freshness on an equivalent timestamp with a different offset",async()=>{
  const {reads,refresh}=slowReads();
  await act(async()=>reads[0].respond(data));
  await act(()=>vi.advanceTimersByTimeAsync(12000));
  refresh("2");
  await act(async()=>reads[1].respond({...data,asOf:"2026-12-29T19:00:00+07:00"}));
  await act(()=>vi.advanceTimersByTimeAsync(3000));
  expect(screen.getByRole("status")).toHaveTextContent("rakePanel.stale");
});

it("shows the recovered total immediately without announcing missed buys as new activity",async()=>{
  const {reads,refresh}=slowReads();
  await act(async()=>reads[0].respond(data));
  await act(()=>vi.advanceTimersByTimeAsync(15000));
  refresh("2");
  await act(async()=>reads[1].respond({...data,asOf:"2026-12-29T12:00:17Z",event:{...data.event,buys:5,reentries:3}}));
  expect(screen.getByText("5")).toBeVisible();
  await act(()=>vi.advanceTimersByTimeAsync(300));
  expect(screen.queryAllByText("+2")).toHaveLength(0);
  refresh("3");
  await act(async()=>reads[2].respond({...data,asOf:"2026-12-29T12:00:22Z",event:{...data.event,buys:6,reentries:4}}));
  await act(()=>vi.advanceTimersByTimeAsync(300));
  expect(screen.getAllByText("+1")).toHaveLength(2);
});

it("keeps the original freshness deadline while a failed poll hides the totals",async()=>{
  const {reads,refresh}=slowReads();
  await act(async()=>reads[0].respond(data));
  await act(()=>vi.advanceTimersByTimeAsync(4000));
  refresh("2");
  await act(()=>vi.advanceTimersByTimeAsync(10000));
  expect(screen.getByRole("alert")).toBeVisible();
  refresh("3");
  await act(async()=>reads[2].respond(data));
  await act(()=>vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByRole("status")).toHaveTextContent("rakePanel.stale");
});
