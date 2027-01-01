import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Queue from "./OwnerSupportDayQueue";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
beforeEach(() => {
  rpc.mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});
it("reads version before saving a weekly overnight schedule, requires reload on conflict", async () => {
  const rule = {
    club_id: "a",
    dept: "support",
    revision: 3,
    zone: "Asia/Ho_Chi_Minh",
    weekdays: [5],
    opens: "22:00:00",
    closes: "02:00:00",
    enabled: true,
    minutes: 90,
  };
  rpc.mockResolvedValueOnce({ data: rule }).mockResolvedValueOnce({
    error: true,
  });
  render(<Queue club="a" />);
  fireEvent.click(screen.getByText(/Cấu hình hạn/));
  fireEvent.click(screen.getByText("Đọc chính sách"));
  fireEvent.click(await screen.findByText("Lưu chính sách SLA"));
  await screen.findByText(/Chưa xác minh được chính sách/);
  expect(rpc).toHaveBeenLastCalledWith("assistant_sla_rule", {
    p_club: "a",
    p_dept: "support",
    p_expected: 3,
    p_days: [5],
    p_open: "22:00",
    p_close: "02:00",
    p_minutes: 90,
    p_enabled: true,
  });
  expect(screen.queryByText("Lưu chính sách SLA")).toBeNull();
});
it("reloads the queue after a route race and removes answered cases", async () => {
  const id = crypto.randomUUID(), asOf = "2026-12-01T10:00:00Z";
  const pending = [{
    id,
    opened_at: asOf,
    dept: "support",
    due: null,
    overdue: null,
    revision: null,
    zone: null,
    destinations: ["cashier"],
  }];
  rpc.mockResolvedValueOnce({ data: { club: "a", asOf, pending } })
    .mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ data: { club: "a", asOf, pending: [] } });
  render(<Queue club="a" />);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  fireEvent.click(await screen.findByText(/CSKH · 0 quá hạn/));
  fireEvent.click(screen.getByText("Phân SLA · Thu ngân"));
  await screen.findByText(/Chưa xác minh được phân tuyến/);
  expect(rpc.mock.calls[1]).toEqual(["assistant_sla_route", {
    p_club: "a",
    p_case: id,
    p_dept: "cashier",
  }]);
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(screen.queryByText("Phân SLA · Thu ngân")).toBeNull();
});

it.each(["confirmed","cancelled","denied"])("restricts routing to a current matching ticket · %s",async variant=>{
  const id = crypto.randomUUID(), later=crypto.randomUUID();
  const opened_at="2026-12-01T08:00:00Z", end="2026-12-02T06:00:00Z", asOf="2026-12-02T08:00:00Z";
  const row={id,dept:"support",opened_at,due:null,overdue:null,revision:null,zone:null,destinations:["cashier"]};
  const extra={...row,id:later,opened_at:end,destinations:["floor"]};
  const denied=vi.fn();
  vi.mocked(window.confirm).mockReturnValue(variant!=="cancelled");
  rpc.mockResolvedValueOnce({data:{club:"a",asOf,pending:[row,extra]}})
    .mockResolvedValueOnce(variant==="denied"?{status:403,error:{}}:{data:true})
    .mockResolvedValueOnce({data:{club:"a",asOf,pending:[extra]}});
  render(<Queue club="a" onDenied={denied} cutoff={{revision:3,end,waiting:[],assigned:[id]}}/>);
  fireEvent.click(screen.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00"));
  fireEvent.click(await screen.findByText(/CSKH · 0 quá hạn/));
  expect(screen.queryByText("Phân SLA · Điều hành sảnh")).toBeNull();
  fireEvent.click(screen.getByText("Phân SLA · Thu ngân"));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining(id));
  if(variant==="cancelled"){
    expect(rpc).toHaveBeenCalledTimes(1);
    return;
  }
  if(variant==="denied"){
    await waitFor(()=>expect(denied).toHaveBeenCalledOnce());
    expect(rpc).toHaveBeenCalledTimes(2);
    return;
  }
  await screen.findByText("Còn chờ phản hồi đầu tiên · 0/1 phiếu tồn lúc 06:00 · Bản 3");
  expect(rpc.mock.calls[1]).toEqual(["assistant_sla_route",{p_club:"a",p_case:id,p_dept:"cashier"}]);
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(screen.queryByText("Phân SLA · Điều hành sảnh")).toBeNull();
});

const asOf = "2026-12-02T08:00:00+07:00";
const oldest = { id: crypto.randomUUID(), dept: "support", opened_at: "2026-12-01T00:00:00Z",
  zone: null, revision: null, due: null, overdue: null };
const late = { id: crypto.randomUUID(), dept: "cashier", opened_at: "2026-12-02T05:00:00+07:00",
  zone: "Asia/Ho_Chi_Minh", revision: 1, due: "2026-12-02T06:30:00+07:00", overdue: true };
it("jumps to the earliest missed deadline and the longest unanswered case across departments", async () => {
  rpc.mockResolvedValueOnce({ data: { club:"a", asOf, pending:[
    { ...late, id:crypto.randomUUID(), due:"2026-12-02T00:30:00Z" }, oldest, late,
  ] } });
  render(<Queue club="a" />);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  fireEvent.click(await screen.findByRole("button", {name:/Quá hạn lâu nhất · Thu ngân · 1 giờ 30 phút/}));
  expect(document.activeElement?.textContent).toContain(late.id);
  fireEvent.click(screen.getByRole("button", {name:/Chờ phản hồi lâu nhất · CSKH · 25 giờ/}));
  expect(document.activeElement?.textContent).toContain(oldest.id);
  expect(document.activeElement?.closest("details")?.open).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("restricts priority to cutoff matches, merges duplicate targets and clears them on refresh", async () => {
  rpc.mockResolvedValueOnce({ data:{club:"a",asOf,pending:[oldest,late]} })
    .mockResolvedValueOnce({data:{club:"a",asOf,pending:[]}});
  render(<Queue club="a" cutoff={{revision:1,end:"2026-12-02T06:00:00+07:00",waiting:[late.id],assigned:[]}} />);
  fireEvent.click(screen.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00"));
  const jump = await screen.findByRole("button",{name:/Quá hạn lâu nhất · Thu ngân/});
  expect(jump.textContent).toContain("Chờ phản hồi lâu nhất · 3 giờ");
  expect(screen.queryByText(/25 giờ/)).toBeNull();
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText("Không còn phiếu chờ phản hồi đầu tiên.");
  expect(jump.isConnected).toBe(false);
});
it.each([{ ...oldest, opened_at:"2026-12-02T01:00:01Z" },{ ...late, overdue:false }])(
  "hides contradictory live timing %#", async row => {
    rpc.mockResolvedValueOnce({data:{club:"a",asOf,pending:[row]}});
    render(<Queue club="a" />);
    fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
    await screen.findByRole("alert");
    expect(screen.queryByText(row.id)).toBeNull();
  },
);

it("preserves the server's strict deadline boundary within one millisecond", async () => {
  const now = "2026-12-02T01:00:00.000002Z";
  rpc.mockResolvedValueOnce({data:{club:"a",asOf:now,pending:[
    {...late,due:now,overdue:false},
    {...late,id:crypto.randomUUID(),due:"2026-12-02T01:00:00.000001Z",dept:"floor"},
  ]}});
  render(<Queue club="a" />);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByRole("button",{name:/Quá hạn lâu nhất · Điều hành sảnh · dưới 1 phút/});
  expect(screen.getByText("Thu ngân · 0 quá hạn · 1 đang chờ")).toBeTruthy();
});

const unanswered = {id:late.id,dept:late.dept,state:"assigned",opened_at:late.opened_at,first_at:null};
const replied = {id:oldest.id,dept:"service",state:"waiting",opened_at:oldest.opened_at,first_at:late.opened_at};
const cutoff = {revision:2,end:"2026-12-02T06:00:00+07:00",waiting:[oldest.id],assigned:[late.id]};
it("keeps answered cases in the open department list and filters both sections to the snapshot",async()=>{
  const extra = {...replied,id:crypto.randomUUID(),dept:"cashier",state:"assigned"};
  const data={club:"a",asOf,pending:[late],openCases:[unanswered,replied,extra]};
  rpc.mockResolvedValue({data});
  render(<Queue club="a" cutoff={cutoff}/>);
  fireEvent.click(screen.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00"));
  const group=await screen.findByRole("region",{name:"Phiếu còn mở theo bộ phận"});
  expect(group.textContent).toContain("Còn mở 2/2 phiếu tồn lúc 06:00 · Bản 2");
  expect(group.textContent).toContain("Dịch vụ · 1 phiếu · 1 chờ nhận");
  expect(group.textContent).toContain("Thu ngân · 1 phiếu · 0 chờ nhận");
  expect(group.textContent).toContain("Đã phản hồi · Chờ nhận");
  expect(group.textContent).toContain("Chưa có biên nhận · Đang xử lý");
  expect(group.textContent).toContain(replied.id);
  expect(group.textContent).not.toContain(extra.id);
  expect(screen.getByText(/Còn chờ phản hồi đầu tiên · 1\/2/)).toBeTruthy();
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  const all=await screen.findByRole("region",{name:"Phiếu còn mở theo bộ phận"});
  expect(all.textContent).toContain("Toàn CLB · 3 phiếu còn mở");
  expect(all.textContent).toContain(extra.id);
});
it.each([
  [replied],[unanswered,unanswered],[{...unanswered,dept:"service"}],
  [unanswered,{...replied,first_at:null}],[unanswered,{...replied,first_at:"2027-01-01T00:00:00Z"}],
  [unanswered,{...replied,first_at:"2020-01-01T00:00:00Z"}],[unanswered,{...replied,state:"closed"}],
].map(openCases=>({openCases})))("rejects contradictory open and first-reply sets %#",async({openCases})=>{
  rpc.mockResolvedValueOnce({data:{club:"a",asOf,pending:[late],openCases}});
  render(<Queue club="a"/>);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByRole("alert");
  expect(screen.queryByText(/Còn mở/)).toBeNull();
});
it("shows a measured empty open queue only when supplied",async()=>{
  rpc.mockResolvedValueOnce({data:{club:"a",asOf,pending:[],openCases:[]}})
    .mockResolvedValueOnce({data:{club:"a",asOf,pending:[]}});
  render(<Queue club="a"/>);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText("Toàn CLB · 0 phiếu còn mở");
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText("Không còn phiếu chờ phản hồi đầu tiên.");
  expect(screen.queryByText(/Toàn CLB · 0/)).toBeNull();
});

const lost={ticket:replied.id,request:crypto.randomUUID(),at:asOf};
it("distinguishes missing staff receipts from first replies and scopes live issues to cutoff cases",async()=>{
  const extra={...replied,id:crypto.randomUUID()};
  const unknownStaff=[lost,{...lost,request:crypto.randomUUID()},{...lost,ticket:extra.id,request:crypto.randomUUID()}];
  rpc.mockResolvedValue({data:{club:"a",asOf,pending:[late],openCases:[unanswered,replied,extra],unknownStaff}});
  render(<Queue club="a" cutoff={cutoff}/>);
  fireEvent.click(screen.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00"));
  const list=await screen.findByRole("region",{name:"Tin nhân viên chưa rõ kết quả"});
  expect(list.textContent).toContain("2 tin trên 1 phiếu");
  expect(list.textContent).toContain(lost.request);
  expect(list.textContent).not.toContain(extra.id);
  expect(screen.getByText(/Còn chờ phản hồi đầu tiên · 1\/2/)).toBeTruthy();
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText(/3 tin trên 2 phiếu/);
});
it.each([[lost,lost],[{...lost,ticket:crypto.randomUUID()}],[{...lost,at:"2024-01-01T00:00:00Z"}],
  [{...lost,at:"2030-01-01T00:00:00Z"}]].map(unknownStaff=>({unknownStaff})))("rejects invalid unknown receipts %#",async({unknownStaff})=>{
  rpc.mockResolvedValue({data:{club:"a",asOf,pending:[],openCases:[replied],unknownStaff}});
  render(<Queue club="a"/>);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByRole("alert");
  expect(screen.queryByText(lost.request)).toBeNull();
});
it("does not turn an older server response into zero unknown messages",async()=>{
  const data={club:"a",asOf,pending:[],openCases:[replied]};
  rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:{...data,unknownStaff:[]}});
  render(<Queue club="a"/>);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText(/Chưa có dữ liệu về tin nhân viên chưa rõ kết quả/);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText(/0 tin trên 0 phiếu/);
});

const aiRequest={id:crypto.randomUUID(),source:"731:1",opened_at:oldest.opened_at,status:"open"};
const reviewRequest={...aiRequest,id:crypto.randomUUID(),source:"731:2",status:"review"};
const live={total:3,staff:2,ai:1,review:1,requests:[aiRequest,reviewRequest]};
const queueData={club:"a",asOf,pending:[late],openCases:[unanswered,replied]};
it("separates all live requests from the selected cutoff and excludes unclassified requests",async()=>{
  rpc.mockResolvedValue({data:{...queueData,live}});
  render(<Queue club="a" cutoff={cutoff}/>);
  fireEvent.click(screen.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00"));
  await screen.findByText(/Còn mở 2\/2/);
  expect(screen.queryByText(/3 yêu cầu còn mở/)).toBeNull();
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  const panel=await screen.findByRole("region",{name:"Tồn CSKH toàn CLB"});
  for(const text of ["3 yêu cầu còn mở","AI · 1","Nhân viên · 2","Chưa phân loại · 1",aiRequest.id,reviewRequest.source])
    expect(panel.textContent).toContain(text);
});
it.each([{...live,total:4},{...live,staff:0,total:1},{...live,requests:[aiRequest,aiRequest]},
  {...live,requests:[aiRequest,{...reviewRequest,source:aiRequest.source}]},
  {...live,requests:[aiRequest,{...reviewRequest,opened_at:"2030-01-01T00:00:00Z"}]}])("rejects inconsistent live counts or evidence %#",async bad=>{
  rpc.mockResolvedValueOnce({data:{...queueData,live:bad}});
  render(<Queue club="a"/>);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByRole("alert");
  expect(screen.queryByText(/yêu cầu còn mở/)).toBeNull();
});
it("shows unavailable rather than inferring AI zero from a legacy staff-only response",async()=>{
  rpc.mockResolvedValueOnce({data:queueData});
  render(<Queue club="a"/>);
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText(/Chưa đủ dữ liệu để tính tổng tồn CSKH/);
});
