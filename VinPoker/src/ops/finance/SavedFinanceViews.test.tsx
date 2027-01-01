import {afterEach,it,vi,expect} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {SavedFinanceViews} from "./SavedFinanceViews";
afterEach(()=>{cleanup();localStorage.removeItem("vbacker:finance-views:v1:actor")});
it("stores filter parameters only, rechecks membership and switches users without reusing views",()=>{
  const apply=vi.fn();
  const current={club:"club",range:7 as const,from:"2026-12-01",to:"2026-12-07"};
  const view=(actor:string,allowed=true)=><SavedFinanceViews actor={actor} clubs={allowed?[{id:"club",name:"Private Club"}]:[]} current={current} apply={apply}/>;
  const page=render(view("actor"));
  fireEvent.click(screen.getByText("Lưu bộ lọc"));
  expect(JSON.parse(localStorage.getItem("vbacker:finance-views:v1:actor")!)).toEqual([current]);
  page.rerender(view("another"));
  expect(screen.queryByText(/Private Club/)).toBeNull();
  page.rerender(view("actor",false));
  expect(screen.queryByText(/Private Club/)).toBeNull();
  page.rerender(view("actor"));
  fireEvent.click(screen.getByText(/Private Club/));
  expect(apply).toHaveBeenCalledWith(current);
  fireEvent.click(screen.getByLabelText(/Xóa bộ lọc/));
  expect(screen.queryByText(/Private Club/)).toBeNull();
});
it("does not apply corrupted local calendar dates",()=>{
  localStorage.setItem("vbacker:finance-views:v1:actor",JSON.stringify([{club:"all",range:null,from:"2026-02-30",to:"2026-03-03"}]));
  render(<SavedFinanceViews actor="actor" clubs={[]} current={{club:"all",range:null,from:"2026-03-01",to:"2026-03-03"}} apply={vi.fn()}/>);
  expect(screen.getByRole("status")).toBeVisible();
});
