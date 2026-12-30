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
  fireEvent.click(screen.getByText("Tổng hợp CSKH theo kỳ"));
  fireEvent.click(screen.getByText("Từ thứ Hai"));
}
const bot={sales:15000,reversals:30000,priorPeriodReversals:15000,afterCancellations:-15000};
const assisted={sales:30000,reversals:30000,priorPeriodReversals:0,afterCancellations:0};
it("shows signed revenue separately by attribution and links the exact revisions",async()=>{
  open({...report,foodRevenue:{bot,assisted}});
  const panel=await screen.findByRole("region",{name:"Doanh thu F&B theo kỳ"});
  expect(panel.textContent).toContain("Bot tạo");
  expect(panel.textContent).toContain("Sau giảm trừ · -15.000 ₫");
  expect(panel.textContent).toContain("Đã thu trước kỳ · 15.000 ₫");
  expect(panel.textContent).toContain("Nhân viên tạo có AI hỗ trợ");
  expect(panel.textContent).toContain("Sau giảm trừ · 0 ₫");
  expect(screen.getByText("01/12/2026 · Bản 2").getAttribute("href")).toContain("supportRevision=2");
});
it.each([undefined,{bot},{bot:{...bot,priorPeriodReversals:0},assisted},
  {bot,assisted:{...assisted,afterCancellations:1}},{bot:{...bot,sales:-1},assisted},
  {bot,assisted:{...assisted,priorPeriodReversals:30001}},
])("keeps service metrics when period F&B is incomplete %#",async foodRevenue=>{
  open({...report,foodRevenue});
  await screen.findByText("Chưa đủ chứng từ để đối soát F&B cho cả kỳ.");
  expect(screen.queryByText(/Sau giảm trừ/)).toBeNull();
  expect(screen.getByText("Đơn xe đã xác nhận")).toBeTruthy();
});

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

const intake = {total:156,verified:119,staff:29,open:8,unknown:0};
const complete = {...report,metrics:{...report.metrics,verified:120,opened:30},intake};
it("uses one period denominator and separates daily outcomes from closing backlog",async()=>{
  open(complete);
  await screen.findByText("156 yêu cầu độc lập qua Telegram");
  for (const text of ["119 (76,3%)","29 (18,6%)","8 (5,1%)","0 (0%)","Phiếu còn tồn cuối kỳ"]) {
    expect(screen.getByText(text)).toBeTruthy();
  }
});
it("shows a measured empty period without rates",async()=>{
  open({...complete,intake:{total:0,verified:0,staff:0,open:0,unknown:0}});
  await screen.findByText("0 yêu cầu độc lập qua Telegram");
  expect(screen.queryByText(/%/)).toBeNull();
});
it("keeps legacy metrics when request evidence is unavailable",async()=>{
  open(report);
  await screen.findByText("Chưa đủ dữ liệu để tính yêu cầu độc lập qua Telegram cho cả kỳ.");
  expect(screen.getByText("Tin trả lời từ kho tri thức")).toBeTruthy();
});
it.each([{intake:{...intake,total:155}},{metrics:null},
  {metrics:{...complete.metrics,verified:118}},{metrics:{...complete.metrics,opened:28}},
  {intake:{...intake,unknown:-1,open:9}}])("rejects inconsistent intake %#",async change=>{
    open({...complete,...change});
    await screen.findByRole("alert");
    expect(screen.queryByText(/76,3%/)).toBeNull();
  });

it("weights reopened staff cases by measured roots, independent of this week's closures",async()=>{
  open({...report,staffReopen7:{eligible:14,reopened:3,unobserved:2}});
  await screen.findByText("Mở lại trong 7 ngày · 3/14 (21,4%)");
  expect(screen.getByText(/2 phiếu không đủ dữ liệu/)).toBeTruthy();
});
it("distinguishes an empty measured cohort from missing data",async()=>{
  open({...report,staffReopen7:{eligible:0,reopened:0,unobserved:4}});
  await screen.findByText("Không có phiếu đủ điều kiện tính tỷ lệ mở lại.");
  expect(screen.queryByText(/%/)).toBeNull();
});
it.each([undefined,{eligible:1,reopened:2,unobserved:0},{eligible:2,reopened:1,unobserved:-1}])(
  "keeps valid metrics without an evidenced reopening rate %#",async staffReopen7=>{
    open({...report,staffReopen7});
    await screen.findByText("Chưa đủ dữ liệu mở lại phiếu cho cả kỳ.");
    expect(screen.getByText("Phiếu đóng trong kỳ")).toBeTruthy();
  },
);

function chooseRange(from: string, until: string) {
  fireEvent.change(screen.getByLabelText("Từ ngày"),{target:{value:from}});
  fireEvent.change(screen.getByLabelText("Đến ngày"),{target:{value:until}});
}

it("requests the selected cross-month interval and clears stale totals on edit",async()=>{
  rpc.mockResolvedValueOnce({data:{...complete,period:"range"}});
  render(<Period club="a" day="2026-12-15"/>);
  chooseRange("2026-11-30",day);
  fireEvent.click(screen.getByText("Xem kỳ đã chọn"));
  await screen.findByText("156 yêu cầu độc lập qua Telegram");
  expect(rpc).toHaveBeenLastCalledWith("assistant_owner_period",{
    p_day:day,p_club:"a",p_period:"from:2026-11-30",
  });
  expect(screen.getByText("30/11/2026 · Bản 1").getAttribute("href")).toBe(
    "/club/admin/daily-digest?club=a&date=2026-11-30&supportRevision=1#support-day",
  );
  chooseRange(day,day);
  expect(screen.queryByText("156 yêu cầu độc lập qua Telegram")).toBeNull();
});

it.each([["2026-12-02",day],["2025-11-30",day],["",day]])("rejects a bad custom interval %#", (from,until)=>{
  const before=rpc.mock.calls.length;
  render(<Period club="a" day={day}/>);
  chooseRange(from,until);
  const submit=screen.getByText("Xem kỳ đã chọn") as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(rpc.mock.calls.length).toBe(before);
});

it("rejects a server response that changes the requested range",async()=>{
  rpc.mockResolvedValueOnce({data:{...report,period:"range"}});
  render(<Period club="a" day={day}/>);
  chooseRange("2026-11-29",day);
  fireEvent.click(screen.getByText("Xem kỳ đã chọn"));
  await screen.findByRole("alert");
  expect(screen.queryByText("Tài khoản có tin CSKH xếp hàng")).toBeNull();
});

const served = {total:3,supportOnly:1,lookupOnly:1,both:1,ticket:2,food:1,journey:0,days:1};
it("separates accepted accounts from queued contacts and shows lookup coverage",async()=>{
  open({...report,served});
  await screen.findByText("3 tài khoản Telegram đã có phản hồi");
  expect(screen.getByText("Chỉ CSKH 1 · Chỉ tra cứu 1 · Cả hai 1")).toBeTruthy();
  expect(screen.getByText("Tra cứu riêng · Vé 2 · Món 1 · Hành trình 0")).toBeTruthy();
  expect(screen.getByText(/Có biên nhận tra cứu trong 1\/2 ngày/)).toBeTruthy();
  expect(screen.getByText("Tài khoản có tin CSKH xếp hàng")).toBeTruthy();
});
it.each([undefined,{...served,total:4},{...served,days:3},{...served,days:0},
  {...served,ticket:0},{...served,food:-1},{...served,both:2,total:4}])("withholds missing or contradictory delivery evidence %#",async served=>{
  open({...report,served});
  await screen.findByText("Chưa đủ dữ liệu để đối chiếu tài khoản đã có phản hồi.");
  expect(screen.queryByText(/tài khoản Telegram đã có phản hồi/)).toBeNull();
  expect(screen.getByText("Tin trả lời từ kho tri thức")).toBeTruthy();
});
