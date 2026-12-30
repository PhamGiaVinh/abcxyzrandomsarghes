import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DealerAppShell from "./dealer-app/DealerAppShell";
import StaffAppShell from "./staff-app/StaffAppShell";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import { useStaffLink } from "@/hooks/staff/useStaffLink";
import { setSelectedDealerId } from "@/lib/dealerApp/selectedClub";
import { setSelectedStaffId } from "@/lib/staffApp/selectedClub";

const h = vi.hoisted(() => ({
  session: {}, user: {id: "actor"}, ids: ["A","B"], reads: vi.fn(), mounted: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({useAuth: () => ({user:h.user,session:h.session,loading:false})}));
vi.mock("@/lib/featureFlags", () => ({FEATURES:{dealerMobileApp:true,dealerShiftPlanner:true,staffApp:true}}));
vi.mock("@/components/LanguageSwitcher", () => ({LanguageSwitcher:()=>null}));
vi.mock("./dealer-app/DealerNotificationBell", () => ({DealerNotificationBell:()=>null}));
vi.mock("./dealer-app/DealerLogin", () => ({DealerLogin:()=>null}));
vi.mock("react-i18next", () => ({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{from:(table:string)=>{
  const read=()=>{
    h.reads(table);
    return {data:table==="profiles"?null:h.ids.map(id=>({
      id, club_id:"club-"+id, user_id:"actor", status:"active", department:"service",
      full_name:"Test", clubs:{name:"Club "+id},
    }))};
  };
  const q={select:()=>q,eq:()=>q,is:()=>q,order:()=>q,abortSignal:()=>q,maybeSingle:read,
    then:(resolve:(v:unknown)=>void)=>resolve(read())};
  return q;
}}}));

function Content({club}:{club?:string}) {
  h.mounted(club);
  return <div>Private {club}</div>;
}
function StaffPage(){return <Content club={useStaffLink().staff?.clubId}/>;}
function DealerPage(){return <Content club={useDealerLink().dealer?.clubId}/>;}

beforeEach(()=>{h.ids=["A","B"];h.reads.mockClear();h.mounted.mockClear();});
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});

describe.each(["dealer","staff"])("%s active club",portal=>{
  function mount(selected:string|null) {
    if(portal==="dealer")setSelectedDealerId(selected);
    else setSelectedStaffId(selected);
    const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/"+portal+"/messages"]}>
      <Routes><Route element={portal==="dealer"?<DealerAppShell/>:<StaffAppShell/>}>
        <Route path="/:portal/messages" element={portal==="dealer"?<DealerPage/>:<StaffPage/>}/>
      </Route></Routes>
    </MemoryRouter></QueryClientProvider>);
    return client;
  }

  it("requires an explicit selection before entering a multi-club workspace",async()=>{
    mount(null);
    const link=await screen.findByRole("button",{name:/Club B/});
    expect(h.mounted).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(await screen.findByText("Private club-B")).toBeVisible();
    expect(h.mounted.mock.calls.every(([id])=>id==="club-B")).toBe(true);
  });

  it("does not redirect a revoked membership into the remaining club",async()=>{
    const client=mount("B");
    await screen.findByText("Private club-B");
    h.mounted.mockClear();
    h.ids=["A"];
    await act(async()=>{await client.invalidateQueries();});
    expect(await screen.findByText("membershipPicker.changed")).toBeVisible();
    expect(screen.queryByText("Private club-B")).toBeNull();
    expect(h.mounted).not.toHaveBeenCalledWith("club-A");
    fireEvent.click(screen.getByRole("button",{name:/Club A/}));
    expect(await screen.findByText("Private club-A")).toBeVisible();
  });

  it("keeps the initial one-club entry and asks if its only membership changes",async()=>{
    h.ids=["A"];
    const client=mount(null);
    await screen.findByText("Private club-A");
    h.ids=["B"];
    await act(async()=>{await client.invalidateQueries();});
    expect(await screen.findByText("membershipPicker.changed")).toBeVisible();
    expect(screen.queryByText("Private club-B")).toBeNull();
  });

  it("revalidates a visible workspace when a removal event never arrives",async()=>{
    vi.useFakeTimers();
    mount("B");
    await act(async()=>vi.advanceTimersByTimeAsync(50));
    expect(screen.getByText("Private club-B")).toBeVisible();
    h.ids=["A"];
    await act(async()=>vi.advanceTimersByTimeAsync(30100));
    expect(screen.getByText("membershipPicker.changed")).toBeVisible();
    expect(h.reads.mock.calls.filter(([table])=>table!=="profiles")).toHaveLength(2);
  });

  it("keeps another tab's club selection out of an open work session",async()=>{
    mount("B");
    await screen.findByText("Private club-B");
    const key=portal==="dealer"?"vinpoker.dealer.selectedDealerId":"vinpoker.staff.selectedStaffId";
    localStorage.setItem(key,"A");
    fireEvent(window,new StorageEvent("storage",{key,newValue:"A"}));
    expect(screen.getByText("Private club-B")).toBeVisible();
  });
});
