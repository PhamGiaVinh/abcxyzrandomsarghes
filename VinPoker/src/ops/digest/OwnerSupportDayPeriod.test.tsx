import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Period from "./OwnerSupportDayPeriod";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({supabase:{rpc}}));
const day="2026-12-01";
const report = {club:"a",period:"week",from:"2026-11-30",until:day,
  sources:[{day:"2026-11-30",revision:1},{day,revision:2}],
  metrics:{contacts:2,answers:3,verified:null,opened:4,closed:1,backlog:5,registrations:6,rooms:0,rides:7,meals:8}};
function open(data:unknown) {
  rpc.mockResolvedValueOnce({data});
  render(<Period club="a" day={day}/>);
  fireEvent.click(screen.getByText("Tổng hợp CSKH theo tuần và tháng"));
  fireEvent.click(screen.getByText("Từ thứ Hai"));
}
it("distinguishes absent metrics and a measured zero",async()=>{
  open(report);
  await screen.findByText("Chưa có dữ liệu");
  expect(screen.getByText("0")).toBeTruthy();
  expect(screen.getByText("01/12/2026 · Bản 2")).toBeTruthy();
});
it.each([{club:"b"},{period:"month"},{until:"2026-12-02"},{sources:report.sources.slice(1)},
  {sources:[report.sources[0],{day,revision:null}]}])("rejects inconsistent scope or missing evidence %#",async change=>{
  open({...report,...change});
  await screen.findByRole("alert");
  expect(screen.queryByText("Đơn phòng đã xác nhận")).toBeNull();
});
