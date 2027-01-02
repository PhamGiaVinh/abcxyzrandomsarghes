import {render, screen, fireEvent} from "@testing-library/react";
import {DealerSchedule,useScheduleDate} from "./DealerSchedule";
import {MemoryRouter, Route, Routes} from "react-router-dom";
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
