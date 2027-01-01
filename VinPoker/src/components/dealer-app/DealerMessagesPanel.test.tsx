import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DealerNotificationBell } from "./DealerNotificationBell";
import { DealerSchedule, useScheduleDate } from "./DealerSchedule";
import DealerHome from "@/pages/dealer/DealerHome";
import WorkMessages from "@/pages/WorkMessages";

const h=vi.hoisted(()=>({today:"2026-12-30",rpc:vi.fn(),pending:false,selected:1,active:true,seen:false,enabled:true,weekFailed:false}));
const uid=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const scope=()=>({dealerId:uid(h.selected),clubId:uid(h.selected+10),clubName:"Club "+h.selected,
  userId:uid(90),status:h.active?"active":"inactive"});
const shift={dealerId:uid(1),clubId:uid(11),id:uid(60),workDate:"2026-12-31",status:"published",
  scheduledStartAt:"2026-12-31T10:00:00Z",scheduledEndAt:"2026-12-31T16:00:00Z"};
const dispatch=()=>({assignment:uid(21),session:uid(22),attendance:uid(23),dispatched:"2026-12-30T12:00:00Z",
 incoming:true,table:"Table "+h.selected,tournament:"Sunday Main",seen:h.seen?"2026-12-30T12:01:00Z":null});
const snapshot=()=>({actor:uid(90),club:scope().clubId,dealer:scope().dealerId,rows:[dispatch()]});
vi.mock("@/lib/featureFlags",()=>({FEATURES:{get dealerPendingTasks(){return h.pending},get dealerDispatchNotices(){return h.enabled},workChat:true,clubTasks:true}}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:uid(90)},loading:false,session:null})}));
vi.mock("@/hooks/dealer/useDealerLink",()=>({useDealerLink:()=>({dealer:scope(),isDealer:true,source:"live",loading:false})}));
vi.mock("@/hooks/dealer/useTodayShift",()=>({useTodayShift:()=>({data:null})}));
vi.mock("@/lib/dealerApp/dataSource",()=>({dealerDataSource:()=>"live"}));
vi.mock("./home/QuickActionGrid",()=>({QuickActionGrid:()=>null}));
vi.mock("./home/UpcomingShiftList",()=>({UpcomingShiftList:()=>null}));
vi.mock("@/hooks/staff/useStaffLink",()=>({useStaffLink:()=>({staff:null})}));
vi.mock("@/lib/dealerApp/clock",()=>({localTodayDate:()=>h.today}));
vi.mock("@/hooks/dealer/useWeeklySchedule",()=>({useWeeklySchedule:()=>({isSuccess:!h.weekFailed,isError:h.weekFailed,data:[
 shift,{...shift,clubId:uid(99)},{...shift,dealerId:uid(99)},{...shift,status:"draft"},{...shift,workDate:"2026-12-27"},
]})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("@/components/groups/ClubTasks",()=>({TaskWorkspace:({club,pendingDealer}:{club:string;pendingDealer?:string})=><div data-pending={pendingDealer}>{club}</div>}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));
function ChosenDay(){const [date]=useScheduleDate();return <div>Selected {date}</div>}
function mount(path="/dealer/messages?view=alerts", realHome=false){
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 const tree=()=> <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
   <DealerNotificationBell/>
   <Routes><Route element={<DealerSchedule/>}>
     <Route path="/dealer/messages" element={<WorkMessages portal="dealer"/>}/>
     <Route path="/dealer/day" element={<ChosenDay/>}/>
     <Route path="/dealer" element={realHome?<DealerHome/>:<div>Home</div>}/>
   </Route></Routes>
 </MemoryRouter></QueryClientProvider>;
 const view=render(tree());return ()=>view.rerender(tree());
}
vi.mock("@/components/groups/WorkChat",()=>({WorkChat:({section,beforeRooms}:{section:string;beforeRooms?:React.ReactNode})=><>{beforeRooms}<div>{section}</div></>}));
beforeEach(()=>{
 h.today="2026-12-30";h.pending=false;h.selected=1;h.active=true;h.enabled=true;h.seen=false;h.weekFailed=false;
 h.rpc.mockReset().mockImplementation((name:string)=>{
   if(name==="dealer_dispatch_notices_v1")return {abortSignal:async()=>({data:snapshot()})};
   throw Error("Unexpected write");
 });
});
afterEach(cleanup);

it("counts scoped published shifts separately from unseen dispatch reads and opens the matching day",async()=>{
 mount("/dealer/messages");
 const bell=await screen.findByRole("link",{name:"dispatch.alerts · dispatch.unreadTables 1 · dispatch.weekShifts 1"});
 expect(bell).toHaveTextContent(/^1$/);
 expect(screen.getByText("exchange")).toBeVisible();
 fireEvent.click(bell);
 expect(await screen.findByText("Table 1")).toBeVisible();
 expect(screen.getByRole("heading",{name:"dispatch.unreadTables 1"})).toBeVisible();
 expect(screen.getByRole("heading",{name:"dispatch.weekShifts 1"})).toBeVisible();
 expect(screen.getByText("Sunday Main")).toBeVisible();
 expect(screen.getByText("notice")).toBeVisible();
 expect(screen.getByRole("link",{name:"dispatch.open"})).toHaveAttribute("href","/dealer#table-arrivals");
 fireEvent.click(screen.getByText("dispatch.shift"));
 expect(await screen.findByText("Selected 2026-12-31")).toBeVisible();
 expect(h.rpc.mock.calls.every(([n])=>n==="dealer_dispatch_notices_v1")).toBe(true);
});

it("requires an explicit click, coalesces double taps and reads back the server receipt",async()=>{
 mount();
 const mark=await screen.findByText("dispatch.mark");
 await waitFor(()=>expect(mark).toBeEnabled());
 let finish!:(value:unknown)=>void;
 h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 fireEvent.click(mark);fireEvent.click(mark);
 await waitFor(()=>expect(typeof finish).toBe("function"));
 expect(screen.queryByText("dispatch.seen")).toBeNull();
 h.seen=true;
 await act(async()=>finish({data:dispatch().seen}));
 await screen.findByText("dispatch.seen");
 const bell=screen.getByRole("link",{name:"dispatch.alerts · dispatch.unreadTables 0 · dispatch.weekShifts 1"});
 expect(bell).toHaveTextContent(/^$/);
 expect(screen.getByRole("heading",{name:"dispatch.unreadTables 0"})).toBeVisible();
 expect(screen.getByRole("heading",{name:"dispatch.weekShifts 1"})).toBeVisible();
 expect(h.rpc.mock.calls.filter(([n])=>n!=="dealer_dispatch_notices_v1")).toEqual([
  ["dealer_dispatch_seen_v1",{p_club:uid(11),p_dealer:uid(1),p_assignment:uid(21),p_session:uid(22),
   p_attendance:uid(23),p_dispatched:dispatch().dispatched,p_incoming:true}]
 ]);
});

it("drops stale data when changing clubs and hides inactive membership",async()=>{
 const change=mount();await screen.findByText("Table 1");
 h.selected=2;change();expect(screen.queryByText("Table 1")).toBeNull();
 await screen.findByText("Table 2");expect(screen.queryByText("dispatch.shift")).toBeNull();
 fireEvent.click(screen.getByText("dispatch.tasks"));expect(screen.getByText(uid(12))).toBeVisible();
 h.active=false;change();expect(screen.queryByText(uid(12))).toBeNull();
 await screen.findByText("Home");
});

it.each(["actor","club","dealer"])("rejects an inconsistent %s instead of displaying the table",async(field)=>{
 h.rpc.mockImplementation(()=>({abortSignal:async()=>({data:{...snapshot(),[field]:uid(98)}})}));
 mount();await screen.findByText("dispatch.retry");
 expect(screen.queryByText("Sunday Main")).toBeNull();
 expect(screen.queryByText("dispatch.mark")).toBeNull();
 expect(screen.getByRole("link",{name:"dispatch.alerts · dispatch.weekShifts 1"})).toHaveTextContent(/^$/);
 expect(screen.queryByRole("heading",{name:/dispatch.unreadTables/})).toBeNull();
});
it("avoids dispatch reads and writes after rollback",()=>{
 h.enabled=false;mount();
 expect(screen.getByRole("link",{name:"dealer.nav.schedule (1)"})).toHaveAttribute("href","/dealer/week");
 expect(h.rpc).not.toHaveBeenCalled();
});

it("does not mark arrival or show a successful receipt when a read is rejected",async()=>{
 mount();
 const mark=await screen.findByText("dispatch.mark");
 await waitFor(()=>expect(mark).toBeEnabled());
 h.rpc.mockImplementationOnce(async()=>({error:{code:"42501"}}));
 fireEvent.click(mark);
 await screen.findByText("dispatch.failed");
 expect(screen.queryByText("dispatch.seen")).toBeNull();
 expect(h.rpc.mock.calls.filter(([n])=>n==="dealer_ack_table_arrival_v1")).toHaveLength(0);
});

it("never reuses a failed week's cached count as unseen dispatches",async()=>{
 h.weekFailed=true;
 mount();
 await screen.findByText("Table 1");
 const bell=screen.getByRole("link",{name:"dispatch.alerts · dispatch.unreadTables 1"});
 expect(bell).toHaveTextContent(/^1$/);
 expect(screen.getByText("dispatch.retryWeek")).toBeVisible();
 expect(screen.queryByRole("heading",{name:/dispatch.weekShifts/})).toBeNull();
 expect(screen.queryByText("dispatch.shift")).toBeNull();
});

it("keeps shifts out of the unread count while changing clubs",async()=>{
 const change=mount();
 await screen.findByText("Table 1");
 h.selected=2;
 change();
 expect(screen.queryByRole("heading",{name:"dispatch.weekShifts 1"})).toBeNull();
 await screen.findByText("Table 2");
 expect(screen.getByRole("link",{name:"dispatch.alerts · dispatch.unreadTables 1 · dispatch.weekShifts 0"})).toHaveTextContent(/^1$/);
 expect(h.rpc.mock.calls.every(([n])=>n==="dealer_dispatch_notices_v1")).toBe(true);
});

it("hides old notices and badge until a fresh online read, sharing it after switching tabs",async()=>{
 const network=vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
 try {
  mount();
  await screen.findByText("Table 1");
  network.mockReturnValue(false);fireEvent(window,new Event("offline"));
  expect(screen.queryByText("Table 1")).toBeNull();
  expect(screen.queryByText("dispatch.mark")).toBeNull();
  expect(screen.queryByText("dispatch.empty")).toBeNull();
  expect(screen.getByText("dealer.arrival.offline")).toBeVisible();
  expect(screen.queryByRole("link",{name:/dispatch.unreadTables/})).toBeNull();
  let resolve!:(v:unknown)=>void;
  h.rpc.mockImplementation(()=>({abortSignal:()=>new Promise(done=>{resolve=done})}));
  network.mockReturnValue(true);fireEvent(window,new Event("online"));
  expect(screen.queryByText("Table 1")).toBeNull();
  await waitFor(()=>expect(resolve).toBeTypeOf("function"));
  const fresh={...snapshot(),rows:[{...dispatch(),table:"Table 8"}]};
  await act(async()=>resolve({data:fresh}));
  await screen.findByText("Table 8");
  h.rpc.mockImplementation(()=>({abortSignal:async()=>({data:fresh})}));
  fireEvent.click(screen.getByText("dispatch.exchange"));
  fireEvent.click(screen.getByText("dispatch.alerts"));
  await screen.findByText("Table 8");
  expect(h.rpc.mock.calls.every(([name])=>name==="dealer_dispatch_notices_v1")).toBe(true);
 }finally{network.mockRestore();fireEvent(window,new Event("online"))}
});

it("clears a lost-reply warning when canonical readback confirms the same notice",async()=>{
 mount();
 const mark=await screen.findByText("dispatch.mark");
 await waitFor(()=>expect(mark).toBeEnabled());
 h.rpc.mockImplementationOnce(async()=>{h.seen=true;throw new TypeError("lost")});
 fireEvent.click(mark);
 await screen.findByText("dispatch.seen");
 expect(screen.queryByText("dispatch.failed")).toBeNull();
 expect(h.rpc.mock.calls.filter(([name])=>name!=="dealer_dispatch_notices_v1").map(([name])=>name)).toEqual(["dealer_dispatch_seen_v1"]);
});

it("flags a missing readback even after an RPC timestamp and never marks arrival",async()=>{
 mount();
 const mark=await screen.findByText("dispatch.mark");
 await waitFor(()=>expect(mark).toBeEnabled());
 h.rpc.mockImplementationOnce(async()=>({data:"2026-12-30T12:01:00Z"}));
 fireEvent.click(mark);
 await screen.findByText("dispatch.failed");
 expect(screen.getByText("dispatch.mark")).toBeEnabled();
 expect(h.rpc.mock.calls.filter(([name])=>name!=="dealer_dispatch_notices_v1").map(([name])=>name)).toEqual(["dealer_dispatch_seen_v1"]);
});

it("bounds a hanging notice read without reporting an empty inbox",async()=>{
 vi.useFakeTimers();
 try {
  h.rpc.mockImplementation(()=>({abortSignal:()=>new Promise(()=>{})}));
  mount();
  await act(()=>vi.advanceTimersByTimeAsync(10100));
  expect(screen.getByText("dispatch.retry")).toBeEnabled();
  expect(screen.queryByText("dispatch.empty")).toBeNull();
 }finally{cleanup();vi.useRealTimers()}
});

it("releases a stalled mark and refreshes without retrying the write",async()=>{
 mount();
 const mark=await screen.findByText("dispatch.mark");
 await waitFor(()=>expect(mark).toBeEnabled());
 vi.useFakeTimers();
 try {
  h.rpc.mockImplementationOnce(()=>new Promise(()=>{}));
  fireEvent.click(mark);
  await act(()=>vi.advanceTimersByTimeAsync(20200));
  expect(screen.getByText("dispatch.mark")).toBeEnabled();
  expect(screen.getByText("dispatch.failed")).toBeVisible();
  h.seen=true;
  await act(()=>vi.advanceTimersByTimeAsync(16000));
  expect(screen.getByText("dispatch.seen")).toBeVisible();
  expect(screen.queryByText("dispatch.failed")).toBeNull();
  expect(h.rpc.mock.calls.filter(([name])=>name!=="dealer_dispatch_notices_v1")).toHaveLength(1);
 }finally{cleanup();vi.useRealTimers()}
});

it("shares a fresh dispatch read between the bell and inbox after a frozen page returns",async()=>{
 mount();
 await screen.findByText("Table 1");
 const initial=h.rpc.mock.calls.length;
 fireEvent(window,new PageTransitionEvent("pagehide",{persisted:true}));
 try {
  expect(screen.queryByText("Table 1")).toBeNull();
  expect(screen.queryByRole("link",{name:/dispatch.unreadTables/})).toBeNull();
  fireEvent(window,new Event("online"));
  expect(h.rpc).toHaveBeenCalledTimes(initial);
 } finally {
  h.seen=true;
  fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));
 }
 await screen.findByText("Table 1");
 expect(screen.queryByText("dispatch.mark")).toBeNull();
 expect(h.rpc).toHaveBeenCalledTimes(initial+1);
 expect(h.rpc.mock.calls.every(([name])=>name==="dealer_dispatch_notices_v1")).toBe(true);
});

it.each(["match","session","assignment","attendance","dispatched","incoming","empty","club"])(
 "opens only the exact server dispatch, with no automatic acknowledgement (%s)",async change=>{
 const notice=dispatch();
 const arrival={assignment_id:notice.assignment,table_session_id:notice.session,attendance_id:notice.attendance,
  dispatch_at:notice.dispatched,incoming:true,table_name:"Live table",acknowledged_at:null};
 const other={...arrival,assignment_id:uid(42),incoming:false,table_name:"Other table"};
 const changed={...arrival,...({
   session:{table_session_id:uid(61)},assignment:{assignment_id:uid(62)},attendance:{attendance_id:uid(63)},
   dispatched:{dispatch_at:"2026-12-30T12:00:01Z"},incoming:{incoming:false},
 } as Record<string,Partial<typeof arrival>>)[change]};
 h.rpc.mockImplementation((name:string)=>{
   if(name==="dealer_dispatch_notices_v1")return {abortSignal:async()=>({data:snapshot()})};
   if(name==="dealer_get_table_arrivals_v1")return Promise.resolve({data:change==="empty"?[]:[other,changed]});
   throw Error("Unexpected write");
 });
 const refresh=mount(undefined,true);
 const open=await screen.findByRole("link",{name:"dispatch.open"});
 fireEvent.click(open);
 if(change==="club"){h.selected=2;refresh()}
 if(change==="match"){
   expect(await screen.findByText("dispatch.selected")).toBeVisible();
   expect(document.activeElement).toHaveTextContent("Live table");
   expect(document.activeElement).not.toHaveTextContent("Other table");
 }else{
   expect(await screen.findByText("dispatch.changed")).toBeVisible();
   expect(screen.queryByText("dispatch.selected")).toBeNull();
 }
 expect(h.rpc.mock.calls.every(([n])=>["dealer_dispatch_notices_v1","dealer_get_table_arrivals_v1"].includes(n))).toBe(true);
});

it("keeps the active exchange visit and leaves it only when switching sections",()=>{
 function Current(){const l=useLocation();return <output>{l.search+"|"+(l.state?.workVisit??"")}</output>}
 const cache=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[{
   pathname:"/dealer/messages",search:"?view=exchange",state:{workVisit:"current"},
 }]}>
   <WorkMessages portal="dealer"/><Current/>
 </MemoryRouter></QueryClientProvider>);
 fireEvent.click(screen.getByText("dispatch.exchange"));
 expect(screen.getByRole("status")).toHaveTextContent("?view=exchange|current");
 fireEvent.click(screen.getByText("dispatch.tasks"));
 expect(screen.getByRole("status")).toHaveTextContent("?view=tasks|");
 expect(screen.getByRole("status")).not.toHaveTextContent("current");
 expect(h.rpc).not.toHaveBeenCalled();
});

it("refreshes the bell and published shifts together on a Monday rollover",async()=>{
 mount();await screen.findByText("dispatch.shift");
 const bell=screen.getByRole("link",{name:/dispatch.alerts ·/});
 expect(bell).toHaveAccessibleName(/dispatch.weekShifts 1/);
 h.today="2027-01-04";
 fireEvent(window,new Event("pageshow"));
 expect(screen.queryByText("dispatch.shift")).toBeNull();
 expect(bell).toHaveAccessibleName(/dispatch.weekShifts 0/);
 expect(h.rpc.mock.calls.every(([name])=>name==="dealer_dispatch_notices_v1")).toBe(true);
});

it("opens pending dealer assignments directly without acknowledging a task or a table",async()=>{
 h.pending=true;
 const other=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation((name,...args)=>name==="dealer_get_table_arrivals_v1"?Promise.resolve({data:[]}):name==="dealer_task_pending_v1"
   ?{abortSignal:async()=>({data:{actor:uid(90),club:uid(11),dealer:uid(1),pending:3}})}:other(name,...args));
 mount("/dealer",true);
 const link=await screen.findByRole("link",{name:/clubTasks.pendingDealer/});
 expect(link).toHaveTextContent("3");
 expect(h.rpc).toHaveBeenCalledWith("dealer_task_pending_v1",{p_club:uid(11),p_dealer:uid(1)});
 fireEvent.click(link);
 expect(await screen.findByText(uid(11))).toHaveAttribute("data-pending",uid(1));
 expect(h.rpc.mock.calls.every(([name])=>["dealer_dispatch_notices_v1","dealer_get_table_arrivals_v1","dealer_task_pending_v1"].includes(name))).toBe(true);
});

it("hides pending dealer counts on disconnect, scope mismatch, denial or loss of membership",async()=>{
 h.pending=true;
 const other=h.rpc.getMockImplementation()!;
 let calls=0;
 h.rpc.mockImplementation((name,...args)=>name==="dealer_get_table_arrivals_v1"?Promise.resolve({data:[]}):name==="dealer_task_pending_v1"
  ?{abortSignal:async()=>++calls===3?{error:new Error("denied")}:{data:{actor:uid(90),club:uid(11),dealer:uid(1),pending:2}}}:other(name,...args));
 const refresh=mount("/dealer",true);
 const find=()=>screen.queryByRole("link",{name:/clubTasks.pendingDealer/});
 await waitFor(()=>expect(find()).toBeVisible());
 const online=vi.spyOn(navigator,"onLine","get");
 try{
  online.mockReturnValue(false);fireEvent(window,new Event("offline"));expect(find()).toBeNull();
  online.mockReturnValue(true);fireEvent(window,new Event("online"));await waitFor(()=>expect(find()).toBeVisible());
  h.selected=2;refresh();expect(find()).toBeNull();
  await waitFor(()=>expect(calls).toBe(3));expect(find()).toBeNull();
  h.selected=3;refresh();await waitFor(()=>expect(calls).toBe(4));expect(find()).toBeNull();
  h.active=false;refresh();expect(find()).toBeNull();expect(calls).toBe(4);
 }finally{online.mockRestore()}
});

it("does not request pending dealer data before rollout or render a stale zero badge",async()=>{
 const other=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation((name,...args)=>name==="dealer_get_table_arrivals_v1"?Promise.resolve({data:[]}):name==="dealer_task_pending_v1"
   ?{abortSignal:async()=>({data:{actor:uid(90),club:uid(11),dealer:uid(1),pending:0}})}:other(name,...args));
 const refresh=mount("/dealer",true);
 await waitFor(()=>expect(h.rpc.mock.calls.some(([n])=>n==="dealer_dispatch_notices_v1")).toBe(true));
 expect(h.rpc.mock.calls.some(([n])=>n==="dealer_task_pending_v1")).toBe(false);
 h.pending=true;refresh();
 await waitFor(()=>expect(h.rpc.mock.calls.some(([n])=>n==="dealer_task_pending_v1")).toBe(true));
 expect(screen.queryByRole("link",{name:/clubTasks.pendingDealer/})).toBeNull();
});
