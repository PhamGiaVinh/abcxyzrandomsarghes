import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DealerNotificationBell } from "./DealerNotificationBell";
import { DealerSchedule, useScheduleDate } from "./DealerSchedule";
import WorkMessages from "@/pages/WorkMessages";

const h=vi.hoisted(()=>({rpc:vi.fn(),selected:1,active:true,seen:false,enabled:true,weekFailed:false}));
const uid=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const scope=()=>({dealerId:uid(h.selected),clubId:uid(h.selected+10),clubName:"Club "+h.selected,
  userId:uid(90),status:h.active?"active":"inactive"});
const shift={dealerId:uid(1),clubId:uid(11),id:uid(60),workDate:"2026-12-31",status:"published",
  scheduledStartAt:"2026-12-31T10:00:00Z",scheduledEndAt:"2026-12-31T16:00:00Z"};
const dispatch=()=>({assignment:uid(21),session:uid(22),attendance:uid(23),dispatched:"2026-12-30T12:00:00Z",
 incoming:true,table:"Table "+h.selected,tournament:"Sunday Main",seen:h.seen?"2026-12-30T12:01:00Z":null});
const snapshot=()=>({actor:uid(90),club:scope().clubId,dealer:scope().dealerId,rows:[dispatch()]});
vi.mock("@/lib/featureFlags",()=>({FEATURES:{get dealerDispatchNotices(){return h.enabled},workChat:true,clubTasks:true}}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:uid(90)},loading:false,session:null})}));
vi.mock("@/hooks/dealer/useDealerLink",()=>({useDealerLink:()=>({dealer:scope(),source:"live",loading:false})}));
vi.mock("@/hooks/staff/useStaffLink",()=>({useStaffLink:()=>({staff:null})}));
vi.mock("@/lib/dealerApp/clock",()=>({localTodayDate:()=>"2026-12-30"}));
vi.mock("@/hooks/dealer/useWeeklySchedule",()=>({useWeeklySchedule:()=>({isSuccess:!h.weekFailed,isError:h.weekFailed,data:[
 shift,{...shift,clubId:uid(99)},{...shift,dealerId:uid(99)},{...shift,status:"draft"},{...shift,workDate:"2026-12-27"},
]})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("@/components/groups/ClubTasks",()=>({TaskWorkspace:({club}:{club:string})=><div>{club}</div>}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));
function ChosenDay(){const [date]=useScheduleDate();return <div>Selected {date}</div>}
function mount(path="/dealer/messages?view=alerts"){
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 const tree=()=> <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
   <DealerNotificationBell/>
   <Routes><Route element={<DealerSchedule/>}>
     <Route path="/dealer/messages" element={<WorkMessages portal="dealer"/>}/>
     <Route path="/dealer/day" element={<ChosenDay/>}/>
     <Route path="/dealer" element={<div>Home</div>}/>
   </Route></Routes>
 </MemoryRouter></QueryClientProvider>;
 const view=render(tree());return ()=>view.rerender(tree());
}
vi.mock("@/components/groups/WorkChat",()=>({WorkChat:({section,beforeRooms}:{section:string;beforeRooms?:React.ReactNode})=><>{beforeRooms}<div>{section}</div></>}));
beforeEach(()=>{
 h.selected=1;h.active=true;h.enabled=true;h.seen=false;h.weekFailed=false;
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
