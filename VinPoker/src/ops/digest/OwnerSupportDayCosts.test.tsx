import {fireEvent,render,screen} from "@testing-library/react";
import {beforeEach,expect,it,vi} from "vitest";
import { SnapshotCosts } from "./OwnerSupportDayCosts";
import OwnerSupportDay from "./OwnerSupportDay";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
beforeEach(()=>rpc.mockReset());
const day="2026-12-03", club="a";
const row={business_day:day,dept:"staff",model:"local",calls:1,settled:0,overruns:0,
  actual_micros:null,held_micros:"1",requests:[crypto.randomUUID()]};
const report={club,day,currency:"USD",monthToDate:[row]};
function open(){
  const view=render(<OwnerSupportDay club={club} day={day}/>);
  fireEvent.click(screen.getByText("Xem chi phí AI"));
  return view;
}
it("distinguishes a hold from zero and preserves integer precision in monthly totals",async()=>{
  rpc.mockResolvedValueOnce({data:{...report,monthToDate:[row,
    {...row,business_day:"2026-12-01",requests:[crypto.randomUUID()],settled:1,
      actual_micros:"9007199254740993",held_micros:"0",overruns:1}]}});
  const view=open();
  await screen.findByText(/Từ đầu tháng/);
  expect(screen.getAllByText(/Đã đối soát · Chưa có dữ liệu/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/9007199254,740993 USD/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Đang giữ · 0,000001 USD/).length).toBeGreaterThan(0);
  view.rerender(<OwnerSupportDay club="b" day={day}/>);
  expect(screen.queryByText(/Từ đầu tháng/)).toBeNull();
});
it("requires the latest departmental cap and a fresh read after uncertain save",async()=>{
  rpc.mockResolvedValueOnce({data:report}).mockResolvedValueOnce({data:{club,dept:"staff",revision:3,monthlyMicros:0}})
    .mockRejectedValueOnce(Error("offline"));
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
  try{
    open();
    fireEvent.change(await screen.findByLabelText(/Phạm vi chi phí/),{target:{value:"staff"}});
    const input=await screen.findByLabelText(/Hạn mức mới/);
    fireEvent.change(input,{target:{value:"0.0000001"}});
    expect(screen.getByText("Lưu hạn mức")).toBeDisabled();
    fireEvent.change(input,{target:{value:"1,000001"}});
    fireEvent.click(screen.getByText("Lưu hạn mức"));
    await screen.findByRole("alert");
    expect(rpc).toHaveBeenLastCalledWith("assistant_budget",{p_club:club,p_dept:"staff",p_expected:3,p_cap:1000001});
    expect(screen.queryByText("Lưu hạn mức")).toBeNull();
  }finally{confirm.mockRestore();}
});
it("rejects duplicate request attribution",async()=>{
  rpc.mockResolvedValueOnce({data:{...report,monthToDate:[row,row]}});
  open();
  await screen.findByRole("alert");
  expect(screen.queryByText(/Từ đầu tháng/)).toBeNull();
});

it("distinguishes missing, duplicate, unsettled and zero settled charges", () => {
  const call = {request:crypto.randomUUID(), dept:"owner", model:"test", reserved:"300", actual:null};
  const base = {currency:"USD", unit:"micros"};
  const {rerender} = render(<SnapshotCosts value={undefined}/>);
  expect(screen.getByText(/chưa có dữ liệu xác minh/)).toBeTruthy();
  rerender(<SnapshotCosts value={{...base,calls:[call,call]}}/>);
  expect(screen.getByText(/chưa có dữ liệu xác minh/)).toBeTruthy();
  rerender(<SnapshotCosts value={{...base,calls:[call]}}/>);
  expect(screen.getByText("Đã đối soát · Chưa có dữ liệu")).toBeTruthy();
  rerender(<SnapshotCosts value={{...base,calls:[{...call,actual:"0"}]}}/>);
  expect(screen.getByText("Đã đối soát · 0,000000 USD")).toBeTruthy();
});
it("only attributes a verified AI case with its exact source event", () => {
  const request = crypto.randomUUID(), caseId = crypto.randomUUID();
  const value = {currency:"USD", unit:"micros", links:{[request]:{caseId,event:"987:1"}},
    calls:[{request,dept:"concierge",model:"local",reserved:"250",actual:"125"}]};
  const {rerender} = render(<SnapshotCosts value={value} verified={{[caseId]:"987:2"}}/>);
  expect(screen.getByText("Chưa gắn phiếu")).toBeTruthy();
  rerender(<SnapshotCosts value={value} verified={{[caseId]:"987:1"}}/>);
  expect(screen.getByText("Phiếu AI · "+caseId+" · Sự kiện 987:1")).toBeTruthy();
  expect(screen.getByText("Đã đối soát · 0,000125 USD")).toBeTruthy();
});
it("averages only unambiguous settled initiating requests on verified cases",()=>{
  const a=crypto.randomUUID(),b=crypto.randomUUID(),staff=crypto.randomUUID();
  const verified={[a]:"987:1",[b]:"987:2"};
  const make=(actual:string|null)=>({request:crypto.randomUUID(),dept:"concierge",model:"local",reserved:"300",actual});
  const calls=[make("125"),make("0"),make("200"),make(null)];
  const links={
    [calls[0].request]:{caseId:a,event:verified[a]},
    [calls[1].request]:{caseId:b,event:verified[b]},
    [calls[2].request]:{caseId:staff,event:"987:3"},
  };
  const value={currency:"USD",unit:"micros",calls,links};
  const show=(input:unknown)=><SnapshotCosts value={input} verified={verified} closed={[staff]}/>;
  const view=render(show(value));
  expect(screen.getByText("Đã đối soát · 0,000325 USD")).toBeTruthy();
  expect(screen.getByText("Đang giữ · 0,000300 USD")).toBeTruthy();
  expect(screen.getByText("Chi phí lượt gọi đầu tiên · 0,000063 USD/phiếu AI")).toBeTruthy();
  expect(screen.getByText(/Đã đối soát 2\/2 phiếu AI/)).toBeTruthy();
  view.rerender(show({...value,links:{...links,[calls[3].request]:links[calls[0].request]}}));
  expect(screen.queryByText(/USD\/phiếu AI/)).toBeNull();
  view.rerender(show({...value,calls:calls.map((c,i)=>i?c:{...c,actual:null})}));
  expect(screen.getByText(/Đã đối soát 1\/2 phiếu AI/)).toBeTruthy();
  expect(screen.queryByText(/USD\/phiếu AI/)).toBeNull();
});

const receipt = {
  tariff:"usd-nano-v1/101/500",promptNano:101,completionNano:500,
  promptTokens:5,completionTokens:1,actualMicros:"2",reservedMicros:"3",
};
const id=row.requests[0];
const charged={...row,actual_micros:"2",held_micros:"0",settled:1,usage:{[id]:receipt}};
it("shows token evidence, pre-dispatch zero, unknown usage and legacy rows separately",async()=>{
  const [stopped,pending,legacy]=Array.from({length:3},()=>crypto.randomUUID());
  const usage={
    [id]:receipt,
    [stopped]:{...receipt,promptTokens:0,completionTokens:0,actualMicros:"0"},
    [pending]:{...receipt,promptTokens:null,completionTokens:null,actualMicros:null},
  };
  rpc.mockResolvedValueOnce({data:{...report,monthToDate:[{...charged,calls:4,settled:3,
    requests:[id,stopped,pending,legacy],usage,actual_micros:"9",held_micros:"3"}]}});
  open();
  await screen.findByText("5 token vào · 1 token ra");
  expect(screen.getByText("Đã xác minh token · 2/4 lượt")).toBeTruthy();
  expect(screen.getByText("Tổng đã xác minh · 5 vào · 1 ra")).toBeTruthy();
  expect(screen.getByText("0 token vào · 0 token ra")).toBeTruthy();
  expect(screen.getByText("Chưa xác minh số token")).toBeTruthy();
  expect(screen.getByText("Chưa có chứng từ token")).toBeTruthy();
  expect(screen.getAllByText("0,101 USD vào · 0,5 USD ra").length).toBe(3);
  expect(screen.getAllByText(/usd-nano-v1\/101\/500/).length).toBe(3);
  expect(screen.getByText("Đã tính · 0,000002 USD")).toBeTruthy();
});
it.each([
  {usage:{[crypto.randomUUID()]:receipt}},
  {usage:{[id]:{...receipt,tariff:"usd-nano-v1/100/500"}}},
  {usage:{[id]:{...receipt,promptTokens:null}}},
  {usage:{[id]:{...receipt,promptTokens:4}}},
  {usage:{[id]:{...receipt,reservedMicros:"1"}}},
  {actual_micros:"3"},
  {held_micros:"4",settled:0,actual_micros:null},
])("rejects mismatched per-request evidence %#",async patch=>{
  rpc.mockResolvedValueOnce({data:{...report,monthToDate:[{...charged,...patch}]}});
  open();
  await screen.findByText("Chưa tải được chi phí.");
  expect(screen.queryByText(/Từ đầu tháng/)).toBeNull();
});

it("does not show a zero token total when all metered usage is pending",async()=>{
  rpc.mockResolvedValueOnce({data:{...report,monthToDate:[{...row,usage:{[id]:{
    ...receipt,promptTokens:null,completionTokens:null,actualMicros:null,reservedMicros:"1",
  }}}]}});
  open();
  await screen.findByText("Đã xác minh token · 0/1 lượt");
  expect(screen.queryByText(/Tổng đã xác minh/)).toBeNull();
});
