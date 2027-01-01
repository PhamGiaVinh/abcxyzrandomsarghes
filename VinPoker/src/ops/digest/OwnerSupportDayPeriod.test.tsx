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
const orderDays=report.sources.map((source,i)=>({...source,registrations:i?2:4,rooms:0,rides:i?7:0,meals:4}));
it("pins each service order day and uses counts rather than people or payments",async()=>{
  open({...report,orderDays});
  const panel=await screen.findByRole("region",{name:"Đơn bot tạo trong kỳ"});
  expect(panel.textContent).toContain("21 đơn");
  fireEvent.click(screen.getByText("Xem đơn theo ngày"));
  const links=panel.querySelectorAll("a");
  expect([...links].map(a=>a.textContent)).toEqual(["30/11/2026 · Bản 1 · 8 đơn","01/12/2026 · Bản 2 · 13 đơn"]);
  expect(links[1].getAttribute("href")).toBe("/club/admin/daily-digest?club=a&date=2026-12-01&supportRevision=2&supportGroup=orders#support-day");
});
it.each([undefined,[],[orderDays[0],orderDays[0]],[...orderDays].reverse(),
  [orderDays[0],{...orderDays[1],revision:1}],[orderDays[0],{...orderDays[1],meals:5,rides:6}],
  [orderDays[0],{...orderDays[1],rooms:null}]].map(value=>({value})))("withholds period order totals on missing or inconsistent evidence %#",async ({value})=>{
  open({...report,orderDays:value});
  await screen.findByText("Chưa đủ căn cứ cộng đơn cho cả kỳ.");
  expect(screen.queryByText("Xem đơn theo ngày")).toBeNull();
  expect(screen.getByText("Phiếu còn tồn cuối kỳ")).toBeTruthy();
});
it("distinguishes a verified empty period from missing order sources",async()=>{
  const empty={registrations:0,rooms:0,rides:0,meals:0};
  open({...report,metrics:{...report.metrics,...empty},orderDays:report.sources.map(s=>({...s,...empty}))});
  await screen.findByText("0 đơn");
  expect(screen.queryByText("Xem đơn theo ngày")).toBeNull();
});
const cohort={...report,metrics:{...report.metrics,verified:1},
  intake:{total:3,verified:1,staff:0,open:2,unknown:0}};
const intakeCosts={cases:3,verified:1,chatDays:2,turns:2,pending:0,without:1,
  micros:"11",verifiedMicros:"7",days:["2026-11-30",day]};
it.each([["0","0,000000"],["1","<0,000001"],["1500","0,000001"]])(
  "keeps partial cohorts and small period costs visible for %s micros",async (micros,expected)=>{
    open({...cohort,metrics:{...report.metrics,verified:2999},
      intake:{...cohort.intake,total:3000,verified:2999,open:1},
      intakeCosts:{...intakeCosts,cases:3000,verified:2999,chatDays:3000,without:2999,
        micros,verifiedMicros:micros}});
    const panel=await screen.findByRole("region",{name:"Chi phí theo yêu cầu trong kỳ"});
    expect(panel.textContent).toContain("Không gọi model · 2999/3000 (>99,9%)");
    expect(panel.textContent?.split(expected+" USD/")).toHaveLength(4);
    expect(screen.getByText("1 (<0,1%)")).toBeTruthy();
    expect(screen.getByText("2.999 (>99,9%)")).toBeTruthy();
  });
it("uses the same intake cohort for weighted chat and request costs",async()=>{
  open({...cohort,intakeCosts});
  const panel=await screen.findByRole("region",{name:"Chi phí theo yêu cầu trong kỳ"});
  expect(panel.textContent).toContain("2 lượt hội thoại theo ngày · 0,000006 USD/lượt");
  expect(panel.textContent).toContain("3 yêu cầu · 0,000004 USD/yêu cầu");
  expect(panel.textContent).toContain("1 yêu cầu khách xác nhận AI giải quyết · 0,000007 USD/yêu cầu");
  expect(panel.textContent).toContain("Không gọi model · 1/3 (33,3%)");
  expect(panel.querySelectorAll("a")[1].getAttribute("href")).toContain("supportRevision=2");
});
it("keeps pending costs and unknown model use distinct",async()=>{
  open({...cohort,intakeCosts:{...intakeCosts,pending:1,without:null,micros:null}});
  const panel=await screen.findByRole("region",{name:"Chi phí theo yêu cầu trong kỳ"});
  expect(panel.textContent).toContain("3 yêu cầu · Chờ đối soát");
  expect(panel.textContent).toContain("Không gọi model · Chờ đối soát");
});
it("displays not applicable for an empty intake",async()=>{
  open({...cohort,intake:{...cohort.intake,total:0,verified:0,open:0},intakeCosts:{
    cases:0,verified:0,turns:0,pending:0,chatDays:0,without:0,micros:null,verifiedMicros:null,days:[]}});
  const panel=await screen.findByRole("region",{name:"Chi phí theo yêu cầu trong kỳ"});
  expect(panel.textContent?.match(/Không áp dụng/g)).toHaveLength(4);
});
it.each([{chatDays:4},{days:[day,day]},{days:["2026-11-29"]},{verified:2},{pending:1},{without:4},
  {verifiedMicros:"12"},{micros:null},{cases:5}])("rejects inconsistent cohort %j",async bad=>{
  open({...cohort,intakeCosts:{...intakeCosts,...bad}});
  await screen.findByText("Chưa đủ dữ liệu tính chi phí theo yêu cầu trong kỳ.");
});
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

const effortDays=[
  {...report.sources[0],cases:1,ai:1,followups:0,missingTime:0,missingSample:0,savedSeconds:10},
  {...report.sources[1],cases:3,ai:0,followups:2,missingTime:0,missingSample:0,savedSeconds:-19.5},
];
const effort={from:"2026-10-31",until:"2026-11-29",cases:4,ai:1,followups:2,samples:2,missingTime:0,
  missingSample:0,savedSeconds:-9.5,days:effortDays};
const measuredPeriod={...report,metrics:{...report.metrics,verified:1,closed:3}};
it("shows negative work, reusable samples and exact daily sources",async()=>{
  open({...measuredPeriod,effort});
  const block=await screen.findByRole("region",{name:"Thời gian tiết kiệm theo kỳ"});
  for(const text of ["Tốn thêm 9,5 giây","31/10/2026 – 29/11/2026 · 2 mẫu riêng biệt",
    "2 phiếu tiếp nối","01/12/2026 · Bản 2 · Tốn thêm 19,5 giây"]) expect(block.textContent).toContain(text);
});
it.each([
  [85644,"Tiết kiệm 23 giờ 47 phút 24 giây"],
  [-3600.5,"Tốn thêm 1 giờ 0,5 giây"],
  [60,"Tiết kiệm 1 phút"],
  [0,"Không chênh lệch thời gian"],
] as const)("formats signed period seconds and links directly to the daily revision · %s",async (savedSeconds,label)=>{
  open({...measuredPeriod,effort:{...effort,savedSeconds,
    days:[effortDays[0],{...effortDays[1],savedSeconds:savedSeconds-10}]}});
  const block=await screen.findByRole("region",{name:"Thời gian tiết kiệm theo kỳ"});
  expect(block.querySelector("strong")?.textContent).toBe(label);
  const links=block.querySelectorAll("a");
  expect(links[1]?.getAttribute("href")).toBe("/club/admin/daily-digest?club=a&date=2026-12-01&supportRevision=2#support-day");
});

it("reports the two measurement gaps without extrapolating",async()=>{
  open({...measuredPeriod,effort:{...effort,missingTime:1,missingSample:1,savedSeconds:null,
    days:[effortDays[0],{...effortDays[1],missingTime:1,missingSample:1,savedSeconds:null}]}});
  await screen.findByText("Đủ số đo 2/4 phiếu");
  await screen.findByText("Thiếu thời gian xử lý và sửa lại · 1 phiếu");
  await screen.findByText("Thiếu mẫu thủ công phù hợp · 1 phiếu");
  expect(screen.queryByText(/Tốn thêm/)).toBeNull();
});
it.each([{savedSeconds:0},{samples:0},{from:"2026-11-01"},{followups:3},{ai:2},
  {days:[effortDays[0],effortDays[0]]},{days:[effortDays[0],{...effortDays[1],revision:1}]},
  {days:[{...effortDays[0],followups:1},effortDays[1]],followups:3},
])("withholds inconsistent effort while retaining period metrics %#",async patch=>{
  open({...measuredPeriod,effort:{...effort,...patch}});
  await screen.findByText("Chưa đối chiếu được số đo thời gian cho cả kỳ.");
  expect(screen.queryByText(/Tốn thêm/)).toBeNull();
  expect(screen.getByText("Đơn xe đã xác nhận")).toBeTruthy();
});

const paid={dept:"concierge",model:"test-a",calls:2,settled:2,actual:"32",held:"0",overruns:1,days:[report.from,day]};
const held={dept:"staff",model:"test-a",calls:1,settled:0,actual:null,held:"18",overruns:0,days:[day]};
const costs={currency:"USD",unit:"micros",calls:3,settled:2,actual:"32",held:"18",overruns:1,groups:[paid,held]};
it("traces period model costs by department to frozen days and keeps holds separate",async()=>{
  open({...report,modelCosts:costs});
  const panel=await screen.findByRole("region",{name:"Chi phí model theo kỳ"});
  for(const text of ["Đã đối soát · 0,000032 USD","Đang giữ · 0,000018 USD","2/3 lượt đã đối soát",
    "1 lượt vượt dự toán","CSKH · test-a","Nhân viên · test-a","Chưa có lượt đối soát"])
    expect(panel.textContent).toContain(text);
  expect(panel.querySelectorAll("a")).toHaveLength(3);
  expect(panel.querySelector("a")?.getAttribute("href")).toContain("date=2026-11-30&supportRevision=1");
});
it("keeps microdollars exact above the JavaScript integer limit",async()=>{
  const actual="18014398509481982";
  open({...report,modelCosts:{...costs,actual,groups:[{...paid,actual},held]}});
  expect((await screen.findByRole("region",{name:"Chi phí model theo kỳ"})).textContent).toContain("18014398509,481982 USD");
});
it("distinguishes zero recorded calls from missing days",async()=>{
  open({...report,modelCosts:{...costs,calls:0,settled:0,actual:null,held:"0",overruns:0,groups:[]}});
  await screen.findByText("Không ghi nhận lượt gọi model trong kỳ.");
});
it.each([{actual:"31"},{currency:"VND"},{unit:"cents"},{held:"0"},{overruns:2},{settled:1},
  {groups:[paid,{...held,dept:paid.dept}]},{groups:[paid,{...held,days:["2026-11-29"]}]},
  {groups:[paid,{...held,actual:"0"}]},{groups:[{...paid,days:[day,day]},held]},
])("withholds contradictory model costs but keeps unrelated counts %#",async patch=>{
  open({...report,modelCosts:{...costs,...patch}});
  await screen.findByText("Chưa đủ dữ liệu để đối soát chi phí model cho cả kỳ.");
  expect(screen.queryByText(/0,000032 USD/)).toBeNull();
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
const support={...report.sources[0],kind:"answers",position:1};
const lookup={...report.sources[1],kind:"ticket",position:1};
const sources=[{support,lookup},{support:{...support,position:2}},{lookup:{...lookup,position:2}}];
async function peers(rows:unknown){
  rpc.mockReset().mockResolvedValueOnce({data:{...report,served,servedSources:rows}});
  const denied=vi.fn();
  render(<Period club="a" day={day} onDenied={denied} peerSource={v=>String(v)}/>);
  fireEvent.click(screen.getByText("Tổng hợp CSKH theo kỳ"));
  fireEvent.click(screen.getByText("Từ thứ Hai"));
  await screen.findByText("3 tài khoản Telegram đã có phản hồi");
  return denied;
}
it.each([[],[...sources,sources[0]],[sources[0],sources[1],sources[0]],
  [{support:{...support,revision:2},lookup},...sources.slice(1)],
  [{support:{...support,kind:"unconfirmed"},lookup},...sources.slice(1)],
  [{support,lookup:{...lookup,position:0}},...sources.slice(1)],
  [{support},...sources.slice(1)]].map(rows=>({rows})))("period peer rejects inconsistent pairs %#",async({rows})=>{
  await peers(rows);
  expect(screen.getByText("Chưa đối chiếu được nguồn từng tài khoản.")).toBeTruthy();
  expect(screen.queryByText("Xem mã sự kiện")).toBeNull();
});
it.each([200,403])("period peer pairs pinned days and withholds partial evidence %i",async status=>{
  const denied=await peers(sources);
  fireEvent.click(screen.getByText("Đối chiếu từng tài khoản"));
  rpc.mockResolvedValueOnce({data:"998:1"}).mockResolvedValueOnce({status,data:"receipt"});
  fireEvent.click(screen.getAllByText("Xem mã sự kiện")[0]);
  if(status===403){
    await vi.waitFor(()=>expect(denied).toHaveBeenCalledOnce());
    expect(screen.queryByText("998:1")).toBeNull();
  }else{
    await screen.findByText("998:1");
    expect(screen.getByText("receipt")).toBeTruthy();
    fireEvent.click(screen.getByText("Ẩn mã sự kiện"));
    expect(screen.queryByText("998:1")).toBeNull();
  }
  expect(rpc.mock.calls.slice(1)).toEqual(report.sources.map(s=>["assistant_support_version",
    {p_club:"a",p_day:s.day,p_revision:s.revision}]));
});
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
