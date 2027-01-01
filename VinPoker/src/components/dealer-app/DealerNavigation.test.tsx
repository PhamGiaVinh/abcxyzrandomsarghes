import {act, render, screen, fireEvent} from "@testing-library/react";
import {DealerSchedule,useScheduleDate} from "./DealerSchedule";
import {MemoryRouter, Route, Routes, useLocation} from "react-router-dom";
import {expect,it,vi} from "vitest";
import {DealerBottomNav} from "./DealerBottomNav";
import {StaffBottomNav} from "../staff-app/StaffBottomNav";
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock("@/lib/featureFlags",()=>({FEATURES:{workChat:true,dealerSelfSalary:true,staffSelfSalary:true}}));
it("keeps the week deep link under a single work schedule tab",()=>{
  render(<MemoryRouter initialEntries={["/dealer/week"]}><DealerBottomNav/></MemoryRouter>);
  expect(screen.getByText("dealer.nav.schedule").closest("a")).toHaveAttribute("aria-current","page");
  expect(screen.queryByText("dealer.nav.careers")).toBeNull();
  expect(screen.getByText("dealer.nav.salary")).toBeVisible();
});
it("uses translated staff actions",()=>{
  render(<MemoryRouter><StaffBottomNav/></MemoryRouter>);
  expect(screen.getByText("staffNav.attendance")).toBeVisible();
  expect(screen.getByText("staffNav.salary")).toBeVisible();
});

function SelectedDay() {
  const [date,setDate]=useScheduleDate();
  return <button onClick={()=>setDate("2026-12-30")}>{date}</button>;
}
it("remembers the selected date across day and week without changing the paths",()=>{
  render(<MemoryRouter initialEntries={["/dealer/day"]}>
    <Routes><Route element={<DealerSchedule/>}>
      <Route path="/dealer/day" element={<SelectedDay/>}/>
      <Route path="/dealer/week" element={<SelectedDay/>}/>
    </Route></Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("button"));
  fireEvent.click(screen.getByText("dealer.nav.week"));
  expect(screen.getByText("dealer.nav.week")).toHaveAttribute("aria-current","page");
  expect(screen.getByText("2026-12-30")).toBeVisible();
  fireEvent.click(screen.getByText("dealer.nav.day"));
  expect(screen.getByText("2026-12-30")).toBeVisible();
});

it.each(['dealer','staff'])('places work messages third for %s with salary enabled',portal=>{
  render(<MemoryRouter initialEntries={['/'+portal+'/messages']}>{portal==='dealer'?<DealerBottomNav/>:<StaffBottomNav/>}</MemoryRouter>);
  const tabs=screen.getAllByRole('link');
  expect(tabs).toHaveLength(5);
  expect(tabs[2]).toHaveAttribute('href','/'+portal+'/messages');
  expect(tabs[2]).toHaveAttribute('aria-current','page');
  expect(tabs[3]).toHaveAttribute('href','/'+portal+'/salary');
});

function CurrentRoute(){
  const location=useLocation();
  return <output>{location.pathname+location.search+location.hash+"|"+(location.state?.workVisit??"")}</output>;
}

it.each(["dealer","staff"])("keeps the current work conversation on repeated %s tab taps",portal=>{
  const path="/"+portal+"/messages";
  render(<MemoryRouter initialEntries={[{pathname:path,search:"?view=exchange",hash:"#work",state:{workVisit:"visit"}}]}>
    {portal==="dealer"?<DealerBottomNav/>:<StaffBottomNav/>}
    <CurrentRoute/>
  </MemoryRouter>);
  fireEvent.click(screen.getByText("workChat.title"));
  expect(screen.getByRole("status").textContent).toBe(path+"?view=exchange#work|visit");
  fireEvent.click(screen.getAllByRole("link")[0]);
  expect(screen.getByRole("status").textContent).toBe("/"+portal+"|");
});

it.each(["week","day"])("recognizes a trailing slash on a %s link",period=>{
  render(<MemoryRouter initialEntries={["/dealer/"+period+"/"]}>
    <DealerSchedule/><DealerBottomNav/>
  </MemoryRouter>);
  expect(screen.getByText("dealer.nav."+period)).toHaveAttribute("aria-current","page");
  expect(screen.getByText("dealer.nav.schedule").closest("a")).toHaveAttribute("aria-current","page");
});

it("follows the club day at midnight and keeps a manually chosen date after resume",()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2027-01-03T16:59:59.800Z"));
    const view=render(<MemoryRouter initialEntries={["/dealer/day"]}>
      <Routes><Route element={<DealerSchedule/>}>
        <Route path="/dealer/day" element={<SelectedDay/>}/>
      </Route></Routes>
    </MemoryRouter>);
    expect(screen.getByRole("button")).toHaveTextContent("2027-01-03");
    act(()=>vi.advanceTimersByTime(250));
    expect(screen.getByRole("button")).toHaveTextContent("2027-01-04");
    fireEvent.click(screen.getByRole("button"));
    vi.setSystemTime(new Date("2027-01-06T10:00:00Z"));
    fireEvent(window,new Event("pageshow"));
    expect(screen.getByRole("button")).toHaveTextContent("2026-12-30");
    view.unmount();
  } finally { vi.useRealTimers(); }
});
