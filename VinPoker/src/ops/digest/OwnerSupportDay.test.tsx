import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import OwnerSupportDay from "./OwnerSupportDay";
import { FoodOriginCheck } from "./OwnerSupportDayFoodSales";
import { ownerDailyDigestV2Fixture } from "./ownerDailyDigestFixtures";
import { parseOwnerDailyDigestArtifact } from "./ownerDailyDigestReadAdapter";
const rpc = vi.hoisted(() => vi.fn());
beforeEach(() => { rpc.mockClear(); });
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const day = "2026-12-01";
const id = "11111111-1111-4111-8111-111111111111";
const data = {
  activity: {
    contacts: ["882:1"],
    answers: ["882:1"],
    offers: [],
    clarifications: [],
    decisions: [],
    unconfirmed: [],
  },
  feedback: { resolved: [], unresolved: [], ratings: {}, csat: null },
  registrations: {
    players: [],
    created: [],
    bot: [],
    reentries: [],
    paid: [],
    movements: [],
  },
  revision: 1,
  day,
  timezone: "Asia/Ho_Chi_Minh",
  start: "2026-12-01T06:00:00+07:00",
  endExclusive: "2026-12-02T06:00:00+07:00",
  generatedAt: "2026-12-02T07:00:00+07:00",
  opened: 0,
  closed: 0,
  backlog: 1,
  assigned: 0,
  waiting: 1,
  oldestWaitingSeconds: 3660,
  uncertainStaff: 0,
  sources: {
    opened: [],
    closed: [],
    waiting: [id],
    assigned: [],
    uncertainStaff: [],
  },
};
const panel = (club = "a", date: string | null = day) => (
  <OwnerSupportDay club={club} day={date} />
);
const load = () =>
  fireEvent.click(screen.getByRole("button", { name: "Xem báo cáo CSKH" }));
it.each(["ok","denied","changed","mismatch","wrong-day","missing-sample"])("period work evidence uses the pre-period window and pinned revision %s",async mode=>{
  rpc.mockReset();
  const sample="33333333-3333-4333-8333-333333333333";
  const closed="22222222-2222-4222-8222-222222222222";
  const source={...data,revision:2,closed:1,sources:{...data.sources,closed:[closed]},verifiedCases:{}};
  const totals={cases:1,ai:0,followups:0,missingTime:0,missingSample:0,savedSeconds:60};
  const baseline={from:"2026-10-31",until:"2026-11-29"};
  const period={club:"a",period:"week",from:"2026-11-30",until:day,
    sources:[{day:"2026-11-30",revision:1},{day,revision:2}],
    metrics:{contacts:1,answers:1,verified:0,opened:0,closed:1,backlog:1,registrations:0,rooms:0,rides:0,meals:0},
    effort:{...baseline,...totals,samples:1,days:[{...totals,day,revision:2}]}};
  const group={kind:"ride",locale:"vi",complexity:1};
  const saved=mode==="changed"?61:60;
  const work={...baseline,day,revision:2,club:"a",savedSeconds:saved,
    cases:[{id:mode==="mismatch"?id:closed,...group,handling:100-saved,rework:0,n:1,samples:[sample],median:100,saved}],
    sampleEvidence:mode==="missing-sample"?undefined:{[sample]:{...group,day:"2026-11-03",seconds:100}}};
  const denied=vi.fn();
  rpc.mockResolvedValueOnce({data:period}).mockResolvedValueOnce({data:mode==="wrong-day"?{...source,day:"2026-11-30"}:source});
  if(mode!=="wrong-day") rpc.mockResolvedValueOnce(mode==="denied"?{status:403,error:{code:"42501"}}:{data:work});
  render(<OwnerSupportDay club="a" day={day} onAccessDenied={denied}/>);
  fireEvent.click(screen.getByText("Tổng hợp CSKH theo kỳ"));
  fireEvent.click(screen.getByText("Từ thứ Hai"));
  fireEvent.click(await screen.findByText("Đối chiếu theo ngày có phiếu"));
  fireEvent.click(screen.getByText("Xem phiếu và mẫu"));
  if(mode==="ok"){
    await screen.findByText("Nhân viên · "+closed+" · vi");
    expect(screen.getByText("2026-11-03 · 100 giây")).toBeTruthy();
    expect(screen.getByText(sample)).toBeTruthy();
    expect(screen.queryByText("Thêm mẫu trước khi dùng AI")).toBeNull();
  } else {
    if(mode==="denied") await waitFor(()=>expect(denied).toHaveBeenCalledTimes(1));
    else await screen.findByText(/Không khớp số liệu kỳ/);
    expect(screen.queryByText(sample)).toBeNull();
  }
  expect(rpc).toHaveBeenNthCalledWith(2,"assistant_support_version",{p_club:"a",p_day:day,p_revision:2});
  if(mode!=="wrong-day") expect(rpc).toHaveBeenNthCalledWith(3,"assistant_work_report",{
    p_club:"a",p_day:day,p_revision:2,p_from:baseline.from,p_until:baseline.until});
  expect(rpc).toHaveBeenCalledTimes(mode==="wrong-day"?2:3);
});
const digest = parseOwnerDailyDigestArtifact({...ownerDailyDigestV2Fixture,
  generated_at:data.generatedAt,source_as_of:data.generatedAt,expires_at:"2026-12-03T00:00:00Z",
  content_payload:{...ownerDailyDigestV2Fixture.content_payload,business_date:day,
    window_start_utc:"2026-11-30T23:00:00Z",window_end_utc:"2026-12-01T23:00:00Z"}});
it.each(["window_start_utc","window_end_utc"])("rejects fractional club boundary %s",key=>{
  const p=ownerDailyDigestV2Fixture.content_payload;
  expect(()=>parseOwnerDailyDigestArtifact({...ownerDailyDigestV2Fixture,content_payload:{
    ...p,[key]:p[key as keyof typeof p].toString().replace("Z",".000001Z")}})).toThrow();
});
const crmSource = {club:digest.clubId, day, revision:1, readAt:data.generatedAt};
it.each(["ok","missing","wrong","retry","denied","stale","newRevision"])(
  "checks the morning sources together without mixing receipt states · %s",async mode=>{
    const value={...digest,registrations:0,attendance:0,entries:0,staffCount:0,rakeAmount:0,
      outstandingPayoutAmount:0,provisionalPayrollAmount:mode==="missing"?null:0,fnbAmount:mode==="missing"?null:-500,
      freshnessState:mode==="missing"?"PARTIAL" as const:"FRESH" as const,
      snapshot:{...digest.snapshot!,revision:mode==="stale"?2:1,asOf:data.generatedAt,serviceFee:0}};
    const view=render(<OwnerSupportDay club={digest.clubId} day={day} digest={value} />);
    rpc.mockResolvedValueOnce({data:{...data,crmSource}});
    load();
    await screen.findByText(digest.digestId);
    const label="Kiểm tra các nguồn cùng phiên bản";
    if(mode==="stale"){
      expect(screen.queryByText(label)).toBeNull();
      return;
    }
    const check=screen.getByText(label);
    const artifact=digest.digestId;
    const ops={artifact,guests:[],staff:[],food:mode==="missing"?null:[{id:crypto.randomUUID(),paid:0,cancelled:500}]};
    const due={artifact,total:0,rows:[{tour:crypto.randomUUID(),basis:"ordinary",run:crypto.randomUUID(),due:0}]};
    const wages={artifact,total:0,rows:[{id:crypto.randomUUID(),from:day,to:day,due:0,status:"paid",receipt:crypto.randomUUID()}]};
    const reply=async (method:string)=>{
      if(method==="assistant_owner_operating_sources")return {data:ops};
      if(method==="assistant_owner_payroll_sources")return {data:wages};
      return mode==="denied"?{status:403}:mode==="retry"?{error:{code:"network"}}:
        {data:mode==="wrong"?{...due,artifact:crypto.randomUUID()}:due};
    };
    for(let i=0;i<(mode==="missing"?2:3);i++)rpc.mockImplementationOnce(reply);
    fireEvent.click(check);
    fireEvent.click(check);
    if(mode==="denied"){
      await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
      expect(screen.queryByText(label)).toBeNull();
      expect(screen.queryByText(digest.digestId)).toBeNull();
      return;
    }
    const region=within(screen.getByRole("region",{name:"Tiến độ đối chiếu nguồn"}));
    await region.findByText("Đăng ký, tham dự và chấm công · Đã khớp");
    await region.findByText(mode==="missing"?"Tổng F&B toàn CLB sau hủy · Thiếu nguồn":"Tổng F&B toàn CLB sau hủy · Đã khớp");
    await region.findByText(mode==="missing"?"Lương dealer · Thiếu nguồn":"Lương dealer · Đã khớp");
    await region.findByText("Rake và phí dịch vụ · Đã khớp");
    const failed=mode==="wrong"||mode==="retry";
    await region.findByText(failed?"Payout · Cần kiểm tra":"Payout · Đã khớp");
    expect(rpc.mock.calls.slice(1).sort(([a],[b])=>a.localeCompare(b))).toEqual(["operating","payout",...(mode==="missing"?[]:["payroll"])].sort().map(name=>[
      "assistant_owner_"+name+"_sources",{p_club_id:digest.clubId,p_business_date:day,p_revision:1}]));
    if(mode==="retry"){
      rpc.mockResolvedValueOnce({data:due});
      fireEvent.click(screen.getByText("Xem payout theo giải"));
      await region.findByText("Payout · Đã khớp");
      expect(rpc).toHaveBeenCalledTimes(5);
    }
    if(mode==="newRevision"){
      view.rerender(<OwnerSupportDay club={digest.clubId} day={day} digest={{...value,digestId:crypto.randomUUID()}} />);
      expect(screen.queryByText("Payout · Đã khớp")).toBeNull();
      expect(screen.queryByText("Bản chia thưởng · "+due.rows[0].run)).toBeNull();
    }
  });

it.each(["negative","partial","missing","wrong","denied"])("Telegram shortcut reads only the frozen effort receipt · %s",async mode=>{
  const ticket=crypto.randomUUID(),sample=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,closed:1,sources:{...data.sources,closed:[ticket]}}});
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:mode==="missing"?null:{
    club:"a",day,revision:mode==="wrong"?2:1,from:"2026-11-01",until:"2026-11-30",savedSeconds:mode==="partial"?null:-20,
    cases:[{id:ticket,kind:"faq",locale:"vi",complexity:1,handling:65,rework:15,
      ...(mode==="partial"?{n:null,samples:null,median:null,saved:null}:{n:1,samples:[sample],median:60,saved:-20})}],
    sampleEvidence:mode==="partial"?{}:{[sample]:{day:"2026-11-12",seconds:60,locale:"vi",kind:"faq",complexity:1}},
  }});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="work"/>);
  await waitFor(()=>expect(rpc.mock.calls).toEqual(["assistant_support_version","assistant_effort_receipt"]
    .map(name=>[name,{p_club:"a",p_day:day,p_revision:1}])));
  if(mode==="denied") {
    await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
    expect(document.querySelector("[data-support-panel]")).toBeNull();
    return;
  }
  const work=within(document.querySelector<HTMLElement>('details[open][data-morning="work"]')!);
  if(mode==="negative"){
    await work.findByText("Tốn thêm 20 giây");
    expect(work.getByText(/Xử lý 65 giây · Sửa lại 15 giây/)).toBeTruthy();
    expect(work.getByText(sample)).toBeTruthy();
  } else if(mode==="partial") await work.findByText(/Thiếu mẫu thủ công phù hợp/);
  else await work.findByText(mode==="missing"?/Chưa có số liệu bản tin/:/Chưa đối chiếu được báo cáo/);
  expect(work.queryByText("Đối chiếu thời gian")).toBeNull();
  expect(work.queryByText("Thêm mẫu trước khi dùng AI")).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it.each(["complete","missing sample","missing time"])("morning receipt drilldown stays frozen · %s", async mode=>{
  const ticket=crypto.randomUUID(),previous=crypto.randomUUID(),sample=crypto.randomUUID();
  const extra=crypto.randomUUID();
  const base={kind:"faq",locale:"vi",complexity:1,handling:65,rework:15,n:1,samples:[sample],median:100};
  const missing={id:extra,locale:"vi",kind:mode==="missing time"?null:"ride",
    complexity:mode==="missing time"?null:2,handling:mode==="missing time"?null:10,rework:mode==="missing time"?null:0,
    n:null,samples:null,median:null,saved:null};
  const closed=mode==="complete"?[ticket]:[ticket,extra];
  rpc.mockResolvedValueOnce({data:{...data,closed:closed.length,sources:{...data.sources,closed},
    feedback:{...data.feedback,resolved:["882:1"]},verifiedCases:{[id]:"882:1"}}});
  rpc.mockResolvedValueOnce({data:{club:"a",day,revision:1,from:"2026-11-01",until:"2026-11-30",
    savedSeconds:mode==="complete"?-60:null,
    cases:[{...base,id:ticket,previous,saved:-80},{...base,id,saved:20},...(mode==="complete"?[]:[missing])],
    sampleEvidence:{[sample]:{day:"2026-11-12",seconds:100,locale:"vi",kind:"faq",complexity:1}}}});
  render(panel());
  load();
  const morning=within(await screen.findByRole("navigation",{name:"Tóm tắt đầu ngày"}));
  fireEvent.click(morning.getByText("Xem thời gian tiết kiệm"));
  fireEvent.click(await morning.findByText("Xem cách tính và mã phiếu"));
  const evidence=within(await morning.findByRole("region",{name:"Số đo đã lưu · Bản 1"}));
  expect(evidence.getByText("AI · Tin 882:1 · "+id+" · vi")).toBeTruthy();
  expect(evidence.getByText("Tiếp nối phiếu "+previous+" · Chỉ trừ thời gian xử lý và sửa lại.")).toBeTruthy();
  expect(evidence.getAllByText(sample)).toHaveLength(2);
  expect(evidence.queryAllByRole("button")).toHaveLength(0);
  if(mode==="complete"){
    expect(morning.getByText("Tốn thêm 60 giây")).toBeTruthy();
    expect(evidence.getByText("Thủ công ước tính 100 giây · Tổng xử lý 130 giây · Sửa lại 30 giây")).toBeTruthy();
  } else {
    expect(morning.getByText("Chưa đủ số đo để ước tính")).toBeTruthy();
    expect(evidence.queryByText(/Thủ công ước tính/)).toBeNull();
    expect(evidence.getByText(mode==="missing time"?/Thiếu thời gian xử lý và sửa lại/:/Thiếu mẫu thủ công phù hợp/)).toBeTruthy();
  }
  expect(rpc).toHaveBeenCalledTimes(2);
});

it.each(["negative","missing","wrong","denied"])("loads morning effort only from the matching delivery · %s",async mode=>{
  const ticket=crypto.randomUUID(),sample=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,closed:1,sources:{...data.sources,closed:[ticket]}}});
  render(panel());
  load();
  const morning=within(await screen.findByRole("navigation",{name:"Tóm tắt đầu ngày"}));
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:mode==="missing"?null:{
    club:"a",day,revision:mode==="wrong"?2:1,from:"2026-11-01",until:"2026-11-30",savedSeconds:-20,
    cases:[{id:ticket,kind:"faq",locale:"vi",complexity:1,handling:65,rework:15,n:1,samples:[sample],median:60,saved:-20}],
    sampleEvidence:{[sample]:{day:"2026-11-12",seconds:60,locale:"vi",kind:"faq",complexity:1}},
  }});
  fireEvent.click(morning.getByText("Xem thời gian tiết kiệm"));
  await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_effort_receipt",{p_club:"a",p_day:day,p_revision:1}));
  if(mode==="negative"){
    await morning.findByText("Tốn thêm 20 giây");
    expect(morning.getByText(/1 mẫu riêng biệt/)).toBeTruthy();
  } else if(mode==="denied") await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
  else await morning.findByText(mode==="missing"?"Chưa có số đo của bản tin này.":"Chưa xác minh được số đo.");
});
it("groups two verified flights under one final without repeating the event liability",async()=>{
  const event=crypto.randomUUID(),final=crypto.randomUUID(),receipt=crypto.randomUUID();
  const rows=[1,2].map(()=>({id:crypto.randomUUID(),tour:crypto.randomUUID(),entries:[],
    fees:{rake:12000,service:5000,receipts:[crypto.randomUUID()]}}));
  const bot=rows.map(r=>r.id);
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,registrations:1,
    outstandingPayoutAmount:750000,attendance:0,entries:0,staffCount:0,rakeAmount:24000,fnbAmount:null,
    snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:10000}}}/>);
  rpc.mockResolvedValueOnce({data:{...data,crmSource,registrations:{...data.registrations,bot,created:bot,
    botTours:Object.fromEntries(rows.map(r=>[r.id,r.tour])),
    flightFinals:Object.fromEntries(rows.map(r=>[r.tour,{event,final}])),
    paid:bot,reentries:[],movements:rows.flatMap(r=>r.fees.receipts)}}});
  load();
  const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
  rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[rows],food:null,staff:[],
    finance:rows.map(r=>({tour:r.tour,buys:1,waiting:0,refunds:0,unavailable:0,rake:12000,service:5000,
      originReview:0,bot:{ids:[r.id],rake:12000,service:5000}}))}});
  fireEvent.click(open);
  await screen.findByText("Phí của nhóm đã khớp · Rake 24.000 ₫ · Dịch vụ 10.000 ₫");
  rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,total:750000,rows:[
    {basis:"global",tour:final,event,receipt,closed:data.start,overlay:50000,due:750000}]}});
  fireEvent.click(screen.getByText("Xem payout theo giải"));
  const linked=within(await screen.findByRole("region",{name:"Phí và nghĩa vụ theo mã giải"}));
  for(const row of rows) linked.getByText("Vòng loại · "+row.tour);
  linked.getByText("Chung kết · "+final);
  linked.getByText("Thưởng còn phải trả · 750.000 ₫");
  linked.getByText("Bù quỹ toàn sự kiện · 50.000 ₫");
  expect(linked.getAllByRole("listitem")).toHaveLength(1);
});

it.each(["match","partial","ordinary","individual","absent","wrongArtifact","flight","wrongEvent","wrongFinal","missingReceipt","unpaid","otherTour","missingMap","manual","noFinance","review","otherDay"])(
  "reconciles daily bot registrations and Cashier receipts · %s",async mode=>{
    const tour=crypto.randomUUID(),other=crypto.randomUUID(),extra=crypto.randomUUID();
    const row=()=>({id:crypto.randomUUID(),tour,entries:[],fees:{rake:12000,service:5000,receipts:[crypto.randomUUID()]}});
    const prior=row(),first=row(),again=row(),manual=row();
    first.fees.receipts.push(crypto.randomUUID());
    const bot=[first.id,again.id,...(mode==="partial"?[extra]:[])];
    render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,registrations:2,outstandingPayoutAmount:750000,
      attendance:0,entries:0,staffCount:0,rakeAmount:48000,fnbAmount:null,
      snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:20000}}} />);
    rpc.mockResolvedValueOnce({data:{...data,crmSource,registrations:{...data.registrations,bot,created:[...bot,manual.id],
      flightFinals:["flight","wrongEvent","wrongFinal"].includes(mode)?{[tour]:{event:mode==="wrongEvent"?extra:id,final:mode==="wrongFinal"?extra:other}}:undefined,
      botTours:mode==="missingMap"?undefined:Object.fromEntries(bot.map(k=>[k,k===extra||mode==="otherDay"||mode==="otherTour"&&k===again.id?other:tour])),
      paid:mode==="unpaid"?[first.id]:bot,reentries:[again.id],
      movements:[...first.fees.receipts.slice(0,mode==="missingReceipt"?1:2),...again.fees.receipts,...manual.fees.receipts]}}});
    load();
    const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
    const ids=mode==="manual"?[prior.id]:mode==="otherDay"?[prior.id]:[prior.id,first.id,again.id];
    rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[[prior,first,again],[manual]],food:null,staff:[],
      finance:mode==="noFinance"?undefined:[{tour,buys:4,waiting:0,refunds:0,unavailable:0,rake:48000,service:20000,
        originReview:mode==="review"?1:0,bot:mode==="review"?null:{ids,rake:ids.length*12000,service:ids.length*5000}}]}});
    fireEvent.click(open);
    const check=within(await screen.findByRole("region",{name:"Đối chiếu đăng ký bot tạo trong ngày"}));
    const flight=["flight","wrongEvent","wrongFinal"].includes(mode);
    const proof=crypto.randomUUID(),event=flight?id:crypto.randomUUID(),paidAward=crypto.randomUUID(),payment=crypto.randomUUID();
    const linked="Phí và nghĩa vụ theo mã giải";
    expect(check.queryByRole("region",{name:linked})).toBeNull();
    rpc.mockResolvedValueOnce({data:{artifact:mode==="wrongArtifact"?other:digest.digestId,total:750000,rows:[
      mode==="ordinary"?{basis:"ordinary",tour,run:proof,due:750000}:
      mode==="individual"?{basis:"individual",tour,event,due:750000,awards:[{receipt:proof,at:data.start,amount:750000,payment:null},
        {receipt:paidAward,at:data.start,amount:180000,payment}]}:
      {basis:"global",tour:mode==="absent"||flight?other:tour,event,receipt:proof,closed:data.start,overlay:50000,due:750000}
    ]}});
    fireEvent.click(screen.getByText("Xem payout theo giải"));
    await screen.findByText(mode==="wrongArtifact"?"Chưa xác minh được nguồn payout của bản này.":"Còn phải trả · 750.000 ₫");
    if(flight||["match","partial","ordinary","individual","absent","wrongArtifact"].includes(mode)){
      if(mode==="wrongArtifact")expect(check.queryByRole("region",{name:linked})).toBeNull();
      else {
        const section=check.getByRole("region",{name:linked});
        const cutoff=within(section).getByText(/Nghĩa vụ ghi nhận lúc/);
        expect(cutoff.querySelector("time")?.dateTime).toBe(data.generatedAt);
        expect(cutoff.textContent).toContain("07:00:00");
        expect(cutoff.textContent).toContain("Asia/Ho_Chi_Minh");
        expect(section.textContent).toContain(tour);
        expect(section.textContent).not.toContain(extra);
        expect(section.textContent).toContain("2 đăng ký · Rake 24.000 ₫ · Dịch vụ 10.000 ₫");
        if(mode==="flight"){
          expect(section.textContent).toContain("Vòng loại · "+tour);
          expect(section.textContent).toContain("Chung kết · "+other);
          expect(section.textContent).toContain(proof);
          expect(section.textContent).toContain("Bù quỹ toàn sự kiện · 50.000 ₫");
        }else if(mode==="wrongFinal"||mode==="wrongEvent"){
          expect(section.textContent).not.toContain(proof);
          expect(section.textContent).not.toContain("750.000");
        }else if(mode==="absent"){
          expect(section.textContent).toContain("Chưa có chứng từ payout cùng mã giải");
          expect(section.textContent).not.toContain("750.000");
          expect(section.textContent).not.toContain(proof);
        }else{
          expect(section.textContent).toContain("750.000 ₫");
          expect(section.textContent).toContain(mode==="individual"?event:proof);
          if(mode==="individual"){
            expect(section.textContent).toContain("Chỉ gồm thưởng cá nhân đã chốt");
            const details=within(section).getByText("Xem 2 biên nhận thưởng").closest("details")!;
            const awards=within(details).getAllByRole("listitem",{hidden:true});
            expect(awards).toHaveLength(2);
            expect(awards[0].textContent).toContain(proof);
            expect(awards[0].textContent).toContain("Chưa chi");
            expect(awards[1].textContent).toContain(paidAward);
            expect(awards[1].textContent).toContain("180.000 ₫");
            expect(awards[1].textContent).toContain(payment);
          }
          if(mode==="match"||mode==="partial"){
            expect(section.textContent).toContain("Sự kiện · "+event);
            expect(section.textContent).toContain("Bù quỹ toàn sự kiện · 50.000 ₫");
            expect(section.textContent).toContain("06:00:00");
            expect(section.textContent).toContain("Asia/Ho_Chi_Minh");
            expect(within(section).getByText(/Khoản bù chưa phân bổ/).querySelector("time")?.dateTime).toBe(data.start);
          }
          else expect(section.textContent).not.toContain("Bù quỹ toàn sự kiện");
        }
      }
      check.getByText("Đã khớp "+(mode==="partial"?"2/3":"2/2")+" đăng ký · 1 khách · 1 đăng ký lại");
      check.getByText("Phí của nhóm đã khớp · Rake 24.000 ₫ · Dịch vụ 10.000 ₫");
      for(const key of [...first.fees.receipts,...again.fees.receipts])check.getByText("Chứng từ thu · "+key);
      if(mode==="partial")check.getByText("Chưa có giải trong nhóm phí của ngày · "+extra);
      if(mode==="match"){
        rpc.mockResolvedValueOnce({error:{code:"unavailable"}});
        fireEvent.click(screen.getByText("Xem payout theo giải"));
        await screen.findByText("Chưa xác minh được nguồn payout của bản này.");
        expect(check.queryByRole("region",{name:linked})).toBeNull();
        check.getByText("Phí của nhóm đã khớp · Rake 24.000 ₫ · Dịch vụ 10.000 ₫");
      }
      expect(check.queryByText(new RegExp(prior.id+"|"+manual.id))).toBeNull();
    }else{
      expect(check.queryByRole("region",{name:linked})).toBeNull();
      expect(check.queryByText(/Phí của nhóm đã khớp/)).toBeNull();
      check.getByText(/Chưa tổng hợp phí/);
    }
  });

it.each(["complete","partial","manual","wrongTour"])("daily bot fees across tournaments · %s",async mode=>{
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,registrations:2,
    attendance:2,entries:2,staffCount:0,rakeAmount:48000,fnbAmount:null,
    snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:20000}}} />);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
  const t1=crypto.randomUUID(),t2=crypto.randomUUID();
  const row=(tour:string,present=false)=>({id:crypto.randomUUID(),tour,
    entries:present?[{id:crypto.randomUUID(),present}]:[],fees:{rake:12000,service:5000,receipts:[crypto.randomUUID()]}});
  const a=row(t1,true),b=row(t2),c=row(t2),manual=row(t1,true);
  const finance=(tour:string,ids:string[])=>({tour,buys:2,waiting:0,refunds:0,unavailable:0,
    rake:24000,service:10000,originReview:0,bot:{ids,rake:ids.length*12000,service:ids.length*5000}});
  rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[[a,b],[c,manual]],food:null,staff:[],
    finance:[finance(t1,mode==="manual"?[]:[mode==="wrongTour"?b.id:a.id]),
      mode==="partial"?{...finance(t2,[]),originReview:1,bot:null}:finance(t2,mode==="manual"?[]:[b.id,c.id])]}});
  fireEvent.click(open);
  if(mode==="wrongTour") await screen.findByText("Chưa đối chiếu được chứng từ vận hành của bản này.");
  else if(mode==="partial") await screen.findByText("Chưa công bố tổng phí qua bot · 1/2 giải cần đối chiếu.");
  else if(mode==="manual") await screen.findByText("Không có đăng ký qua bot trong nhóm phí đã đối chiếu của ngày.");
  else {
    const cohort=within(await screen.findByRole("region",{name:"Phí qua bot theo ngày bắt đầu giải"}));
    expect(cohort.getByText("2 khách · 3 đăng ký · 1 khách đã đến")).toBeTruthy();
    expect(cohort.getByText("Rake tạm tính 36.000 ₫ · Phí dịch vụ 15.000 ₫")).toBeTruthy();
    for(const x of [a,b,c]) expect(cohort.getByText("Mã đăng ký · "+x.id)).toBeTruthy();
    expect(cohort.queryByText("Mã đăng ký · "+manual.id)).toBeNull();
  }
  if(mode!=="complete") expect(screen.queryByText(/Rake tạm tính/)).toBeNull();
});

it.each(["ok","waiting","origin","double","manual","wrongSum","unknown","different","missingMap"])("compares finance with operating fees · %s",async mode=>{
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,registrations:1,
    attendance:0,entries:0,staffCount:0,rakeAmount:24000,fnbAmount:null,
    snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:10000}}} />);
  const tour=crypto.randomUUID();
  const row=()=>({id:crypto.randomUUID(),tour,entries:[],fees:{rake:12000,service:5000,receipts:[crypto.randomUUID()]}});
  const first=row(),second=row(),waiting=mode==="waiting";
  const daily=mode==="different"?id:first.id;
  rpc.mockResolvedValueOnce({data:{...data,crmSource,registrations:{...data.registrations,created:[daily],bot:[daily],
    botTours:mode==="missingMap"?{}:{[daily]:tour}}}});
  load();
  const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
  rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[[first,second]],food:null,staff:[],
    finance:[{tour,buys:waiting?3:2,waiting:waiting?1:0,refunds:1,unavailable:0,rake:waiting?36000:24000,
      service:waiting?15000:10000,originReview:mode==="origin"?1:0,
      bot:waiting||mode==="origin"?null:{ids:mode==="double"?[first.id,first.id]:mode==="manual"?[]:
        [mode==="unknown"?id:first.id],rake:mode==="manual"?0:mode==="wrongSum"?24000:12000,service:mode==="manual"?0:5000}}]}});
  fireEvent.click(open);
  if(["ok","different","missingMap"].includes(mode)) {
    await screen.findByText("Bot tạo 1 đăng ký · Rake 12.000 ₫ · Phí dịch vụ 5.000 ₫");
    if(mode==="ok") expect(screen.getByText("Trùng mã với đơn bot trong ngày · 1/1")).toBeTruthy();
    if(mode==="missingMap") expect(screen.queryByText(/Trùng mã với đơn bot/)).toBeNull();
    if(mode==="different") {
      expect(screen.getByText("Trùng mã với đơn bot trong ngày · 0/1")).toBeTruthy();
      expect(screen.getByText("Chỉ có trong nhóm phí · "+first.id)).toBeTruthy();
      expect(screen.getByText("Chỉ có trong nhóm đơn ngày · "+id)).toBeTruthy();
    }
  }
  else if(mode==="manual") await screen.findByText("Không có đăng ký do bot tạo trong nhóm đã khớp.");
  else if(waiting) await screen.findByText(/1 lượt đã thu đang chờ ghế/);
  else if(mode==="origin") await screen.findByText(/1 đăng ký cần kiểm tra xác nhận/);
  else await screen.findByText("Chưa đối chiếu được chứng từ vận hành của bản này.");
  if(!["ok","different","missingMap"].includes(mode)) expect(screen.queryByText(/Bot tạo 1 đăng ký/)).toBeNull();
});
it.each(["ok","missing","repeat","entry","receipt","shift","food","wrong","denied"])("verifies operating receipts · %s",async mode=>{
  const missing=mode==="missing";
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
    registrations:1,attendance:1,entries:2,staffCount:1,rakeAmount:missing?null:24000,fnbAmount:-25000,
    snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:missing?null:10000}}} />);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
  const tour=crypto.randomUUID(),movement=crypto.randomUUID(),entry=crypto.randomUUID(),shift=crypto.randomUUID();
  const row={id,tour,entries:[{id:entry,present:true}],fees:missing?null:{rake:12000,service:5000,receipts:[movement]}};
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:{
    artifact:mode==="wrong"?crypto.randomUUID():digest.digestId,
    guests:[[row,{...row,id:mode==="repeat"?id:crypto.randomUUID(),entries:[{id:mode==="entry"?entry:crypto.randomUUID(),present:false}],
      fees:missing?null:{rake:12000,service:5000,receipts:[mode==="receipt"?movement:crypto.randomUUID()]}}]],
    staff:[{role:"dealer",shifts:mode==="shift"?[shift,shift]:[shift]}],
    food:[{id:crypto.randomUUID(),paid:45000,cancelled:0},{id:crypto.randomUUID(),paid:0,cancelled:mode==="food"?60000:70000}],
  }});
  fireEvent.click(open);
  if(mode==="ok"||missing){
    await screen.findByText("1 khách đăng ký · 1 khách đã đến · 2 lượt");
    expect(screen.getByText("F&B sau hủy · -25.000 ₫")).toBeTruthy();
    expect(screen.getByText(missing?"Chưa xác minh đủ phí đăng ký.":"Bút toán · "+movement)).toBeTruthy();
  } else if(mode==="denied") await waitFor(()=>expect(screen.queryByText("Xem đăng ký, chấm công và F&B")).toBeNull());
  else await screen.findByText("Chưa đối chiếu được chứng từ vận hành của bản này.");
});
it.each(["ok","paid","missing","wrong","duplicate","noReceipt","paidDue","range","denied"])("checks payroll sources · %s",async mode=>{
  const total=mode==="paid"?0:450000;
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
    provisionalPayrollAmount:total,snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt}}} />);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  const open=await screen.findByText("Xem lương dealer theo kỳ");
  const period={id,from:"2026-11-01",to:mode==="range"?"2026-10-31":"2026-11-30",
    receipt:mode==="noReceipt"?null:crypto.randomUUID(),due:mode==="duplicate"?225000:total,
    status:mode==="paid"||mode==="paidDue"?"paid":"payment_prepared"};
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:mode==="missing"?null:{
    artifact:mode==="wrong"?crypto.randomUUID():digest.digestId,total,rows:mode==="duplicate"?[period,period]:[period]}});
  fireEvent.click(open);
  if(mode==="ok"||mode==="paid"){
    await screen.findByText("Lương dealer chờ chi · "+(total?"450.000":"0")+" ₫");
    expect(screen.getByText("Chứng từ thanh toán · "+period.receipt)).toBeTruthy();
  } else if(mode==="denied") await waitFor(()=>expect(screen.queryByText("Xem lương dealer theo kỳ")).toBeNull());
  else await screen.findByText("Chưa xác minh được nguồn lương của bản này.");
});
it.each([
  ["2026-12-01T05:59:59.999999+07:00","Chốt trước ngày nghiệp vụ"],
  [data.start,"Chốt trong ngày nghiệp vụ"],
  ["2026-12-01T22:59:59.999999Z","Chốt trong ngày nghiệp vụ"],
  [data.endExclusive,"Chốt sau ngày nghiệp vụ"],
  ["2026-12-02T00:00:00.000000Z","Chốt sau ngày nghiệp vụ"],
  ["2026-12-02T00:00:00.000001Z","Chưa xác minh được nguồn payout của bản này."],
])("classifies overlay receipt %s",async(closed,label)=>{
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,
    outstandingPayoutAmount:0,snapshot:{...digest.snapshot!,revision:1}}}/>);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  const open=await screen.findByText("Xem payout theo giải");
  rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,total:0,rows:[
    {basis:"global",tour:id,event:crypto.randomUUID(),receipt:crypto.randomUUID(),closed,overlay:50000,due:0},
  ]}});
  fireEvent.click(open);
  await screen.findByText(label);
  if(label.startsWith("Chốt")) expect(screen.getByText("Bù quỹ ghi nhận khi chốt · 50.000 ₫")).toBeTruthy();
  else expect(screen.queryByText(/50.000 ₫/)).toBeNull();
});
it.each(["start","endExclusive"])("blocks sources if payout window differs at %s",async field=>{
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,
    snapshot:{...digest.snapshot!,revision:1,[field]:data.generatedAt}}}/>);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  await screen.findByText("Khác khoảng thời gian nghiệp vụ");
  expect(screen.queryByText("Xem payout theo giải")).toBeNull();
  expect(screen.queryByText("Xem đăng ký, chấm công và F&B")).toBeNull();
});
it.each(["ok","paid","repeat","future","wrongTotal","sameEvent"])("checks individual award receipts · %s",async mode=>{
  const event=crypto.randomUUID(),receipt=crypto.randomUUID(),payment=crypto.randomUUID();
  const award={receipt,amount:250000,at:mode==="future"?"2027-01-01T00:00:00Z":data.start,payment:mode==="paid"?payment:null};
  const due=mode==="paid"?0:mode==="repeat"?500000:mode==="wrongTotal"?200000:250000;
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
    outstandingPayoutAmount:400000+due,snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt}}} />);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  const open=await screen.findByText("Xem payout theo giải");
  rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,total:400000+due,rows:[
    {basis:"individual",tour:id,event,due,awards:mode==="repeat"?[award,award]:[award]},
    {basis:"global",tour:crypto.randomUUID(),event:mode==="sameEvent"?event:crypto.randomUUID(),
      receipt:crypto.randomUUID(),closed:data.start,overlay:0,due:400000},
  ]}});
  fireEvent.click(open);
  if(mode==="ok"||mode==="paid"){
    await screen.findByText("Chốt cá nhân · "+receipt);
    expect(screen.getByText("Có giải mới chốt thưởng từng người. Tổng này chưa gồm các hạng chưa chốt.")).toBeTruthy();
    expect(screen.getByText("Thưởng cá nhân còn phải trả · "+(mode==="paid"?"0":"250.000")+" ₫")).toBeTruthy();
    expect(!!screen.queryByText("Chứng từ đã chi · "+payment)).toBe(mode==="paid");
  } else await screen.findByText("Chưa xác minh được nguồn payout của bản này.");
});

it.each(["ok","wrongArtifact","sum","duplicate","future","denied"] )("checks payout sources · %s",async mode=>{
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
    outstandingPayoutAmount:1150000,snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt}}} />);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  const open=await screen.findByText("Xem payout theo giải");
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:{
    artifact:mode==="wrongArtifact"?crypto.randomUUID():digest.digestId,total:1150000,rows:[
      {basis:"ordinary",tour:id,run:crypto.randomUUID(),due:400000},
      {basis:"global",tour:mode==="duplicate"?id:crypto.randomUUID(),event:crypto.randomUUID(),receipt:crypto.randomUUID(),
        closed:mode==="future"?"2027-01-01T00:00:00Z":data.start,overlay:50000,due:mode==="sum"?800000:750000},
    ]}});
  fireEvent.click(open);
  if(mode==="ok"){
    await screen.findByText("Còn phải trả · 1.150.000 ₫");
    expect(screen.getByText("Bù quỹ ghi nhận khi chốt · 50.000 ₫")).toBeTruthy();
  } else if(mode==="denied") await waitFor(()=>expect(screen.queryByText("Xem payout theo giải")).toBeNull());
  else await screen.findByText("Chưa xác minh được nguồn payout của bản này.");
});
it.each([{club:id},{revision:2},{day:"2026-12-02"},{readAt:data.start}])("refuses mismatched CRM source %o", async change => {
  render(panel(digest.clubId));
  rpc.mockResolvedValueOnce({data:{...data,crmSource:{...crmSource,...change}}});
  load();
  expect(await screen.findByText(/Chưa xác minh được số liệu/)).toBeTruthy();
});
it.each([
  [1,"2026-12-02T00:00:00Z","FRESH","Cùng kỳ và thời điểm đọc"],
  [1,"2026-12-02T00:00:00.000001Z","FRESH","Khác thời điểm dữ liệu"],
  [1,"2026-12-02T00:00:00Z","PARTIAL","Digest V2 thiếu một phần dữ liệu"],
  [2,"2026-12-02T00:00:00Z","FRESH","CRM và Digest V2 khác phiên bản"],
  [2,"2026-12-02T00:00:00Z","PARTIAL","CRM và Digest V2 khác phiên bản"],
] as const)("compares CRM to V2 revision %i at %s %s",async (revision,asOf,freshnessState,label)=>{
  render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
    generatedAt:"2026-12-02T00:05:00Z",freshnessState,snapshot:{...digest.snapshot!,revision,asOf}}} />);
  rpc.mockResolvedValueOnce({data:{...data,crmSource}});
  load();
  expect(await screen.findByText(label)).toBeTruthy();
  expect(screen.getByText(digest.digestId)).toBeTruthy();
});
it.each([
  {start:"2026-12-01T05:59:59+07:00"},
  {endExclusive:"2026-12-03T06:00:00+07:00"},
  {timezone:"Asia/Tokyo"},
  {timezone:"Invalid/Zone"},
  {generatedAt:"2026-12-02T06:59:59+07:00"},
])("rejects mismatched club hours or early generation %o", async changes => {
  render(panel());
  rpc.mockResolvedValueOnce({data:{...data,...changes}});
  load();
  expect(await screen.findByText(/Chưa xác minh được số liệu/)).toBeTruthy();
  expect(screen.queryByText("1 giờ 1 phút")).toBeNull();
});

it("requires a date and explicit snapshot request, shows sources and drops old data on scope change", async () => {
  const view = render(panel("a", null));
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(panel());
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data });
  load();
  const age = await screen.findByText("1 giờ 1 phút");
  expect(age.parentElement?.textContent).toContain("Chờ nhận phiếu lâu nhất lúc 06:00 · 1 giờ 1 phút");
  expect(screen.getByText("Chưa có dữ liệu hủy phòng và xe")).toBeTruthy();
  expect(screen.getByText("Chưa có dữ liệu đóng do đổi liên kết")).toBeTruthy();
  expect(screen.getByText("Chưa có điểm hài lòng")).toBeTruthy();
  expect(rpc).toHaveBeenCalledWith("assistant_owner_support", {
    p_club: "a",
    p_day: day,
  });
  expect(screen.getByText("Tin trả lời từ kho tri thức")).toBeTruthy();
  expect(screen.getAllByText("882:1",{selector:"li"})).toHaveLength(2);
  expect(screen.getAllByText(id)).toHaveLength(2);
  expect(screen.getByText(id,{selector:"li"})).toBeTruthy();
  view.rerender(panel("b"));
  expect(screen.queryByText(id)).toBeNull();
});
it("ignores delayed results and rejects inconsistent totals or unavailable reports", async () => {
  let finish: (r: unknown) => void;
  rpc.mockReturnValueOnce(new Promise((resolve) => finish = resolve));
  const view = render(panel());
  load();
  view.rerender(panel("b"));
  await act(async () => finish({ data }));
  expect(screen.queryByText(id)).toBeNull();
  for (
    const response of [
      {
        data: { ...data, registrations: { ...data.registrations, bot: [id] } },
      },
      { data: { ...data, closedForRelink: [id] } },
      { data: { ...data, bookings: { rooms: { [id]: 2 }, rides: [id], review: [], journeys: { [id]: id } } } },
      { data: { ...data, food: { created: [], paid: [id], shipped: [], cancelled: [] } } },
      { data: { ...data, waiting: 0 } },
      {
        data: { ...data, day: "2026-11-30" },
      },
      { error: { code: "22023" } },
    ]
  ) {
    rpc.mockResolvedValueOnce(response);
    load();
    await screen.findByRole("alert");
    expect(screen.queryByText(id)).toBeNull();
  }
});
it("reads opt-in before changing it and clears it on club switch", async () => {
  vi.stubEnv("VITE_ASSISTANT_DAILY", "true");
  try {
    rpc.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({
      data: true,
    });
    const view = render(panel());
    fireEvent.click(screen.getByText("Quản lý lịch tự động"));
    fireEvent.click(await screen.findByText("Bật tạo báo cáo hằng ngày"));
    await screen.findByText("Tắt tạo báo cáo hằng ngày");
    expect(rpc).toHaveBeenLastCalledWith("assistant_daily_schedule", {
      p_club: "a",
      p_enabled: true,
    });
    view.rerender(panel("b"));
    expect(screen.queryByText("Tắt tạo báo cáo hằng ngày")).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
it("separates room orders and nights and shows journey evidence", async () => {
  const ref = "22222222-2222-4222-8222-222222222222";
  render(panel());
  rpc.mockResolvedValueOnce({data: {...data, bookings: {
    rooms: {[id]: 2}, rides: [], review: [], journeys: {[id]: ref},
  }}});
  load();
  await screen.findByText(/2 đêm phòng đã đặt/);
  expect(screen.getByText("Đơn phòng đã đặt").textContent).toContain("1");
  expect(screen.getByText(new RegExp(ref))).toBeTruthy();
});
it.each(["open","closed","none","legacy"])("distinguishes ride review from journey support · %s", async state => {
  const ticket = "22222222-2222-4222-8222-222222222222";
  render(panel());
  rpc.mockResolvedValueOnce({data:{...data,bookings:{
    rooms:{}, rides:[], review:[id], journeys:{[id]:id},
    reviewEvidence:state==="legacy" ? undefined : {[id]:{kind:"ride",tickets:state==="none"?{}:{[ticket]:state}}},
  }}});
  load();
  fireEvent.click(await screen.findByText("Đơn cần kiểm tra khi xác nhận"));
  if (state==="legacy") expect(screen.queryByText(/Phiếu hỗ trợ hành trình/)).toBeNull();
  else {
    expect(screen.getByText(/Xe chưa được xác nhận khi đặt/)).toBeTruthy();
    if(state==="none") expect(screen.getByText(/Chưa ghi nhận phiếu hỗ trợ hành trình/)).toBeTruthy();
    else expect(screen.getByText("Phiếu hỗ trợ hành trình · " + (state==="closed"?"Đã đóng":"Đang mở") + " · " + ticket)).toBeTruthy();
  }
});
it("counts each journey once and keeps missing support evidence separate", async () => {
  const [a,b,c,d,e,j,k,l,m,t,u]=Array.from({length:11},()=>crypto.randomUUID());
  const tickets={ [t]:"closed", [u]:"open" };
  render(panel());
  rpc.mockResolvedValueOnce({data:{...data,bookings:{
    rooms:{},rides:[],review:[a,b,c,d,e],journeys:{[a]:j,[b]:j,[c]:k,[d]:l,[e]:m},
    reviewEvidence:{[a]:{kind:"room",tickets},[b]:{kind:"ride",tickets},
      [c]:{kind:"ride",tickets:{}},[d]:{kind:"room",tickets:{[id]:"closed"}}},
  }}});
  load();
  await screen.findByText("4 hành trình có đơn cần kiểm tra");
  for (const label of ["Còn phiếu mở","Đã đóng hết phiếu","Chưa có phiếu","Thiếu dữ liệu"]) {
    expect(screen.getByText(label + " · 1")).toBeTruthy();
  }
});
it("links one bot order to both paid and cancelled milestones", async () => {
  const foodId = "33333333-3333-4333-8333-333333333333";
  render(panel());
  rpc.mockResolvedValueOnce({data: {...data, food: {
    created: [foodId], paid: [foodId], shipped: [], cancelled: [foodId],
  }}});
  load();
  await screen.findByText("Đơn F&B do bot tạo");
  expect(screen.getAllByText(foodId)).toHaveLength(3);
  expect(screen.getByText("Đã giao món").textContent).toContain("0");
});
it("traces a relink closure without changing customer feedback", async () => {
  const ticket = "22222222-2222-4222-8222-222222222222";
  render(panel());
  rpc.mockResolvedValueOnce({data: {...data, closed: 1,
    sources: {...data.sources, closed: [ticket]}, closedForRelink: [ticket],
  }});
  load();
  const row = await screen.findByText("Trong đó, đóng do đổi liên kết");
  expect(row.textContent).toContain("1");
  expect(screen.getAllByText(ticket)).toHaveLength(2);
  expect(screen.getByText(/Đã giải quyết · 0/)).toBeTruthy();
});

it("reconciles cancellation sources, released nights and outstanding requests", async () => {
  const order = crypto.randomUUID(), ride = crypto.randomUUID(), journey = crypto.randomUUID();
  const cancellations = {
    counts: {opening:1, received:1, approved:1, declined:0, pending:1, nights:2, rides:0},
    orders: {
      [order]: {journey, carried:true, outcome:"CANCELLED", kind:"room", units:2},
      [ride]: {journey, carried:false, outcome:"REQUESTED", kind:"ride", units:1},
    },
  };
  const view=render(panel());
  rpc.mockResolvedValueOnce({data:{...data,cancellations}});
  load();
  await screen.findByText("Đêm phòng trả vào tồn");
  expect(screen.getByText("Đêm phòng trả vào tồn").textContent).toContain("2");
  expect(screen.getByText("Còn chờ lúc 06:00").textContent).toContain("1");
  expect(screen.getAllByText(new RegExp(order))).toHaveLength(3);
  expect(screen.getAllByText(new RegExp(ride))).toHaveLength(2);
  view.rerender(panel('b'));
  rpc.mockResolvedValueOnce({data:{...data,cancellations:{
    ...cancellations, counts:{...cancellations.counts,nights:1},
  }}});
  load();
  await screen.findByRole("alert");
  expect(screen.queryByText("Đêm phòng trả vào tồn")).toBeNull();
});
it("keeps an unrated answer separate from confirmed resolutions", async () => {
  rpc.mockResolvedValueOnce({data:{...data,quality:{vi:{
    answers:1,offers:0,clarifications:0,resolved:0,unresolved:0,
    medianMs:800,timed:1,events:["882:1"],
  }}}});
  render(panel());
  load();
  await screen.findByText("Chất lượng theo ngôn ngữ");
  expect(screen.getByText(/Chưa xác nhận · 1/)).toBeTruthy();
  expect(screen.getByText(/800 ms/)).toBeTruthy();
});
it("counts shared sources once and flags unlinked votes from earlier replies",async()=>{
  const row={article_id:"airport",revision:2,locale:"vi",topic:"transport",events:["882:8"]};
  rpc.mockResolvedValueOnce({data:{...data,feedback:{...data.feedback,unresolved:["882:8","882:9"]},
    faqReview:[row,{...row,article_id:"shuttle"}]}});
  render(panel());
  load();
  await screen.findByText(/airport · Bản 2/);
  expect(screen.getByText(/Phản hồi chưa truy được bài · 1/)).toBeTruthy();
});
it("rejects review evidence not linked to negative feedback",async()=>{
  rpc.mockResolvedValueOnce({data:{...data,faqReview:[
    {article_id:"airport",revision:2,locale:"vi",topic:"transport",events:["882:1"]},
  ]}});
  render(panel());
  load();
  await screen.findByRole("alert");
});
it("recovers an immutable human verdict without replaying a lost response",async()=>{
  const answer={event:"882:1",club:"a",locale:"vi",articles:[{id:"hours",version:1,answer:"Fixture hours"}]};
  rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:{...answer,verdict:null,reviewedAt:null}})
    .mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:{...answer,verdict:"incorrect",reviewedAt:data.generatedAt}});
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
  try {
    render(panel());
    load();
    fireEvent.change(await screen.findByRole("combobox",{name:/Kiểm tra nội dung nguồn/}),{target:{value:"882:1"}});
    await screen.findByText("Fixture hours");
    fireEvent.click(screen.getByText("Sai thông tin"));
    fireEvent.click(await screen.findByText("Tải lại kết luận"));
    await screen.findByText(/Kết luận đã lưu/);
    expect(rpc).toHaveBeenLastCalledWith("assistant_review_answer",{p_club:"a",p_event:"882:1",p_verdict:null});
    expect(screen.queryByText("Thiếu thông tin")).toBeNull();
  } finally {confirm.mockRestore();}
});
it.each(["valid","duplicate","wrong","legacy"])("multi-source evidence %s",async variant=>{
 const refs=[{id:"svc-room",version:1},{id:variant==="duplicate"?"svc-room":"svc-menu",version:2}];
 rpc.mockResolvedValueOnce({data:{...data,verifiedCases:{[id]:"882:1"},feedback:{...data.feedback,resolved:["882:1"]},
   verifiedSources:variant==="legacy"?undefined:{[variant==="wrong"?"882:2":"882:1"]:refs}}});
 render(panel()); load();
 if(variant==="wrong"||variant==="duplicate"){await screen.findByRole("alert");return;}
 await screen.findByText(/đủ điều kiện đo · 1/);
 if(variant==="legacy") expect(screen.getByText(/Chỉ tính câu trả lời có một nguồn/)).toBeTruthy();
 else expect(screen.getByText(/svc-room v1 · svc-menu v2/)).toBeTruthy();
});
it("links verified case IDs to positive customer confirmations only",async()=>{
 const event="882:1";
 rpc.mockResolvedValueOnce({data:{...data,verifiedCases:{[id]:event},feedback:{...data.feedback,resolved:[event]}}})
 .mockResolvedValueOnce({data:{...data,verifiedCases:{[id]:event}}});
 const view=render(panel());
 load();
 await screen.findByText(/đủ điều kiện đo · 1/);
 expect(screen.getByText(/Phiếu AI đủ điều kiện và phiếu nhân viên/)).toBeTruthy();
 view.rerender(panel("b"));
 load();
 await screen.findByRole("alert");
});
it("distinguishes answered, confirmed and rated invitations",async()=>{
 rpc.mockResolvedValueOnce({data:{...data,invitations:{sent:["882:1","882:2","882:3"],
  confirmed:["882:1"],unresolved:["882:2"],rated:["882:1"],unknown:["882:4"]}}});
 render(panel());
 load();
 await screen.findByText(/Xác nhận đã giải quyết · 1\/3/);
 expect(screen.getByText(/Trả lời câu hỏi giải quyết · 2\/3/)).toBeTruthy();
 expect(screen.getByText(/Đã chấm sao · 1\/3/)).toBeTruthy();
});
it("shows measured coverage and rejects an unsupported first response",async()=>{
 const timing={take:0,reply:null,close:null,cases:[{id,opened:true,closed:false,take_id:"1",
  request_id:null,take_seconds:0,reply_seconds:null,close_seconds:null}]};
 const item={...data,opened:1,sources:{...data.sources,opened:[id]},timing};
 rpc.mockResolvedValueOnce({data:item}).mockResolvedValueOnce({data:{...item,timing:{...timing,reply:0}}});
 const view=render(panel());
 load();
 await screen.findByText(/nhân viên nhận phiếu · 0 giây · 1\/1/);
 expect(screen.getByText(/phản hồi đầu có biên nhận · Chưa có dữ liệu · 0\/1/)).toBeTruthy();
 view.rerender(panel("b"));
 load();
 await screen.findByRole("alert");
});
it("shows live overdue and unknown separately and clears on club switch",async()=>{
 const late={id,dept:"cashier",revision:1,zone:data.timezone,opened_at:data.start,due:data.endExclusive,overdue:true};
 rpc.mockResolvedValueOnce({data:{club:"a",asOf:data.generatedAt,pending:[late,
 {...late,id:crypto.randomUUID(),due:null,overdue:null,revision:null,zone:null}]}});
 const view=render(panel());
 fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
 await screen.findByText(/Quá hạn · 1 .*Chưa xác định hạn · 1/);
 expect(screen.getByText(/Thu ngân · 1 quá hạn · 2 đang chờ/)).toBeTruthy();
 view.rerender(panel("b"));
 expect(screen.queryByText(/Thu ngân · 1 quá hạn/)).toBeNull();
});

it("requires a reason and preserves read-only history after correction", async () => {
  rpc.mockResolvedValueOnce({data});
  render(panel());
  load();
  fireEvent.click(await screen.findByText("Điều chỉnh báo cáo CSKH"));
  const confirm = screen.getByText("Xác nhận tạo bản 2") as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Lý do điều chỉnh"), {target:{value:"late_event"}});
  rpc.mockResolvedValueOnce({data:{
    club:"a", period:"month", from:day, until:day, sources:[{day, revision:1}],
    metrics:{contacts:1,answers:2,verified:0,opened:0,closed:0,backlog:0,registrations:0,rooms:0,rides:0,meals:0},
  }});
  fireEvent.click(screen.getByText("Từ ngày đầu tháng"));
  await screen.findByText("Nguồn theo ngày");
  const revised = {...data,revision:2,correctionReason:"late_event"};
  rpc.mockResolvedValueOnce({data:revised});
  fireEvent.click(confirm);
  await screen.findByText("Lý do điều chỉnh · Dữ liệu đến muộn");
  expect(screen.queryByText("Nguồn theo ngày")).toBeNull();
  expect(rpc).toHaveBeenCalledWith("assistant_correct_support_day",{
    p_club:"a",p_day:day,p_expected:1,p_reason:"late_event",p_request:expect.any(String),
  });
  rpc.mockResolvedValueOnce({data});
  fireEvent.click(screen.getByText("Xem bản trước"));
  await screen.findByText(/Bản 1 · Lịch sử/);
  expect(screen.queryByText("Điều chỉnh báo cáo CSKH")).toBeNull();
  expect(rpc).toHaveBeenCalledWith("assistant_support_version",{p_club:"a",p_day:day,p_revision:1});
  rpc.mockResolvedValueOnce({data:revised});
  fireEvent.click(screen.getByText("Về bản mới nhất"));
  await screen.findByText("Điều chỉnh báo cáo CSKH");
});

it("separates Telegram posts, unique peers and receipts and rejects untraceable peers", async () => {
  const telegramReach = {privatePeers:["881:1"],privateReplies:["881:1","881:2"],channelPosts:[id]};
  const view = render(panel());
  rpc.mockResolvedValueOnce({data:{...data,telegramReach}});
  load();
  await screen.findByText("Tài khoản được bot trả lời riêng · 1");
  expect(screen.getByText("Tin trả lời riêng đã gửi · 2")).toBeTruthy();
  expect(screen.getByText("Bài tiếp thị đã đăng lên nhóm hoặc kênh · 1")).toBeTruthy();
  view.rerender(panel("b"));
  rpc.mockResolvedValueOnce({data:{...data,telegramReach:{...telegramReach,privatePeers:["881:3"]}}});
  load();
  await screen.findByText("Chưa xác minh được số liệu. Vui lòng thử lại.");
});

it.each(["ok","zero","legacy","wrongAttempt","shared","missing","extra","duplicate","empty"])(
  "links campaign responders to subsequent same-day bookings · %s",async mode=>{
    const second=crypto.randomUUID(),third=crypto.randomUUID(),firstOrder=crypto.randomUUID(),repeat=crypto.randomUUID();
    const privateCampaigns={accepted:[id,second,third],accounts:[id,second,third],responded:mode==="empty"?[]:[id,second]};
    const registrations={...data.registrations,created:[firstOrder,repeat],reentries:[repeat]};
    const pairs=mode==="zero"||mode==="empty"?[]:[
      {response:mode==="wrongAttempt"?third:id,orders:mode==="duplicate"?[firstOrder,firstOrder]:mode==="missing"?[third]:[firstOrder,repeat]},
      ...(mode==="shared"?[{response:second,orders:[firstOrder]}]:[]),
      ...(mode==="extra"?[{response:id,orders:[]}]:[]),
    ];
    render(panel());
    rpc.mockResolvedValueOnce({data:{...data,privateCampaigns,registrations,campaignRegistrations:mode==="legacy"?undefined:pairs}});
    load();
    const check=within(await screen.findByRole("region",{name:"Đăng ký sau phản hồi chiến dịch",hidden:true}));
    if(mode==="ok"){
      check.getByText("Có đăng ký sau phản hồi · 1/2 tài khoản · 50%");
      check.getByText("2 lượt đăng ký · 1 lần đầu · 1 đăng ký lại");
      check.getByText("Lượt gửi có phản hồi · "+id);
      check.getByText("Đăng ký lại · "+repeat);
      check.getByText("Đăng ký mới · "+firstOrder);
    }else if(mode==="zero")check.getByText("Có đăng ký sau phản hồi · 0/2 tài khoản · 0%");
    else if(mode==="empty")check.getByText("Không áp dụng vì chưa có tài khoản phản hồi.");
    else {
      check.getByText("Chưa đủ căn cứ ghép phản hồi với đăng ký.");
      expect(check.queryByText(/Có đăng ký sau phản hồi/)).toBeNull();
    }
  });

it("Telegram campaign shortcut separates repeated sends, accounts and matched registrations",async()=>{
  const [second,repeat,firstOrder,reentry]=Array.from({length:4},()=>crypto.randomUUID());
  const privateCampaigns={accepted:[id,second,repeat],accounts:[id,second],responded:[repeat]};
  const registrations={...data.registrations,created:[firstOrder,reentry],reentries:[reentry]};
  rpc.mockResolvedValueOnce({data:{...data,privateCampaigns,registrations,
    campaignRegistrations:[{response:repeat,orders:[firstOrder,reentry]}]}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="campaign"/>);
  const group=(await screen.findByText("Chiến dịch gửi riêng")).parentElement!;
  await waitFor(()=>expect(document.activeElement).toBe(group));
  expect(group.querySelectorAll("details[open]")).toHaveLength(4);
  expect(group.textContent).toContain("Có đăng ký sau phản hồi · 1/1 tài khoản · 100%");
  expect(group.textContent).toContain("2 lượt đăng ký · 1 lần đầu · 1 đăng ký lại");
  expect(Array.from(group.querySelectorAll(":scope > details li"),el=>el.textContent)).toEqual([id,second,repeat,id,second,repeat]);
});

it("counts campaign accounts across batches and rejects unmatched response references",async()=>{
  const next=crypto.randomUUID(), other=crypto.randomUUID();
  const privateCampaigns={accepted:[id,next,other],accounts:[id,other],responded:[next]};
  const view=render(panel());
  rpc.mockResolvedValueOnce({data:{...data,privateCampaigns}});
  load();
  await screen.findByText(/3 tin được Telegram xác nhận gửi · 2 tài khoản VinPoker/);
  expect(screen.getByText(/Phản hồi trực tiếp · 1 tài khoản · 50%/)).toBeTruthy();
  view.rerender(panel("b"));
  rpc.mockResolvedValueOnce({data:{...data,privateCampaigns:{...privateCampaigns,responded:[crypto.randomUUID()]}}});
  load();
  await screen.findByText("Chưa xác minh được số liệu. Vui lòng thử lại.");
});

it("shows explicit followup pairs without changing backlog",async()=>{
  const previous=crypto.randomUUID();
  render(panel());
  rpc.mockResolvedValueOnce({data:{...data,followups:{[id]:previous}}});
  load();
  await screen.findByText(/tiếp nối phiếu cũ trong ngày · 1 phiếu/);
  expect(screen.getByText("Phiếu mới "+id+" · Phiếu cũ "+previous)).toBeTruthy();
  expect(screen.getByText("1 phiếu còn tồn lúc 06:00")).toBeTruthy();
});

it("separates immature cohorts from no repeat and shows the source pair", async () => {
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, returns: {
    "7": [{ first: "entry:" + id, repeat: "food:" + id }],
    "30": [{ first: "entry:33333333-3333-4333-8333-333333333333", repeat: null }],
    "90": [],
  } } });
  load();
  await screen.findByText("7 ngày · 1/1 khách · 100%");
  expect(screen.getByText("30 ngày · 0/1 khách · 0%")).toBeTruthy();
  expect(screen.getByText("90 ngày · Chưa có khách đủ kỳ")).toBeTruthy();
  expect(screen.getByText("entry:" + id + " → food:" + id)).toBeTruthy();
});

const saleSource = {
  order: crypto.randomUUID(), payment: crypto.randomUUID(), cancel: crypto.randomUUID(),
  amount: 120000, sale: false,
};
const saleReport = { sales: 0, reversals: 120000, review: [], sources: [saleSource] };
it.each(["ok","wrongArtifact","swapped","missing","duplicate","refund","badNet","staffCost","review","old"])(
  "matches signed food margins to each origin · %s",async mode=>{
    const other=crypto.randomUUID(),counter=crypto.randomUUID();
    const bot={...saleReport,afterCancellations:-120000,priorPeriodReversals:120000};
    const staff={order:other,amount:50000,sale:true,payment:crypto.randomUUID(),cancel:null,
      ticket:crypto.randomUUID(),reply:crypto.randomUUID()};
    const assisted={sales:50000,reversals:0,afterCancellations:50000,priorPeriodReversals:0,sources:[staff],review:[]};
    const cost=(id:string,n:number)=>({id,sale:true,cancel:false,comp:false,cost:n,returned:0,lines:[crypto.randomUUID()]});
    const costs={artifact:digest.digestId,net:20000,compNet:0,rows:[
      {...cost(saleSource.order,30000),sale:false,cancel:true,returned:10000},cost(other,24000),cost(counter,6000)]};
    const margins={artifact:mode==="wrongArtifact"?crypto.randomUUID():digest.digestId,
      bot:{ids:mode==="swapped"?[other]:mode==="duplicate"?[saleSource.order,saleSource.order]:[saleSource.order],
        revenue:-120000,cost:mode==="refund"?10000:-10000,difference:mode==="badNet"?-120000:-110000},
      assisted:{ids:mode==="missing"?[]:[other],revenue:50000,cost:mode==="staffCost"?30000:24000,difference:26000}};
    render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
      registrations:0,attendance:0,entries:0,staffCount:0,rakeAmount:0,fnbAmount:-45000,
      snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:0}}} />);
    rpc.mockResolvedValueOnce({data:{...data,crmSource,foodSales:bot,assistedFoodSales:assisted,foodCosts:costs,
      foodMargins:mode==="old"?undefined:margins}});
    load();
    const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
    rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[],staff:[],food:[
      {id:saleSource.order,paid:0,cancelled:120000},{id:other,paid:mode==="review"?49000:50000,cancelled:0},
      {id:counter,paid:mode==="review"?26000:25000,cancelled:0}]}});
    fireEvent.click(open);
    const scope=within(await screen.findByRole("region",{name:"Chênh lệch F&B theo nguồn",hidden:true}));
    if(mode==="ok"){
      scope.getByText("Bot tạo · 1 đơn · Chênh lệch -110.000 ₫");
      scope.getByText("Nhân viên tạo có AI hỗ trợ · 1 đơn · Chênh lệch 26.000 ₫");
      scope.getByText("Thu sau hủy -120.000 ₫ · Giá vốn sau hoàn -10.000 ₫");
    }else{
      scope.getByText(/Chưa đủ căn cứ đối chiếu chênh lệch/);
      expect(scope.queryByText(/đơn · Chênh lệch/)).toBeNull();
    }
  });

it.each(["empty","gift","cancel","prior"])("day gift receipts · %s",mode=>{
  const artifact=crypto.randomUUID(), order=crypto.randomUUID(), line=crypto.randomUUID();
  const sale=mode!=="prior", cancel=mode==="cancel"||mode==="prior", returned=cancel?3000:0;
  const net=mode==="empty"?0:(sale?7000:0)-returned;
  const costs={artifact,net:0,compNet:net,rows:mode==="empty"?[]:[
    {id:order,comp:true,sale,cancel,cost:7000,returned,lines:[line]}]};
  const support={artifact,net,belowNet:0,rows:mode==="empty"?[]:[{id:order,kind:"comp",price:0,net}]};
  render(<FoodOriginCheck artifact={artifact} ledger={[]} costs={costs} support={support}
    value={undefined} assisted={undefined} margins={undefined} />);
  const scope=within(screen.getByRole("region",{name:"Món tặng và đơn bán dưới giá vốn"}));
  scope.getByText("Đơn tặng "+support.rows.length+" · Đơn bán dưới giá vốn 0");
  if(mode==="empty"){expect(scope.queryByText(/giá bán ban đầu/)).toBeNull();return;}
  scope.getByText(!sale?"Hủy đơn tặng kỳ trước":cancel?"Tặng và hủy trong ngày":"Tặng trong ngày");
  scope.getByText("Dòng hàng · "+line);
  scope.getByText("Giá bán 0 ₫ · Giá vốn trong ngày "+net.toLocaleString("vi-VN")+" ₫");
});

it.each(["legacy","same-day","full-return","below","exact","prior","wrong-total","wrong-artifact","duplicate","omit","extra","wrong-price","wrong-sign","unequal-reversal"])(
  "food support costs · %s",async mode=>{
    const counter=crypto.randomUUID(),gift=crypto.randomUUID(),artifact=digest.digestId;
    const empty={sales:0,reversals:0,review:[],afterCancellations:0,priorPeriodReversals:0,sources:[]};
    const prior=mode==="prior",cancel=prior||["same-day","full-return","unequal-reversal"].includes(mode);
    const paid=mode==="exact"?8000:mode==="extra"?9000:5000;
    const returned=cancel?(mode==="full-return"?8000:2000):0;
    const value=(prior?0:8000)-returned;
    const costs={artifact,net:value,compNet:7000,rows:[
      {id:counter,comp:false,sale:!prior,cancel,cost:8000,returned,lines:[crypto.randomUUID()]},
      {id:gift,comp:true,sale:true,cancel:false,cost:7000,returned:0,lines:[crypto.randomUUID()]}]};
    const comp={id:gift,price:0,net:7000,kind:"comp"};
    const sale={id:counter,price:mode==="wrong-price"?4999:paid,net:mode==="wrong-sign"?-value:value,kind:"below"};
    const rows=[comp,...(["exact","omit"].includes(mode)?[]:[sale]),...(mode==="duplicate"?[comp]:[])];
    const support={artifact:mode==="wrong-artifact"?crypto.randomUUID():artifact,rows,
      belowNet:mode==="exact"?0:value,net:mode==="wrong-total"?5:7000+(mode==="exact"?0:value)};
    const paidToday=prior?0:paid, reversed=cancel?(mode==="unequal-reversal"?4999:paid):0;
    render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
      registrations:0,attendance:0,entries:0,staffCount:0,rakeAmount:0,fnbAmount:paidToday-reversed,
      snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:0}}} />);
    rpc.mockResolvedValueOnce({data:{...data,crmSource,foodSales:empty,assistedFoodSales:empty,foodCosts:costs,
      foodSupport:mode==="legacy"?undefined:support}});
    load();
    const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
    rpc.mockResolvedValueOnce({data:{artifact,guests:[],staff:[],food:[{id:counter,paid:paidToday,cancelled:reversed}]}});
    fireEvent.click(open);
    const scope=within(await screen.findByRole("region",{name:"Giá vốn F&B",hidden:true}));
    scope.getByText("Giá vốn món tặng sau hoàn · 7.000 ₫");
    if(mode==="legacy"){expect(scope.queryByText(/Giá vốn món tặng và đơn bán dưới giá vốn/)).toBeNull();return;}
    if(["same-day","full-return","below","exact","prior"].includes(mode)){
      scope.getByText("Giá vốn món tặng và đơn bán dưới giá vốn · "+support.net.toLocaleString("vi-VN")+" ₫");
      scope.getByText(/Chỉ tính ở cấp ngày, không phân bổ vào giải/);
      scope.getByText("Đơn bán dưới giá vốn · "+support.belowNet.toLocaleString("vi-VN")+" ₫");
      const detail=within(scope.getByRole("region",{name:"Món tặng và đơn bán dưới giá vốn",hidden:true}));
      detail.getByText("Đơn tặng 1 · Đơn bán dưới giá vốn "+(mode==="exact"?0:1));
      detail.getByText("Dòng hàng · "+costs.rows[1].lines[0]);
      if(mode!=="exact"){
        const receipt=within(detail.getByText("Bán dưới giá vốn · "+counter).closest("li")!);
        receipt.getByText("Dòng hàng · "+costs.rows[0].lines[0]);
        receipt.getByText(prior?"Hủy đơn thu kỳ trước":cancel?"Thu và hủy trong ngày":"Thu trong ngày");
        receipt.getByText("Giá vốn ban đầu 8.000 ₫ · Hoàn trong ngày "+returned.toLocaleString("vi-VN")+" ₫");
        expect(receipt.queryByText("Dòng hàng · "+costs.rows[1].lines[0])).toBeNull();
      }else expect(detail.queryByText("Dòng hàng · "+costs.rows[0].lines[0])).toBeNull();
      if(mode!=="exact")scope.getByText("Bán dưới giá vốn · "+counter);
      else expect(scope.queryByText("Bán dưới giá vốn · "+counter)).toBeNull();
    }else{
      scope.getByText(/Chưa khớp chi phí món tặng và đơn bán dưới giá vốn/);
      expect(scope.queryByText(/Đơn tặng \d+ · Đơn bán dưới giá vốn/)).toBeNull();
      expect(scope.queryByText(/Giá vốn món tặng và đơn bán dưới giá vốn ·/)).toBeNull();
    }
  });

it.each(["ok","wrongArtifact","duplicate","sharedLine","missing","mismatch","excess","legacy","unverified","compOverlap"])(
  "checks frozen food costs against inventory and revenue · %s",async mode=>{
    const counter=crypto.randomUUID(),gift=crypto.randomUUID(),line=crypto.randomUUID();
    const bot={...saleReport,afterCancellations:-120000,priorPeriodReversals:120000};
    const empty={sales:0,reversals:0,review:[],afterCancellations:0,priorPeriodReversals:0,sources:[]};
    const prior={id:saleSource.order,comp:false,sale:false,cancel:true,cost:40000,returned:mode==="excess"?41000:10000,lines:[line]};
    const sale={id:counter,comp:false,sale:true,cancel:false,cost:8000,returned:0,lines:[mode==="sharedLine"?line:crypto.randomUUID()]};
    const comp={...sale,id:mode==="compOverlap"?counter:gift,comp:true,cost:7000,lines:[crypto.randomUUID()]};
    const costs={artifact:mode==="wrongArtifact"?crypto.randomUUID():digest.digestId,
      rows:[mode==="unverified"?{...prior,cost:null,returned:null,lines:[]}:prior,comp,...(mode==="missing"?[]:[sale]),...(mode==="duplicate"?[prior]:[])],
      net:mode==="mismatch"?0:-2000,compNet:7000};
    render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
      registrations:0,attendance:0,entries:0,staffCount:0,rakeAmount:0,fnbAmount:-95000,
      snapshot:{...digest.snapshot!,revision:1,asOf:data.generatedAt,serviceFee:0}}} />);
    rpc.mockResolvedValueOnce({data:{...data,crmSource,foodSales:bot,assistedFoodSales:empty,foodCosts:mode==="legacy"?undefined:costs}});
    load();
    const open=await screen.findByText("Xem đăng ký, chấm công và F&B");
    rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[],staff:[],food:[
      {id:saleSource.order,paid:0,cancelled:120000},{id:counter,paid:25000,cancelled:0}]}});
    fireEvent.click(open);
    const scope=within(await screen.findByRole("region",{name:"Giá vốn F&B",hidden:true}));
    if(mode==="ok"){
      scope.getByText("Giá vốn đơn bán sau hoàn · -2.000 ₫");
      scope.getByText("Giá vốn món tặng sau hoàn · 7.000 ₫");
      scope.getByText("Dòng hàng · "+line);
      scope.getByText("Đơn bot tạo · "+saleSource.order);
      scope.getByText("Ghi nhận 0 ₫ · Hoàn giá vốn 10.000 ₫");
    }else{
      scope.getByText(/Chưa đủ chứng từ giá vốn/);
      expect(scope.queryByText(/Giá vốn đơn bán sau hoàn/)).toBeNull();
    }
  });

it.each(["ok","moved","missing","duplicate","wrongPayment","unresolved","noReply","noSource","legacy","oldRevision"])(
  "matches F&B origin with the same operating revision · %s",async mode=>{
    const other=crypto.randomUUID(), counter=crypto.randomUUID();
    const staff={order:other,amount:50000,sale:true,payment:crypto.randomUUID(),cancel:crypto.randomUUID(),
      ticket:crypto.randomUUID(),reply:mode==="noReply"?undefined:crypto.randomUUID()};
    const bot={...saleReport,afterCancellations:-120000,priorPeriodReversals:120000};
    const assisted={sales:50000,reversals:50000,review:[],afterCancellations:0,priorPeriodReversals:0,
      sources:[{...staff,payment:mode==="duplicate"?saleSource.payment:staff.payment}]};
    render(<OwnerSupportDay club={digest.clubId} day={day} digest={{...digest,reportDate:day,
      registrations:0,attendance:0,entries:0,staffCount:0,rakeAmount:0,fnbAmount:-95000,
      snapshot:{...digest.snapshot!,revision:mode==="oldRevision"?2:1,asOf:data.generatedAt,serviceFee:0}}} />);
    rpc.mockResolvedValueOnce({data:{...data,crmSource,
      foodSales:mode==="unresolved"?{sales:null,reversals:null,sources:[],review:[saleSource.order]}:mode==="legacy"?saleReport:bot,
      assistedFoodSales:mode==="noSource"?undefined:assisted}});
    load();
    const morning=within(await screen.findByRole("navigation",{name:"Tóm tắt đầu ngày"}));
    if(mode==="ok"){
      fireEvent.click(morning.getByRole("button",{name:"Đơn bot tạo · -120.000 ₫"}));
      expect(screen.getByText("Thu kỳ trước · "+saleSource.payment).closest("details")?.open).toBe(true);
      fireEvent.click(morning.getByRole("button",{name:"Nhân viên tạo có AI hỗ trợ · 0 ₫"}));
      expect(screen.getByText("Phản hồi nhân viên · "+staff.reply).closest("details")?.open).toBe(true);
    }
    if(["duplicate","noReply","noSource","legacy","unresolved"].includes(mode))
      expect(morning.queryByText(/-120.000/)).toBeNull();
    if(mode==="oldRevision"){
      expect(screen.queryByText("Xem đăng ký, chấm công và F&B")).toBeNull();return;
    }
    const moved=mode==="moved";
    rpc.mockResolvedValueOnce({data:{artifact:digest.digestId,guests:[],staff:[],food:[
      {id:mode==="missing"?crypto.randomUUID():saleSource.order,paid:0,cancelled:moved?119999:120000},
      {id:other,paid:mode==="wrongPayment"?0:50000,cancelled:mode==="wrongPayment"?0:50000},
      {id:counter,paid:moved?24999:25000,cancelled:0},
    ]}});
    fireEvent.click(screen.getByText("Xem đăng ký, chấm công và F&B"));
    const origin=await screen.findByRole("region",{name:"Nguồn đơn F&B",hidden:true});
    expect(origin.closest("details")?.dataset.morning).toBe("finance");
    screen.getByText("Tổng F&B toàn CLB sau hủy · Đã khớp");
    const result=within(origin);
    if(mode==="ok"){
      expect(result.getByText("Khớp từng khoản thu và hủy · 2/2 đơn")).toBeTruthy();
      expect(result.getByText("Ngoài hai nhóm · 1 đơn")).toBeTruthy();
      expect(result.getByText("Thu kỳ trước · "+saleSource.payment)).toBeTruthy();
      expect(result.getByText("Hủy · "+staff.cancel)).toBeTruthy();
    }else if(["moved","missing","wrongPayment"].includes(mode)){
      expect(result.getByText("Cần kiểm tra · 1/2 đơn")).toBeTruthy();
      expect(result.getByText(mode==="missing"?"Thiếu mã đơn trong sổ CLB":"Lệch khoản thu hoặc hủy")).toBeTruthy();
    }else expect(result.getByText("Chưa đủ chứng từ để tách nguồn đơn F&B.")).toBeTruthy();
  });
it("shows prior-day collection separately from the reversal, with receipt IDs", async () => {
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, foodSales: saleReport } });
  load();
  await screen.findByText("Đã thu · 0 ₫");
  expect(screen.getByText("Giảm trừ do hủy · 120.000 ₫")).toBeTruthy();
  expect(screen.queryByText(/Sau giảm trừ/)).toBeNull();
  expect(screen.getByText("Thu kỳ trước · " + saleSource.payment)).toBeTruthy();
  expect(screen.getByText("Hủy trong kỳ · " + saleSource.cancel)).toBeTruthy();
});
it("withholds both amounts for unresolved orders", async () => {
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, foodSales: {
    sales: null, reversals: null, review: [id], sources: [],
  } } });
  load();
  await screen.findByText("Chưa công bố tổng · 1 đơn cần đối soát");
  expect(screen.queryByText(/Đã thu ·/)).toBeNull();
});
it.each([
  { ...saleReport, sales: 120000 },
  { ...saleReport, reversals: 240000, sources: [saleSource, saleSource] },
  { ...saleReport, review: [id] },
])("isolates invalid money from the rest of the support snapshot", async (foodSales) => {
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, foodSales } });
  load();
  await screen.findByText("Chưa đối soát được doanh thu F&B do bot tạo.");
  expect(screen.queryByText(/Giảm trừ do hủy ·/)).toBeNull();
});

it("shows the verified room and ride scope on service-aware revisions", async () => {
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, returnScope: "services", returns: {
    "7": [{ first: "room:" + id, repeat: "ride:" + crypto.randomUUID() }], "30": [], "90": [],
  } } });
  load();
  await screen.findByText(/nhận phòng và lên xe có chứng từ/);
  expect(screen.getByText("7 ngày · 1/1 khách · 100%")).toBeTruthy();
});

it("counts a shared account once across two verified orders", async () => {
  render(panel());
  const room = { id, journey: id, kind: "room", first: true, used: data.start };
  const ride = { ...room, id: crypto.randomUUID(), kind: "ride", first: false };
  rpc.mockResolvedValueOnce({ data: { ...data, serviceUsage: {
    accounts: 1, rooms: 1, rides: 1, orders: [room, ride],
  } } });
  load();
  await screen.findByText("1 tài khoản · 1 đơn nhận phòng · 1 đơn lên xe");
  expect(screen.getByText(/Đã tính khách/).textContent).toContain(ride.id);
});

it.each(["missing", "empty", "duplicate", "cutoff", "total"])("checks usage evidence %s", async mode => {
  render(panel());
  const room = { id, journey: id, kind: "room", first: true, used: mode === "cutoff" ? data.endExclusive : data.start };
  const orders = mode === "empty" ? [] : mode === "duplicate" ? [room, {...room, first:false}] : [room];
  const serviceUsage = mode === "missing" ? undefined : {
    orders, accounts: orders.length ? 1 : 0, rooms: mode === "total" ? 2 : orders.length, rides: 0,
  };
  rpc.mockResolvedValueOnce({ data: { ...data, serviceUsage } });
  load();
  await screen.findByText(mode === "empty" ? "0 tài khoản · 0 đơn nhận phòng · 0 đơn lên xe" : "Chưa có dữ liệu sử dụng phòng và xe");
});

it.each(["final", "denied", "open", "wrong", "missing", "tooManyPlayers", "tooManyWaiting", "feesAboveCollection"])("reads closed tournament fees separately · %s", async mode => {
  render(panel());
  const second = crypto.randomUUID();
  const tour = crypto.randomUUID();
  const bot = [id, second];
  rpc.mockResolvedValueOnce({ data: { ...data, registrations: {
    ...data.registrations, created: bot, bot, botTours: mode === "missing" ? { [id]: tour } : { [id]: tour, [second]: tour },
  } } });
  load();
  if (mode === "missing") {
    await screen.findByText("Chưa có liên kết đăng ký với giải.");
    expect(screen.queryByText("Xem phí khi đóng đăng ký")).toBeNull();
    return;
  }
  fireEvent.click(await screen.findByText(/2 lượt qua bot/));
  const snapshot = {
    tournamentId: mode === "wrong" ? second : tour, name: "Main", eventDay: day, provisional: false,
    paidBuys: 4, uniquePlayers: mode==="tooManyPlayers"?5:3, waitingSeatBuys: mode==="tooManyWaiting"?5:1, refundedBuys: 2, unavailableBuys: 0,
    rake: 125000, serviceFee: 0, platformFee: 100, collected: mode==="feesAboveCollection"?125099:900000, registrationClosedAt: data.endExclusive,
  };
  rpc.mockResolvedValueOnce(mode === "denied" ? { error: {} } : { data: mode === "open" ?
    { status: "buy_open", canExport: false } : { status: "final", canExport: true, snapshot,
      capturedAt: data.endExclusive, registrationClosedAt: data.endExclusive } });
  fireEvent.click(screen.getByText("Xem phí khi đóng đăng ký"));
  if (mode === "final") {
    await screen.findByText("Rake toàn giải · 125.000 ₫");
    expect(screen.getByText("Phí dịch vụ toàn giải · 0 ₫")).toBeTruthy();
    expect(screen.getByText("3 người chơi · 4 lượt đã thu")).toBeTruthy();
    expect(screen.getByText("Trong đó, 1 lượt chờ ghế")).toBeTruthy();
    expect(screen.getByText("Đã loại 2 lượt hoàn tiền")).toBeTruthy();
    expect(screen.getByText(/Đóng đăng ký lúc/).textContent).toContain("06:00:00 02/12/2026");
    expect(screen.queryByText(/900\.000/)).toBeNull();
  } else {
    await screen.findByText(mode === "open" ? /Giải còn mở/ : /Không đọc được bản chốt/);
    expect(screen.queryByText(/Rake toàn giải/)).toBeNull();
  }
  expect(rpc).toHaveBeenLastCalledWith("get_tour_revenue_buy_close_v1", { p_tournament_id: tour });
});

it.each(["verified", "review", "refunded", "wrong", "duplicate", "missing", "stale", "detail", "wrongRake", "wrongFee"])("checks live bot fee sources · %s", async mode => {
  render(panel());
  const tour = crypto.randomUUID();
  rpc.mockResolvedValueOnce({ data: { ...data, registrations: {
    ...data.registrations, created: [id], bot: [id], botTours: { [id]: tour },
  } } });
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const movement = crypto.randomUUID();
  const movements = mode === "duplicate" ? [movement, movement] : mode === "missing" ? [] :
    mode === "refunded" ? [movement, crypto.randomUUID()] : [movement];
  const excluded = mode === "review" || mode === "refunded";
  rpc.mockResolvedValueOnce({ data: {
    tour, revision: mode === "stale" ? 2 : 1, asOf: data.endExclusive,
    rake: excluded ? null : 0, serviceFee: excluded ? null : 500,
    orders: [{ id: mode === "wrong" ? tour : id, state: excluded ? mode : "verified", movements,
      ...(["detail", "wrongRake", "wrongFee"].includes(mode)
        ? { rake: mode === "wrongRake" ? 1 : 0, serviceFee: mode === "wrongFee" ? 499 : 500 } : {}) }],
  } });
  fireEvent.click(screen.getByText("Đối soát phí đăng ký qua bot"));
  if (excluded) await screen.findByText("Chưa có lượt đủ điều kiện tính phí.");
  else if (mode === "verified" || mode === "detail") {
    if (mode === "detail") await screen.findByText("Rake từng lượt · 0 ₫ · Phí dịch vụ · 500 ₫");
    await screen.findByText("Rake qua bot · 0 ₫ · Phí dịch vụ · 500 ₫");
    expect(screen.getByText("Chứng từ · " + movement)).toBeTruthy();
  } else await screen.findByText(/Chưa xác minh được phí qua bot/);
  expect(rpc).toHaveBeenLastCalledWith("assistant_bot_fees", {
    p_club: "a", p_day: day, p_revision: 1, p_tour: tour,
  });
});

it.each(["initial","reentry","wrongKind","late","missing","review"])("checks confirmed quote per registration · %s", async mode => {
  render(panel());
  const tour=crypto.randomUUID(), review=mode==="review";
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,
    created:[id],bot:[id],botTours:{[id]:tour},reentries:mode==="reentry"?[id]:[]}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const confirmation = ["missing","review"].includes(mode) ? null : {
    at:mode==="late"?data.endExclusive:"2026-11-30T23:00:00Z",kind:["reentry","wrongKind"].includes(mode)?"reentry":"initial"
  };
  const totals={rake:review?null:12000,serviceFee:review?null:5000};
  rpc.mockResolvedValueOnce({data:{tour,revision:1,asOf:data.generatedAt,...totals,
    orders:[{id,state:review?"review":"verified",movements:[crypto.randomUUID()],confirmation,...totals}]}});
  fireEvent.click(screen.getByText("Đối soát phí đăng ký qua bot"));
  if (mode==="initial" || mode==="reentry") {
    const stamp=await screen.findByText("06:00:00 01/12/2026",{selector:"time"});
    expect(stamp.getAttribute("datetime")).toBe(confirmation?.at);
    expect(stamp.parentElement?.textContent).toContain((mode==="initial"?"Đăng ký mới":"Đăng ký lại")+" · Xác nhận báo giá lúc");
    expect(screen.getByText(/Đối soát lúc/).textContent).toContain("07:00:00 02/12/2026 (Asia/Ho_Chi_Minh)");
    expect(screen.getByText(/Chưa tính biên đóng góp/)).toBeTruthy();
  } else if (review) await screen.findByText("Chưa khớp xác nhận báo giá.");
  else await screen.findByText(/Chưa xác minh được phí qua bot/);
});

it.each(["split","partial","ties","combined","both","different","missingRoot","unpaidRoot"])("compares paid salary supplements with the PT batch · %s", async mode => {
  render(panel());
  const tour=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const root={id:crypto.randomUUID(),category:"salary_topup",amount:mode==="combined"?76000:46000,paid:true,at:data.start};
  const next={...root,id:crypto.randomUUID(),amount:30000};
  const correction={...root,id:crypto.randomUUID(),amount:-5000,adjusts:root.id};
  const unpaid={...root,id:crypto.randomUUID(),amount:20000,paid:false};
  const other={...root,id:crypto.randomUUID(),amount:19000,category:"marketing"};
  const rows:(typeof root & {adjusts?:string})[]=[correction,root,unpaid,other,...(mode==="combined"?[]:[next])];
  if(mode==="missingRoot") rows.push({...correction,id:crypto.randomUUID(),adjusts:crypto.randomUUID()});
  if(mode==="unpaidRoot") rows.push({...correction,id:crypto.randomUUID(),adjusts:unpaid.id});
  const amounts=mode==="partial"?[71000,26000]:mode==="ties"?[71000,71000,26000]:mode==="split"?[71000]:[20000,mode==="different"?51001:51000];
  const ptReceipts=amounts.map(amount=>({id:crypto.randomUUID(),sessions:[crypto.randomUUID()],at:data.start,amount}));
  rpc.mockResolvedValueOnce({data:{club:"a",day,revision:1,tour,asOf:data.generatedAt,rows,ptReceipts,
    paid:rows.reduce((n,x)=>x.paid?n+x.amount:n,0),unpaid:20000,ptPaid:amounts.reduce((n,x)=>n+x,0)}});
  fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
  await screen.findByText("Chưa trả · 20.000 ₫");
  const region=screen.queryByRole("region",{name:"Đối chiếu sổ chi và lương dealer"});
  if (["different","missingRoot","unpaidRoot"].includes(mode)) return expect(region).toBeNull();
  expect(region).toBeTruthy();
  if (mode==="partial" || mode==="ties") {
    expect(within(region!).queryByText(/Tổng bổ sung lương bằng tổng/)).toBeNull();
    const candidates=within(region!).getByText("Tổng bổ sung lương · 71.000 ₫ · "+(amounts.length-1)+" phiếu cùng số tiền").closest("details")!;
    for (const row of [root,next,correction,...ptReceipts.slice(0,-1)])
      expect(candidates.textContent?.split(row.id)).toHaveLength(2);
    for (const row of [other,unpaid,ptReceipts[amounts.length-1]])
      expect(candidates.textContent).not.toContain(row.id);
    return;
  }
  expect(within(region!).getByText("Tổng bổ sung lương bằng tổng lương dealer · 71.000 ₫")).toBeTruthy();
  for (const row of [...rows.filter(x=>x.paid&&x.category==="salary_topup"),...ptReceipts])
    expect(region?.textContent?.split(row.id)).toHaveLength(2);
  for (const row of [unpaid,other]) expect(region?.textContent).not.toContain(row.id);
  expect(screen.getByText("Đã trả · 90.000 ₫")).toBeTruthy();
});

it.each(["valid","wrong total","wrong root","missing correction","gap","duplicate","late","different tour","mixed","unpaid parent","stale","extra today","moved before day","same day sibling","denied"])(
  "reconciles the full expense family without changing the daily ledger · %s",async mode=>{
    render(panel());
    const tour=crypto.randomUUID(), root=crypto.randomUUID(), correction=crypto.randomUUID();
    const scope={club:"a",day,revision:1,tour};
    const prior=new Date(Date.parse(data.start)-86400000).toISOString();
    const original={id:root,category:"supplies",amount:85000,paid:true,at:prior};
    const today={...original,id:correction,at:data.start,adjusts:root,amount:-3000};
    const sibling={...today,id:crypto.randomUUID(),at:prior,amount:-7000};
    const child={...sibling,id:crypto.randomUUID(),adjusts:sibling.id,amount:2000};
    const pending={...sibling,id:crypto.randomUUID(),paid:false,amount:1500};
    const inJournal=mode==="moved before day" || mode==="same day sibling";
    const journal={...scope,asOf:data.generatedAt,paid:-3000,unpaid:inJournal?1500:0,ptPaid:null,ptReceipts:[],
      rows:inJournal?[today,{...pending,at:data.start}]:[today]};
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}})
      .mockResolvedValueOnce({data:journal})
      .mockResolvedValueOnce({data:[{...scope,...original,adjusts:null,correction}]});
    load();
    fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
    fireEvent.click(await screen.findByText("Tra chứng từ trước kỳ"));
    const open=await screen.findByText("Đối chiếu mọi điều chỉnh cùng chứng từ gốc");
    const rows=[original,sibling,child,{...today},pending];
    if(mode==="missing correction")rows.splice(3,1);
    if(mode==="duplicate")rows.push(pending);
    if(mode==="late")pending.at=data.endExclusive;
    if(mode==="gap")child.adjusts=crypto.randomUUID();
    if(mode==="mixed")child.category="marketing";
    if(mode==="unpaid parent")sibling.paid=false;
    if(mode==="extra today" || mode==="same day sibling")pending.at=data.start;
    if(mode==="stale")rows[3].amount=-4000;
    const family={...scope,asOf:data.generatedAt,root:mode==="wrong root"?id:root,correction,
      tour:mode==="different tour"?id:tour,rows,paid:mode==="wrong total"?"77001":mode==="stale"?"76000":"77000",unpaid:"1500"};
    rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:family});
    fireEvent.click(open);
    if(mode==="denied")return waitFor(()=>expect(screen.queryByText("Đã trả · -3.000 ₫")).toBeNull());
    if(mode==="valid" || mode==="same day sibling"){
      await screen.findByText("Đã trả sau điều chỉnh · 77.000 ₫");
      expect(screen.getByRole("region",{name:"Điều chỉnh qua nhiều ngày"}).textContent).toContain("Chưa trả · 1.500 ₫");
      screen.getByText("Điều chỉnh · "+sibling.id);
      screen.getByText("Điều chỉnh · "+child.id);
      expect(rpc).toHaveBeenLastCalledWith("assistant_tour_expense_family",{p_club:"a",p_day:day,p_revision:1,p_tour:tour,p_correction:correction});
    }else{
      await screen.findByText("Chưa đối chiếu được nhóm chứng từ. Vui lòng đọc lại sổ chi.");
      expect(screen.queryByText(/Đã trả sau điều chỉnh/)).toBeNull();
    }
    screen.getByText("Đã trả · -3.000 ₫");
  });
it.each(["chain","valid","loop","gap","truncated","extra","empty","current","sameDay","differentClub","differentTour","differentDay","differentRevision","differentId","differentChange","unscoped","missing"])(
  "checks the prior expense separately from daily totals · %s", async mode=>{
    render(panel());
    const tour=crypto.randomUUID(), prior=crypto.randomUUID();
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
    load();
    fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    const row={id:crypto.randomUUID(),category:"supplies",amount:-3000,paid:true,at:data.start,adjusts:prior};
    const scope={club:"a",day,revision:1,tour};
    const journal={...scope,asOf:data.generatedAt,paid:-3000,unpaid:0,ptPaid:null,ptReceipts:[],rows:[row]};
    rpc.mockResolvedValueOnce({data:journal});
    fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
    const button=await screen.findByText("Tra chứng từ trước kỳ");
    const original={adjusts:null,...scope,correction:row.id,id:prior,category:"supplies",paid:true,amount:85000,
      at:new Date(Date.parse(data.start)-1).toISOString()};
    const changes:Record<string,object>={sameDay:{at:data.start},differentClub:{club:"b"},
      differentTour:{tour:crypto.randomUUID()},differentDay:{day:"2025-01-01"},differentRevision:{revision:2},
      differentId:{id:crypto.randomUUID()},differentChange:{correction:crypto.randomUUID()},unscoped:{note:"private"}};
    const root={...original,id:crypto.randomUUID(),correction:prior,amount:92000,paid:false,
      at:new Date(Date.parse(data.start)-86400000).toISOString()};
    const middle={...original,adjusts:root.id};
    const variants:Record<string,unknown>={
      chain:[middle,root],loop:[middle,{...root,adjusts:prior},{...original,correction:root.id}],gap:[middle,{...root,correction:row.id}],
      truncated:[middle],extra:[original,root],empty:[],current:[middle,{...root,at:data.start}],missing:null,
    };
    rpc.mockResolvedValueOnce({data:mode in variants?variants[mode]:[{...original,...changes[mode]}]});
    fireEvent.click(button);
    expect(await screen.findByText(mode==="valid"||mode==="chain"?"Vật tư · Đã trả · 85.000 ₫":"Chưa xác minh được chứng từ trước kỳ.")).toBeTruthy();
    expect(rpc).toHaveBeenLastCalledWith("assistant_tour_expense_chain",{p_club:"a",p_day:day,p_revision:1,p_tour:tour,p_correction:row.id});
    expect(screen.getByText("Đã trả · -3.000 ₫")).toBeTruthy();
    expect(screen.queryByRole("region",{name:"Đối chiếu sổ chi và lương dealer"})).toBeNull();
    if(mode==="chain") {
      expect(screen.getByText("Vật tư · Chưa trả · 92.000 ₫")).toBeTruthy();
      expect(screen.getByText("Chứng từ gốc · "+root.id)).toBeTruthy();
    } else if(mode!=="valid") expect(document.body.textContent).not.toContain("85.000");
  });

it.each([
  ["outside","Không thấy chứng từ được điều chỉnh trong ngày"],
  ["unpaid","Chứng từ được điều chỉnh chưa trả"],
  ["mixed","Loại chi thay đổi trong chuỗi điều chỉnh"],
  ["cycle","Chuỗi điều chỉnh khép vòng"],
])("shows unresolved paid corrections without inferring a match · %s", async (mode,reason) => {
  render(panel());
  const tour=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const root={id:crypto.randomUUID(),category:"salary_topup",amount:76000,paid:true,at:data.start};
  const change={...root,id:crypto.randomUUID(),amount:-7000,adjusts:root.id,
    category:mode==="mixed"?"marketing":root.category,paid:mode!=="unpaid"};
  const last={...root,id:crypto.randomUUID(),amount:mode==="unpaid"?-5000:2000,adjusts:change.id};
  if(mode==="outside") change.adjusts=crypto.randomUUID();
  if(mode==="cycle") change.adjusts=last.id;
  const rows=[last,root,change];
  const pt={id:crypto.randomUUID(),sessions:[crypto.randomUUID()],amount:71000,at:data.start};
  const report={club:"a",day,revision:1,tour,asOf:data.generatedAt,paid:71000,unpaid:change.paid?0:-7000,
    ptPaid:71000,ptReceipts:[pt],rows};
  rpc.mockResolvedValueOnce({data:report});
  const button=screen.getByText("Xem sổ chi theo giải trong ngày");
  fireEvent.click(button);
  await screen.findByText("Đã trả · 71.000 ₫");
  expect(screen.queryByRole("region",{name:"Đối chiếu sổ chi và lương dealer"})).toBeNull();
  const alert=screen.getByRole("region",{name:"Điều chỉnh cần kiểm tra"});
  expect(alert.textContent).toContain(reason);
  for(const receipt of [last.id,change.id,change.adjusts]) expect(alert.textContent).toContain(receipt);
  rpc.mockResolvedValueOnce({data:{...report,rows:[root],paid:76000,unpaid:0}});
  fireEvent.click(button);
  await screen.findByText("Đã trả · 76.000 ₫");
  expect(screen.queryByRole("region",{name:"Điều chỉnh cần kiểm tra"})).toBeNull();
});

it("matches paid corrections across a chain once, keeping original and unpaid amounts separate", async () => {
  render(panel());
  const tour=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const original={id:crypto.randomUUID(),category:"salary_topup",amount:76000,paid:true,at:data.start};
  const correction={...original,id:crypto.randomUUID(),amount:-7000,adjusts:original.id};
  const reversal={...original,id:crypto.randomUUID(),amount:2000,adjusts:correction.id};
  const unpaid={...original,id:crypto.randomUUID(),amount:5000,adjusts:original.id,paid:false};
  const pt={id:crypto.randomUUID(),sessions:[crypto.randomUUID()],amount:71000,at:data.start};
  const report={club:"a",day,revision:1,tour,asOf:data.generatedAt,paid:71000,unpaid:5000,
    ptPaid:71000,ptReceipts:[pt],rows:[reversal,unpaid,original,correction]};
  rpc.mockResolvedValueOnce({data:report});
  const read=screen.getByText("Xem sổ chi theo giải trong ngày");
  fireEvent.click(read);
  const review=await screen.findByRole("region",{name:"Đối chiếu sổ chi và lương dealer"});
  expect(within(review).getByText("71.000 ₫ · 1 chứng từ chi · 1 phiếu lương")).toBeTruthy();
  expect(within(review).getByText("Gốc 76.000 ₫ · Sau điều chỉnh đã trả trong ngày 71.000 ₫")).toBeTruthy();
  for (const x of [...report.rows,pt]) expect(review.textContent?.split(x.id)).toHaveLength(2);
  rpc.mockResolvedValueOnce({data:{...report,paid:2000,rows:[reversal,unpaid]}});
  fireEvent.click(read);
  await screen.findByText("Đã trả · 2.000 ₫");
  expect(screen.queryByRole("region",{name:"Đối chiếu sổ chi và lương dealer"})).toBeNull();
});

it.each(["valid","missing","repeat","duplicate","reversed","legacy"])("monthly PT · %s",async mode=>{
  render(panel());
  const tour=crypto.randomUUID(),session=crypto.randomUUID(),period=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const [a,b]=[crypto.randomUUID(),crypto.randomUUID()];
  const ptReceipts=[a,b].map((id,i)=>({id,sessions:[session],amount:71000+i,at:data.start}));
  const month={id:period,from:"2026-12-01",to:mode==="reversed"?"2026-11-30":"2026-12-31",
    status:"locked",receipts:[a,mode==="missing"?crypto.randomUUID():mode==="repeat"?a:b]};
  rpc.mockResolvedValueOnce({data:{club:"a",day,revision:1,tour,asOf:data.generatedAt,
    paid:null,unpaid:null,ptPaid:142001,ptReceipts,rows:[],
    ...(mode==="legacy"?{}:{ptMonths:mode==="duplicate"?[month,month]:[month]})}});
  fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
  if (mode==="valid" || mode==="legacy") {
    await screen.findByText("Lương dealer bán thời gian đã trả · 142.001 ₫");
    const alert=screen.queryByRole("region",{name:"Phiếu bán thời gian cần đối chiếu với lương tháng"});
    if(mode==="legacy") expect(alert).toBeNull();
    else for(const value of [a,b,period,"Đã khóa","71.001 ₫"]) expect(alert?.textContent).toContain(value);
  } else await screen.findByText("Chưa xác minh được sổ chi theo giải.");
});

it.each(["verified","unrelated","repeated","same","disjoint","legacy"])(
  "overlapping paid shifts · %s",async mode=>{
    render(panel());
    const tour=crypto.randomUUID(),session=crypto.randomUUID();
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
    load();
    fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    const [a,b]=[crypto.randomUUID(),crypto.randomUUID()].sort();
    const ptReceipts=[a,b].map((id,i)=>({id,sessions:[i && mode==="disjoint"?crypto.randomUUID():session],amount:71000+i,at:data.start}));
    const ptOverlaps=mode==="legacy"?undefined:mode==="repeated"?[[a,b],[b,a]]:
      [[a,mode==="same"?a:mode==="unrelated"?crypto.randomUUID():b]];
    rpc.mockResolvedValueOnce({data:{club:"a",day,revision:1,tour,asOf:data.generatedAt,
      paid:null,unpaid:null,ptPaid:142001,ptReceipts,...(ptOverlaps?{ptOverlaps}:{}),rows:[]}});
    fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
    if (mode==="verified" || mode==="legacy") {
      await screen.findByText("Lương dealer bán thời gian đã trả · 142.001 ₫");
      const alert=screen.queryByRole("region",{name:"Phiếu lương có giờ giao nhau"});
      if(mode==="legacy") expect(alert).toBeNull();
      else {
        expect(alert?.textContent).toContain(a);
        expect(alert?.textContent).toContain(b);
        expect(alert?.textContent).toContain("71.001 ₫");
      }
    } else {
      await screen.findByText("Chưa xác minh được sổ chi theo giải.");
      expect(screen.queryByText(/142.001 ₫/)).toBeNull();
    }
  },
);

it("groups equal paid amounts without pairing receipts, hiding adjustments or counting unpaid rows", async () => {
  render(panel());
  const tour=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const row={id:crypto.randomUUID(),category:"salary_topup",amount:71000,paid:true,at:data.start};
  const rows=[row,{...row,id:crypto.randomUUID(),category:"misc"},
    {...row,id:crypto.randomUUID(),amount:-5000,adjusts:row.id},{...row,id:crypto.randomUUID(),paid:false}];
  const ptReceipts=[0,1].map(()=>({id:crypto.randomUUID(),sessions:[crypto.randomUUID()],amount:71000,at:data.start}));
  const report={club:"a",day,revision:1,tour,asOf:data.generatedAt,paid:137000,unpaid:71000,ptPaid:142000,ptReceipts,rows};
  rpc.mockResolvedValueOnce({data:report});
  const read=screen.getByText("Xem sổ chi theo giải trong ngày");
  fireEvent.click(read);
  const review=await screen.findByRole("region",{name:"Đối chiếu sổ chi và lương dealer"});
  expect(within(review).getByText("71.000 ₫ · 2 chứng từ chi · 2 phiếu lương")).toBeTruthy();
  for (const x of [...rows.slice(0,3),...ptReceipts]) expect(review.textContent?.split(x.id)).toHaveLength(2);
  expect(review.textContent).not.toContain(rows[3].id);
  expect(screen.getByText("Đã trả · 137.000 ₫")).toBeTruthy();
  expect(screen.getByText("Lương dealer bán thời gian đã trả · 142.000 ₫")).toBeTruthy();
  rpc.mockResolvedValueOnce({data:{...report,paid:0,rows:[rows[3]]}});
  fireEvent.click(read);
  await screen.findByText("Đã trả · 0 ₫");
  expect(screen.queryByRole("region",{name:"Đối chiếu sổ chi và lương dealer"})).toBeNull();
});

it.each(["ok","wrongPaid","wrongUnpaid","missing","extra","count","legacy"])("validates expense categories · %s",async mode=>{
  render(panel());
  const tour=crypto.randomUUID(), receipt=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const first={id:receipt,category:"marketing",amount:30000,paid:true,at:data.start};
  const lines=[first,{...first,id:crypto.randomUUID(),amount:-1000,adjusts:receipt},
    {...first,id:crypto.randomUUID(),category:"salary_topup",amount:4500,paid:false}];
  const categories={
    marketing:{paid:mode==="wrongPaid"?30000:29000,unpaid:0,count:mode==="count"?1:2},
    ...(mode==="missing"?{}:{salary_topup:{paid:0,unpaid:mode==="wrongUnpaid"?0:4500,count:1}}),
    ...(mode==="extra"?{misc:{paid:0,unpaid:0,count:1}}:{}),
  };
  rpc.mockResolvedValueOnce({data:{club:"a",day,revision:1,tour,asOf:data.generatedAt,
    paid:29000,unpaid:4500,ptPaid:null,ptReceipts:[],rows:lines,
    ...(mode==="legacy"?{}:{categories})}});
  fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
  if(mode==="ok" || mode==="legacy"){
    await screen.findByText("Đã trả · 29.000 ₫");
    if(mode==="legacy") return expect(screen.queryByText(/Marketing · 2 chứng từ/)).toBeNull();
    fireEvent.click(screen.getByText("Marketing · 2 chứng từ"));
    expect(screen.getByText("Đã trả 29.000 ₫ · Chưa trả 0 ₫")).toBeTruthy();
    expect(screen.getByText("Đã trả 0 ₫ · Chưa trả 4.500 ₫")).toBeTruthy();
    expect(screen.getByText("Điều chỉnh · -1.000 ₫ · "+lines[1].id)).toBeTruthy();
  }else await screen.findByText("Chưa xác minh được sổ chi theo giải.");
});
it.each(["ok","empty","open","conflict","wrongClub","wrongTour","wrongDay","wrongRevision","repeated","shared","sum","dedicated","badTime","badAssignment","partialBasis","denied"])(
  "checks tournament table time against attendance · %s",async mode=>{
    const tour=crypto.randomUUID(),session=crypto.randomUUID(),other=crypto.randomUUID(),assignment=crypto.randomUUID();
    render(panel());
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
    load();fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    const gap=300000000,work=1500000000;
    const first={session,openUs:work+gap,coveredUs:work,assignments:[assignment]};
    const second={session:mode==="repeated"?session:other,openUs:work,coveredUs:work,
      assignments:[mode==="shared"?assignment:crypto.randomUUID()]};
    const issue=mode==="open"||mode==="conflict";
    if(["dedicated","badTime","badAssignment","partialBasis"].includes(mode)){
      Object.assign(first,{basis:[{assignment:mode==="badAssignment"?other:assignment,us:work+Number(mode==="badTime"),exclusive:true}]});
      if(mode!=="partialBasis")Object.assign(second,{basis:[{assignment:second.assignments[0],us:work,exclusive:false}]});
    }
    rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:{
      club:mode==="wrongClub"?"b":"a",day:mode==="wrongDay"?"2026-11-30":day,revision:mode==="wrongRevision"?2:1,
      tour:mode==="wrongTour"?other:tour,asOf:data.generatedAt,
      sessions:issue||mode==="empty"?[]:[first,second],
      pending:issue?[{session,reason:mode}]:[],
      openUs:issue||mode==="empty"?null:2*work+gap,coveredUs:issue||mode==="empty"?null:2*work+Number(mode==="sum"),
    }});
    fireEvent.click(screen.getByText("Đối chiếu giờ bàn và ca dealer"));
    await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_tour_table_hours",{p_club:"a",p_day:day,p_revision:1,p_tour:tour}));
    if(mode==="dedicated"){
      await screen.findByText("Ca chỉ phục vụ giải trong ngày · 25 phút");
      screen.getByText("Ca cần đối chiếu thêm · 25 phút");
      screen.getByText("Chỉ giải này · 25 phút");
      screen.getByText("Cần đối chiếu · 25 phút");
      return;
    }
    if(mode==="ok"){
      await screen.findByText("Thời gian mở bàn · 55 phút");
      screen.getByText("Có phân công dealer · 50 phút");
      screen.getByText("Chưa có phân công khớp · 5 phút");
      screen.getByText("Mã phân công · "+assignment);
    }else if(issue){
      await screen.findByText(mode==="open"?"Phiên bàn chưa đóng":"Cần kiểm tra phân công hoặc chấm công");
      screen.getByText("Mã phiên · "+session);
    }else if(mode==="empty")await screen.findByText("Chưa có phiên bàn của giải trong ngày.");
    else if(mode==="denied")await waitFor(()=>expect(screen.queryByText("Đối chiếu giờ bàn và ca dealer")).toBeNull());
    else await screen.findByText("Chưa xác minh được giờ bàn của giải.");
    if(mode!=="ok")expect(screen.queryByText(/Có phân công dealer ·/)).toBeNull();
  });
it.each(["ok","empty","duplicate","wrongTotal","wrongDay","late","denied","ptDuplicate","ptTotal","ptLate","ptNoSession","ptRepeatSession"])("reads scoped tour expenses · %s", async mode => {
  render(panel());
  const tour=crypto.randomUUID(), receipt=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const firstSession=crypto.randomUUID(),secondSession=crypto.randomUUID();
  const pt={id:crypto.randomUUID(),sessions:mode==="ptNoSession"?[]:[firstSession,mode==="ptRepeatSession"?firstSession:secondSession],amount:71000,at:mode==="ptLate"?data.endExclusive:data.start};
  const row={id:receipt,category:"marketing",amount:30000,paid:true,at:mode==="late"?data.endExclusive:data.start};
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403,error:{code:"42501"}}:{data:{
    club:"a",day:mode==="wrongDay"?"2026-11-30":day,revision:1,tour,asOf:data.generatedAt,
    paid:mode==="empty"?null:mode==="wrongTotal"?20000:mode==="duplicate"?60000:30000,
    ptPaid:mode==="empty"?null:mode==="ptTotal"?70000:mode==="ptDuplicate"?142000:71000,
    ptReceipts:mode==="empty"?[]:mode==="ptDuplicate"?[pt,pt]:[pt],
    unpaid:mode==="empty"?null:0,rows:mode==="empty"?[]:mode==="duplicate"?[row,row]:[row]
  }});
  fireEvent.click(screen.getByText("Xem sổ chi theo giải trong ngày"));
  await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_tour_expense_groups",{p_club:"a",p_day:day,p_revision:1,p_tour:tour}));
  if (mode==="ok") {
    await screen.findByText("Đã trả · 30.000 ₫");
    expect(screen.getByText("Chứng từ chi · "+receipt)).toBeTruthy();
    expect(screen.getByText("Lương dealer bán thời gian đã trả · 71.000 ₫")).toBeTruthy();
    expect(screen.getByText("Phiếu lương · "+pt.id)).toBeTruthy();
    for (const key of [firstSession,secondSession]) expect(screen.getByText("Phiên bàn · "+key)).toBeTruthy();
  } else if (mode==="empty") await screen.findByText(/Chưa có chứng từ chi riêng/);
  else if (mode==="denied") await waitFor(()=>expect(screen.queryByText(/1 lượt qua bot/)).toBeNull());
  else await screen.findByText("Chưa xác minh được sổ chi theo giải.");
  if(mode!=="ok") expect(screen.queryByText(/Đã trả ·/)).toBeNull();
});

it.each(["bot", "event"])("clears the entire support report on denied %s fee access", async kind => {
  render(panel());
  const tour = crypto.randomUUID();
  rpc.mockResolvedValueOnce({ data: { ...data, registrations: {
    ...data.registrations, created: [id], bot: [id], botTours: { [id]: tour },
  } } });
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  rpc.mockResolvedValueOnce(kind === "bot" ? { status: 401, error: {} } : { error: { code: "42501" } });
  fireEvent.click(screen.getByText(kind === "bot" ? "Đối soát phí đăng ký qua bot" : "Xem phí khi đóng đăng ký"));
  await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
  expect(screen.queryByText(/1 lượt qua bot/)).toBeNull();
  expect(screen.queryByText("Đăng ký giải")).toBeNull();
});

it.each(["valid", "busted", "old", "unknown", "extra", "missing", "wrongBot"])("checks the paid registration seat partition · %s", async mode => {
  render(panel());
  const second = crypto.randomUUID();
  const states: Record<string, string> = { [id]: "waiting", [second]: "seated" };
  if (mode === "busted") states[id] = "closed";
  if (mode === "unknown") states[id] = "pending";
  if (mode === "extra") states[crypto.randomUUID()] = "review";
  if (mode === "missing") delete states[second];
  rpc.mockResolvedValueOnce({ data: { ...data, registrations: {
    ...data.registrations, created: [id, second], paid: [id, second], bot: [id],
    seatCheck: mode === "old" ? undefined : { asOf: data.generatedAt, states, botPaid: [mode === "wrongBot" ? second : id] },
  } } });
  load();
  if (mode === "busted") {
    await screen.findByText("Lượt chơi đã kết thúc, giải đã đóng hoặc đăng ký đã hủy · 1");
    expect(screen.getByText("Có ghế đã xác minh · 1")).toBeTruthy();
  } else if (mode === "valid") {
    fireEvent.click(await screen.findByText("Đã thu đủ, đang chờ ghế · 1"));
    expect(screen.getByText("Thu đủ qua bot · 1")).toBeTruthy();
    expect(screen.getByText("Có ghế đã xác minh · 1")).toBeTruthy();
    expect(screen.getByText("Đã hoàn tiền · 0")).toBeTruthy();
  } else {
    await screen.findByText(/Chưa có dữ liệu đối chiếu ghế/);
    expect(screen.queryByText(/Đã thu đủ, đang chờ ghế/)).toBeNull();
    expect(screen.queryByRole("region", {name:"Đăng ký do bot tạo"})).toBeNull();
  }
});

const carried = { id:"9007199254740993", ticket:id, actor:id, action:"take", carried:true, at:"2026-12-01T05:59:59+07:00" };
it("shows prior custody separately from current actions in club time", async () => {
  const assignments = [carried, {...carried,id:"9007199254740994",action:"return",at:data.start,carried:false}];
  rpc.mockResolvedValueOnce({data:{...data,assignments}});
  render(panel());
  load();
  fireEvent.click(await screen.findByText("Lịch sử giao việc · 1 thao tác trong kỳ"));
  expect(screen.getByText("Đã nhận từ kỳ trước")).toBeTruthy();
  expect(screen.getByText(/06:00:00.*9007199254740994/)).toBeTruthy();
});
it.each([
  [carried,carried],
  [{...carried,ticket:crypto.randomUUID()}],
  [{...carried,at:data.endExclusive,carried:false}],
  [{...carried,action:"close"}],
].map(assignments=>({assignments})))("rejects inconsistent assignment evidence %#", async ({assignments}) => {
  rpc.mockResolvedValueOnce({data:{...data,assignments}});
  render(panel());
  load();
  await screen.findByRole("alert");
});
const publication = {proposal:id,workDate:"2026-12-05",revision:4,actor:id,action:"published",at:data.start,run:crypto.randomUUID()};
it("counts a publication separately from a previous-day decision", async () => {
  rpc.mockResolvedValueOnce({data:{...data,shiftActivity:[publication]}});
  render(panel());
  load();
  fireEvent.click(await screen.findByText("Lịch làm việc · 0 duyệt · 0 từ chối · 1 công bố"));
  expect(screen.getByText("Ngày làm việc · 05/12/2026 · Bản 4")).toBeTruthy();
  expect(screen.getByText("Lịch đã công bố · "+publication.run)).toBeTruthy();
});
it.each([
  [publication,publication],
  [{...publication,run:null}],
  [{...publication,at:data.endExclusive}],
  [{...publication,action:"rejected",run:null},publication],
  [{...publication,action:"approved",revision:3,run:null},publication],
].map(shiftActivity=>({shiftActivity})))("rejects invalid shift receipts %#",async ({shiftActivity})=>{
  rpc.mockResolvedValueOnce({data:{...data,shiftActivity}});
  render(panel());
  load();
  await screen.findByRole("alert");
});
const combined = {
  counts: {confirmed:0,partial:1,expired:0,cancelled:0,review:0,undated:1},
  sources: {[id]: {status:"PARTIALLY_CONFIRMED",at:data.start}},
  undatedSources: ["11111111-1111-4111-8111-111111111112"],
};
it("shows combined journey evidence separately from undated club outcomes",async()=>{
  rpc.mockResolvedValueOnce({data:{...data,bundles:combined}});
  render(panel());
  load();
  const label=await screen.findByText("Thành công một phần");
  expect(label.closest("details")?.textContent).toContain(id);
  expect(screen.getByText(/Chưa phân bổ theo ngày/).closest("details")?.textContent).toContain(combined.undatedSources[0]);
});
it.each([
  {...combined,counts:{...combined.counts,partial:2}},
  {...combined,undatedSources:[id]},
  {...combined,undatedSources:[]},
  {...combined,sources:{[id]:{status:"PARTIALLY_CONFIRMED",at:data.endExclusive}}},
  {...combined,sources:{[id]:{status:"CONFIRMED",at:data.start}}},
])("withholds inconsistent combined evidence without hiding other metrics",async bundles=>{
  rpc.mockResolvedValueOnce({data:{...data,bundles}});
  render(panel());
  load();
  await screen.findByText("Chưa đối soát được hành trình kết hợp");
  expect(screen.queryByText("Thành công một phần")).toBeNull();
  expect(screen.getByText("1 giờ 1 phút")).toBeTruthy();
});

it("traces undelivered food and its paid subset once despite overlapping milestones", async () => {
  const done = "33333333-3333-4333-8333-333333333333";
  const unpaid = "44444444-4444-4444-8444-444444444444";
  render(panel());
  rpc.mockResolvedValueOnce({data: {...data, food: {
    created: [done, id, unpaid], paid: [done, id], shipped: [done], cancelled: [done],
  }}});
  load();
  await screen.findByText("Đơn F&B do bot tạo");
  const open = screen.getByText("Chưa giao và chưa hủy lúc 06:00").closest("details")!;
  const paid = screen.getByText("Trong đó đã thu tiền").closest("details")!;
  expect(open.querySelector("strong")?.textContent).toBe("2");
  expect(paid.querySelector("strong")?.textContent).toBe("1");
  expect(Array.from(open.querySelectorAll("li"), li => li.textContent)).toEqual([id, unpaid]);
  expect(Array.from(paid.querySelectorAll("li"), li => li.textContent)).toEqual([id]);
});

it("isolates fee receipts by state while retaining verified totals", async () => {
  render(panel());
  const tour = crypto.randomUUID();
  const bot = [id, crypto.randomUUID(), crypto.randomUUID()];
  rpc.mockResolvedValueOnce({ data: { ...data, registrations: {
    ...data.registrations, created: bot, bot, botTours: Object.fromEntries(bot.map(k => [k, tour])),
  } } });
  load();
  fireEvent.click(await screen.findByText(/3 lượt qua bot/));
  const payments = bot.map(() => crypto.randomUUID());
  rpc.mockResolvedValueOnce({ data: {
    tour, revision: 1, asOf: data.endExclusive, rake: 0, serviceFee: 500,
    orders: ["verified", "review", "refunded"].map((state, i) => ({
      id: bot[i], state, movements: i === 2 ? [payments[i], crypto.randomUUID()] : [payments[i]],
      rake: i ? null : 0, serviceFee: i ? null : 500,
    })),
  } });
  fireEvent.click(screen.getByText("Đối soát phí đăng ký qua bot"));
  const filter = await screen.findByLabelText("Lọc chứng từ theo trạng thái");
  for (const [i, value] of ["verified", "review", "refunded", "all"].entries()) {
    fireEvent.change(filter, { target: { value } });
    payments.forEach((p, index) => {
      expect(Boolean(screen.queryByText("Chứng từ · " + p))).toBe(value === "all" || index === i);
    });
    expect(screen.getByText("Rake qua bot · 0 ₫ · Phí dịch vụ · 500 ₫")).toBeTruthy();
  }
});

it.each([
  ["Từ ngày đầu tháng", { status: 403, error: {} }],
  ["Xem hạn phản hồi hiện tại", { status: 401, error: {} }],
  ["Xem chi phí AI", { error: { code: "42501" } }],
] as const)("drops visible owner data when denied through %s", async (label, denied) => {
  const view = render(panel());
  rpc.mockResolvedValueOnce({ data });
  load();
  const age = await screen.findByText("1 giờ 1 phút");
  expect(age.parentElement?.textContent).toContain("Chờ nhận phiếu lâu nhất lúc 06:00 · 1 giờ 1 phút");
  rpc.mockResolvedValueOnce(denied);
  fireEvent.click(screen.getByText(label));
  await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
  expect(screen.queryByText("1 giờ 1 phút")).toBeNull();
  expect(screen.queryByText("Xem chi phí AI")).toBeNull();
  fireEvent.click(screen.getByText("Thử lại"));
  expect(screen.queryByText("1 giờ 1 phút")).toBeNull();
  rpc.mockResolvedValueOnce({ status: 403, error: {} });
  load();
  await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
  view.rerender(panel("b"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Xem báo cáo CSKH")).toBeTruthy();
});

it.each(["take_id","request_id"])("rejects timing evidence shared across cases: %s", async field => {
  const cases = ["1","2"].map(take_id => ({
    id:crypto.randomUUID(), opened:true, closed:false, take_id, request_id:crypto.randomUUID(),
    take_seconds:5, reply_seconds:65, close_seconds:null,
  }));
  cases[1] = {...cases[1], [field]:cases[0][field as "take_id"|"request_id"]};
  rpc.mockResolvedValueOnce({data:{...data, opened:2, sources:{...data.sources,opened:cases.map(c=>c.id)},
    timing:{take:5,reply:65,close:null,cases}}});
  render(panel());
  load();
  await screen.findByRole("alert");
  expect(screen.queryByText("Thời gian sau bàn giao")).toBeNull();
});

it("counts staff request roots separately from tickets and backlog", async () => {
  const next = crypto.randomUUID(), prior = crypto.randomUUID();
  render(panel());
  rpc.mockResolvedValueOnce({data:{...data, opened:2, closed:1,
    sources:{...data.sources, opened:[id,next], closed:[next]},
    staffRequestRoots:{[id]:prior,[next]:prior}}});
  load();
  await screen.findByText("2 phiếu mở trong ngày · 1 yêu cầu riêng biệt");
  expect(screen.getByText("Phiếu " + next + " · Gốc " + prior)).toBeTruthy();
  expect(screen.getByText("1 phiếu còn tồn lúc 06:00")).toBeTruthy();
});

it("rejects a request map missing an opened ticket", async () => {
  render(panel());
  rpc.mockResolvedValueOnce({data:{...data, opened:1,
    sources:{...data.sources, opened:[id]}, staffRequestRoots:{}}});
  load();
  await screen.findByRole("alert");
});

it.each(["guests","club-open"])("keeps morning list above mobile navigation · %s",async group=>{
  rpc.mockResolvedValueOnce({data:{...data,supportAccepted:["882:1"],guestReach:{linked:[["882:1"]],unlinked:[]},aiBacklog:{}}});
  render(panel());
  load();
  const nav=within(await screen.findByRole("navigation",{name:"Tóm tắt đầu ngày"}));
  const summary=document.querySelector<HTMLElement>('details[data-morning="'+group+'"] > summary')!;
  const scroll=vi.fn();
  summary.scrollIntoView=scroll;
  fireEvent.click(nav.getByRole("button",{name:group==="guests"?/1 tài khoản VinPoker/:"Tồn toàn CLB 1"}));
  expect(document.activeElement).toBe(summary);
  expect(scroll).toHaveBeenCalledWith({block:"start",behavior:"instant"});
  expect(summary.classList.contains("scroll-mt-24")).toBe(true);
});

it.each([false,true])("guest reach cannot claim more unmatched peers than served · %s",async combined=>{
  rpc.mockResolvedValueOnce({data:{...data,activity:{...data.activity,answers:["882:1","882:2"]},
    guestReach:{linked:combined?[[id]]:[],unlinked:[["882:1"],["882:2"]]},
    ...(combined?{privateLookups:{accounts:[id],ticket:[id],food:[],journey:[]},
      telegramServed:{supportOnly:["882:1"],both:[],lookupOnly:[id]}}:{supportAccepted:["882:1"]})}});
  render(panel());
  load();
  await screen.findByRole("navigation",{name:"Tóm tắt đầu ngày"});
  expect(screen.getByText("Tài khoản VinPoker đã phục vụ · Cần đối chiếu nguồn")).toBeTruthy();
  expect(document.querySelector('details[data-morning="guests"]')).toBeNull();
});

it.each(["ok","duplicate","missing","unlinked lookup","legacy"])("guest reach traces a relink and private receipt · %s",async mode=>{
  const item={linked:[["882:1","882:2",id]],unlinked:[["882:3"]]};
  if(mode==="duplicate") item.unlinked[0].push("882:2");
  if(mode==="missing") item.linked[0].shift();
  if(mode==="unlinked lookup") item.unlinked[0].push(item.linked[0].pop()!);
  rpc.mockResolvedValueOnce({data:{...data,guestReach:mode==="legacy"?undefined:item,
    activity:{...data.activity,contacts:["882:1","882:2","882:3"],answers:["882:1","882:2","882:3"]},
    privateLookups:{accounts:[id],ticket:[id],food:[],journey:[]},
    telegramServed:{supportOnly:["882:2","882:3"],lookupOnly:[],both:[{support:"882:1",lookup:id}]}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="guests"/>);
  await screen.findByText(/Bản 1 · Lịch sử/);
  if(mode!=="ok"){
    expect(screen.queryByText("Tài khoản VinPoker đã phục vụ · 1")).toBeNull();
    return;
  }
  await waitFor(()=>expect(document.querySelector('details[open][data-morning="guests"]')).not.toBeNull());
  const group=within(document.querySelector<HTMLElement>('details[open][data-morning="guests"]')!);
  expect(group.getByText("Tài khoản VinPoker đã phục vụ · 1")).toBeTruthy();
  expect(group.getByText("882:1 · 882:2 · "+id)).toBeTruthy();
  expect(group.getByText("Telegram có lượt chưa ghép · 1")).toBeTruthy();
  expect(group.getByText("882:3")).toBeTruthy();
});

it("club cutoff review shortcut isolates exceptions and resets when opening the main queue",async()=>{
  const item=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,aiBacklog:{
    [item]:{source:"882:99",carried:true,status:"review"},
    [crypto.randomUUID()]:{source:"882:12",carried:false,status:"open"},
  }}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="club-review"/>);
  await waitFor(()=>expect(document.querySelector('details[open][data-morning="club-open"]')).not.toBeNull());
  const group=within(document.querySelector<HTMLElement>('details[open][data-morning="club-open"]')!);
  expect(await group.findByRole("button",{name:"Cần kiểm tra riêng · 1",pressed:true})).toBeTruthy();
  expect(group.getByText(item+" · 882:99")).toBeTruthy();
  expect(group.queryByText(/882:12/)).toBeNull();
  fireEvent.change(group.getByRole("searchbox"),{target:{value:"882:99"}});
  fireEvent.click(screen.getByRole("button",{name:"Tồn toàn CLB 2"}));
  expect(group.getByText(/882:12/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:/Ngoài tổng tồn/}));
  expect(group.getByText(item+" · 882:99")).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("club cutoff opens review directly with zero known open cases",async()=>{
  rpc.mockResolvedValueOnce({data:{...data,backlog:0,waiting:0,oldestWaitingSeconds:null,
    sources:{...data.sources,waiting:[]},aiBacklog:{
      [crypto.randomUUID()]:{source:"882:99",carried:true,status:"review"},
    }}});
  render(panel());
  load();
  fireEvent.click(await screen.findByRole("button",{name:"Tồn toàn CLB 0"}));
  const group=within(document.querySelector<HTMLElement>('details[open][data-morning="club-open"]')!);
  expect(group.getByRole("button",{name:"Cần kiểm tra riêng · 1",pressed:true})).toBeTruthy();
  expect(group.getByText(/882:99/)).toBeTruthy();
  expect(group.getByText("Các yêu cầu này chưa tính vào tổng tồn.")).toBeTruthy();
});

it("club cutoff traces both queues with bounded pages and independent review",async()=>{
  const assigned=crypto.randomUUID();
  const entries=Array.from({length:41},(_,i)=>[crypto.randomUUID(),{
    source:"882:"+(100+i),carried:i<3,status:i===40?"review":"open",
  }]);
  rpc.mockResolvedValueOnce({data:{...data,assigned:1,backlog:2,opened:1,
    sources:{...data.sources,opened:[assigned],assigned:[assigned]},aiBacklog:Object.fromEntries(entries)}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="club-open"/>);
  await screen.findByText("Tồn toàn CLB lúc 06:00 · 42");
  await waitFor(()=>expect(document.querySelector('details[open][data-morning="club-open"]')).not.toBeNull());
  const group=within(document.querySelector<HTMLElement>('details[open][data-morning="club-open"]')!);
  const click=(name:string)=>fireEvent.click(group.getByRole("button",{name}));
  expect(group.getAllByRole("listitem")).toHaveLength(20);
  click("Trang sau");
  click("Trang sau");
  expect(group.getAllByRole("listitem")).toHaveLength(2);
  expect(group.queryByText(/882:140/)).toBeNull();
  click("Nhân viên · 2");
  expect(group.getByText(id)).toBeTruthy();
  expect(group.getByText(assigned)).toBeTruthy();
  expect(group.getByText("Đang xử lý · Mở trong ngày")).toBeTruthy();
  click("Từ ngày trước · 4");
  expect(group.getAllByRole("listitem")).toHaveLength(4);
  expect(group.queryByText(assigned)).toBeNull();
  const search=group.getByRole("searchbox");
  fireEvent.change(search,{target:{value:"882:102"}});
  expect(group.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.change(search,{target:{value:"882:140"}});
  expect(group.getByText("Không tìm thấy mã trong nhóm này.")).toBeTruthy();
  click("Cần kiểm tra riêng · 1");
  expect(group.getByText(/882:140/)).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it.each(["missing","different source","different id","carried","review","verified","extra","valid"])("club cutoff matches every new open request · %s",async mode=>{
  const key=crypto.randomUUID(), other=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,
    standaloneCases:{[key]:{source:"882:1",outcome:mode==="verified"?"verified":"open"}},
    verifiedCases:mode==="verified"?{[other]:"882:1"}:{},
    feedback:{...data.feedback,resolved:mode==="verified"?["882:1"]:[]},
    aiBacklog:mode==="missing"?{}:{...(mode==="extra"?{[other]:{source:"882:8",status:"open",carried:false}}:{}),
      [mode==="different id"?other:key]:{
      source:mode==="different source"?"882:9":"882:1",status:mode==="review"?"review":"open",carried:mode==="carried"}},
  }});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="club-open"/>);
  await screen.findByText(/Bản 1 · Lịch sử/);
  if(mode==="valid") expect(await screen.findByText(key+" · 882:1")).toBeTruthy();
  else {
    expect(screen.getByText("Tồn toàn CLB lúc 06:00 · Cần đối soát mã yêu cầu")).toBeTruthy();
    expect(document.querySelector('details[data-morning="club-open"]')).toBeNull();
    expect(document.querySelector('details[data-morning="backlog"]')).toBeTruthy();
  }
});

it("club cutoff includes carried AI, separating uncertain outcomes",async()=>{
  const id=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,aiBacklog:{
    [id]:{source:"882:71",status:"open",carried:true},
    [crypto.randomUUID()]:{source:"882:72",status:"review",carried:true},
  }}});
  render(panel());
  load();
  fireEvent.click(await screen.findByRole("button",{name:"Tồn toàn CLB 2"}));
  const list=within(document.querySelector<HTMLElement>('details[open][data-morning="club-open"]')!);
  expect(list.getByText("AI còn mở · 1 · Nhân viên · 1")).toBeTruthy();
  expect(list.getByText("Cần kiểm tra riêng · 1")).toBeTruthy();
  expect(list.getByText(id+" · 882:71")).toBeTruthy();
});

it("distinguishes standalone questions from replies, pending handoffs and ticket backlog", async () => {
  const source = (n:number) => "882:" + n;
  const outcomes = ["verified", "staff", "open", "unknown"];
  rpc.mockResolvedValueOnce({data:{...data,
    activity:{contacts:[source(0)],answers:[source(0),source(2)],offers:[source(1)],
      decisions:[source(4)],clarifications:[],unconfirmed:[source(3)]},
    feedback:{resolved:[source(0)],unresolved:[],ratings:{},csat:null},
    verifiedCases:{[crypto.randomUUID()]:source(0)},
    standaloneCases:Object.fromEntries(outcomes.map((outcome,n) =>
      [crypto.randomUUID(),{outcome,source:source(n)}])),
  }});
  render(panel());
  load();
  await screen.findByText("4 yêu cầu độc lập qua Telegram");
  const morning=within(screen.getByRole("navigation",{name:"Tóm tắt đầu ngày"}));
  fireEvent.click(morning.getByRole("button",{name:"AI giải quyết 1/4"}));
  expect(screen.getByText("AI giải quyết có xác nhận · 1 (25%)").closest("details")?.open).toBe(true);
  fireEvent.click(morning.getByRole("button",{name:"Phía AI còn mở 1"}));
  expect(screen.getByText("Còn mở phía AI · 1 (25%)").closest("details")?.open).toBe(true);
  expect(morning.getByText("Chưa phân loại · 1")).toBeTruthy();
  for (const label of ["AI giải quyết có xác nhận","Đã chuyển nhân viên","Còn mở phía AI","Chưa phân loại"]) {
    expect(screen.getByText(label + " · 1 (25%)")).toBeTruthy();
  }
});
it.each(["open","verified"])("rejects duplicated or unverifiable standalone outcomes %s", async outcome => {
  const row = {source:"882:1",outcome};
  rpc.mockResolvedValueOnce({data:{...data,
    activity:{contacts:[row.source],answers:[row.source],offers:[],decisions:[],clarifications:[],unconfirmed:[]},
    standaloneCases:{[id]:row,...(outcome==="open" ? {[crypto.randomUUID()]:row} : {})},
  }});
  render(panel());
  load();
  await screen.findByRole("alert");
});

it("pins the reopen cohort to the original revision after sign-in", async () => {
  const next=crypto.randomUUID(), lost=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,staffReopen7:{eligible:[id],reopened:{[id]:next},unobserved:[lost]}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="reopen-7"/>);
  await screen.findByText("Phiếu gốc "+id+" · Tiếp nối "+next);
  const section=document.querySelector('details[open][data-morning="reopen-7"]');
  expect(section?.querySelector("summary")).toBe(document.activeElement);
  expect(section?.textContent).toContain("Thiếu bằng chứng theo dõi · "+lost);
  expect(rpc.mock.calls).toEqual([["assistant_support_version",{p_club:"a",p_day:day,p_revision:1}]]);
});

it("separates confirmed reopenings from interruptions and live staff backlog", async () => {
  const other=crypto.randomUUID(), next=crypto.randomUUID(), lost=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,staffReopen7:{
    eligible:[id,other],reopened:{[id]:next},unobserved:[lost],
  }}});
  render(panel());
  load();
  await screen.findByText("Mở lại trong 7 ngày · 1/2 yêu cầu do nhân viên xử lý · 50%");
  expect(screen.getByText("Phiếu gốc "+id+" · Tiếp nối "+next)).toBeTruthy();
  expect(screen.getByText("Thiếu bằng chứng theo dõi · "+lost)).toBeTruthy();
  expect(screen.getByText("1 phiếu còn tồn lúc 06:00")).toBeTruthy();
});

it("does not turn an empty observation window into a zero rate", async () => {
  rpc.mockResolvedValueOnce({data:{...data,staffReopen7:{eligible:[],reopened:{},unobserved:[id]}}});
  render(panel());
  load();
  await screen.findByText("Mở lại trong 7 ngày · Chưa có yêu cầu do nhân viên xử lý đủ thời gian theo dõi");
  expect(screen.queryByText(/Mở lại trong 7 ngày.*0%/)).toBeNull();
});

it("shows a measured zero when no eligible request was reopened", async () => {
  rpc.mockResolvedValueOnce({data:{...data,staffReopen7:{eligible:[id],reopened:{},unobserved:[]}}});
  render(panel());
  load();
  await screen.findByText("Mở lại trong 7 ngày · 0/1 yêu cầu do nhân viên xử lý · 0%");
});

it.each(["duplicate","orphan","overlap","self","reuse"])("withholds incoherent reopen evidence %s", async kind => {
  const other=crypto.randomUUID(), next=crypto.randomUUID();
  const eligible=kind==="duplicate"?[id,id]:[id,other];
  const reopened=kind==="orphan"?{[next]:crypto.randomUUID()}:kind==="reuse"?{[id]:next,[other]:next}:
    {[id]:kind==="self"?id:next};
  rpc.mockResolvedValueOnce({data:{...data,staffReopen7:{eligible,reopened,unobserved:kind==="overlap"?[id]:[]}}});
  render(panel());
  load();
  await screen.findByText("Mở lại trong 7 ngày · Chưa xác minh được dữ liệu");
  expect(screen.getByText("1 phiếu còn tồn lúc 06:00")).toBeTruthy();
});

it.each(["ok","bad deadlines","bad categories","legacy"])("filters frozen backlog by verified evidence · %s",async variant=>{
  const assigned=crypto.randomUUID(), answered=crypto.randomUUID();
  const row={id,dept:"cashier",opened:"2026-11-30T09:00:00Z",due:"2026-12-01T22:59:59.999999Z",revision:1,reply:null,at:null};
  const slaAtClose={counts:{cashier:{late:1,within:1,replied:1,unrated:0}},cases:[
    {...row,id:answered,reply:crypto.randomUUID(),at:"2026-12-01T22:59:59Z"},
    {...row,id:assigned,due:data.endExclusive},
    {...row,id:variant==="bad deadlines"?crypto.randomUUID():id}]};
  const openCategories={[id]:null,[assigned]:{kind:"complaint",event:"204"},
    [answered]:{kind:"support",event:variant==="bad categories"?"204":"205"}};
  rpc.mockResolvedValueOnce({data:{...data,opened:2,assigned:2,backlog:3,
    sources:{...data.sources,assigned:[assigned,answered],opened:[assigned,answered]},
    ...(variant==="legacy"?{}:{slaAtClose,openCategories})}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="backlog"/>);
  const box=(await screen.findByText("3 phiếu còn tồn lúc 06:00")).closest("details")!;
  const pane=within(box);
  const rows=()=>pane.getAllByRole("listitem").map(el=>el.textContent);
  expect(rows()).toHaveLength(3);
  fireEvent.click(pane.getByRole("button",{name:"Chờ nhận · 1"}));
  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toContain(id);
  if(variant==="bad deadlines" || variant==="legacy"){
    expect(pane.queryByText(/Quá hạn/)).toBeNull();
    pane.getByText("Chưa đủ dữ liệu hạn phản hồi.");
  }else{
    fireEvent.click(pane.getByRole("button",{name:"Quá hạn · 1"}));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Thu ngân · Quá hạn");
    expect(rows()[0]).toContain("Từ ngày trước");
  }
  if(variant==="bad categories" || variant==="legacy"){
    expect(pane.queryByText(/Khiếu nại/)).toBeNull();
    pane.getByText("Chưa đủ dữ liệu phân loại.");
  }else{
    fireEvent.click(pane.getByRole("button",{name:"Khiếu nại · 1"}));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain(assigned);
    expect(rows()[0]).toContain("Khiếu nại · Sự kiện 204");
    if(variant==="ok") expect(rows()[0]).toContain("Thu ngân · Còn hạn");
  }
  fireEvent.click(pane.getByRole("button",{name:"Tất cả · 3"}));
  expect(rows()).toHaveLength(3);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("shows complaint sources only for open cases at cutoff", async () => {
  rpc.mockResolvedValueOnce({data:{...data,openCategories:{[id]:{kind:"complaint",event:"201"}}}});
  render(panel());
  load();
  await screen.findByText("Khiếu nại còn mở lúc 06:00 · 1 · Chờ nhận 1 · Chưa phân loại 0");
  expect(screen.getByText("Phiếu "+id+" · Khiếu nại · Sự kiện 201")).toBeTruthy();
});
it.each([undefined,{}, {[id]:{kind:"complaint",event:201}}])("keeps incomplete classification separate from zero (%j)", async openCategories => {
  rpc.mockResolvedValueOnce({data:{...data,openCategories}});
  render(panel());
  load();
  await screen.findByText("Chưa đủ dữ liệu phân loại phiếu còn mở");
  expect(screen.getByText("1 giờ 1 phút")).toBeTruthy();
});

it("keeps seven-day cohorts separate from today's replies and rejects reused delivery IDs",async()=>{
  const first=crypto.randomUUID(), second=crypto.randomUUID(), third=crypto.randomUUID();
  const privateCampaigns={accepted:[id],accounts:[id],responded:[]};
  const privateFollowup=[
    {day:"2026-11-30",complete:false,accepted:[first,second],accounts:[first],responded:[second]},
    {day:"2026-11-24",complete:true,accepted:[third],accounts:[third],responded:[]},
  ];
  const view=render(panel());
  rpc.mockResolvedValueOnce({data:{...data,privateCampaigns,privateFollowup}});
  load();
  expect((await screen.findByText(/2026-11-30 · 1\/1 tài khoản · 100%/)).textContent).toContain("Đang theo dõi");
  expect(screen.getByText(/2026-11-24 · 0\/1 tài khoản · 0%/).textContent).toContain("Đủ 7 ngày");
  expect(screen.getByText(/Phản hồi trực tiếp · 0 tài khoản · 0%/)).toBeTruthy();
  expect(screen.getByText("Phản hồi đầu tiên · "+second)).toBeTruthy();
  view.rerender(panel("b"));
  rpc.mockResolvedValueOnce({data:{...data,privateCampaigns,
    privateFollowup:[privateFollowup[0],{...privateFollowup[0],day:"2026-11-29"}]}});
  load();
  await screen.findByText("Chưa xác minh được số liệu. Vui lòng thử lại.");
});

it.each([false,true])("Telegram shortcut separates private lookups from accounts, conflicting sources %s",async conflict=>{
  const meal=crypto.randomUUID(),trip=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,privateLookups:{
    accounts:[id,trip],ticket:[id],food:[conflict?id:meal],journey:[trip],
  }}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="lookups"/>);
  if(conflict) {
    await screen.findByText("Tra cứu riêng · Cần đối soát mã sự kiện.");
    expect(screen.queryByRole("button",{name:/Tra cứu riêng/})).toBeNull();
    return;
  }
  const panel=await screen.findByRole("region",{name:"Tra cứu riêng"});
  await waitFor(()=>expect(document.activeElement).toBe(panel));
  const groups=[...panel.querySelectorAll("details")];
  expect(groups.map(row=>row.open)).toEqual([true,true,true,true]);
  expect(groups.map(row=>[...row.querySelectorAll("li")].map(el=>el.textContent))).toEqual([[id,trip],[id],[meal],[trip]]);
  groups.forEach(row=>{row.open=false});
  const scroll = vi.fn();
  panel.scrollIntoView = scroll;
  fireEvent.click(screen.getByRole("button",{name:"Tra cứu riêng · 3 lượt"}));
  expect(scroll).toHaveBeenCalledWith({block:"start",behavior:"instant"});
  expect(panel.classList.contains("scroll-mt-24")).toBe(true);
  expect(groups.every(row=>row.open)).toBe(true);
  expect(rpc.mock.calls).toEqual([["assistant_support_version",{p_club:"a",p_day:day,p_revision:1}]]);
});

it("Telegram shortcut opens model cost sources at the pinned revision", async()=>{
  const second=crypto.randomUUID(),turn=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,
    activity:{...data.activity,answers:["882:1","882:2","882:3"]},
    feedback:{...data.feedback,resolved:["882:1"]},verifiedCases:{[crypto.randomUUID()]:"882:1"},
    standaloneCases:{[id]:{source:"882:1",outcome:"verified"},[second]:{source:"882:2",outcome:"open"}},
    chatDay:{roots:{[id]:id,[second]:id},turns:1},
    intakeUsage:{
      [id]:{source:"882:1",request:crypto.randomUUID(),state:"no_hold",day:null,micros:"0"},
      [second]:{source:"882:2",request:crypto.randomUUID(),state:"no_hold",day:null,micros:"0"},
    },
    directTurns:{"882:3":{case:id,parent:"882:1",request:turn,state:"used",day,micros:"9"}},
  }});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="model-costs"/>);
  const panel=await screen.findByRole("region",{name:"Chi phí câu hỏi mở đầu"});
  await waitFor(()=>expect(document.activeElement).toBe(panel));
  expect(panel.querySelectorAll("details[open]")).toHaveLength(3);
  for(const marker of ["Mã đối soát · "+turn,"Bình quân trên 2 yêu cầu · 0,000005 USD",
    "Bình quân trên 1 hội thoại Telegram · 0,000009 USD"])within(panel).getByText(marker);
  expect(rpc.mock.calls).toEqual([["assistant_support_version",{p_club:"a",p_day:day,p_revision:1}]]);
});

it.each(["served","support"] as const)("Telegram shortcut distinguishes %s receipt sources",async sourceGroup=>{
  const lookup=crypto.randomUUID(),shared=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,
    activity:{contacts:["882:1","882:2"],answers:["882:1","882:2"],offers:[],decisions:[],clarifications:[],unconfirmed:[]},
    ...(sourceGroup==="support" ? {supportAccepted:["882:1","882:2"]} : {
      privateLookups:{accounts:[lookup],ticket:[lookup],food:[shared],journey:[]},
      telegramServed:{supportOnly:["882:1"],lookupOnly:[lookup],both:[{support:"882:2",lookup:shared}]},
    }),
  }});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup={sourceGroup}/>);
  const target=await screen.findByText(sourceGroup==="served"?"Telegram đã nhận phản hồi cho 3 tài khoản":"Mã phản hồi đại diện");
  expect(rpc.mock.calls).toEqual([["assistant_support_version",{p_club:"a",p_day:day,p_revision:1}]]);
  const panel=target.closest("[data-morning]")!;
  await waitFor(()=>expect(document.activeElement).toBe(sourceGroup==="served"?panel:target));
  expect(panel.matches("details[open]") || panel.querySelectorAll("details[open]").length===3).toBe(true);
  expect([...panel.querySelectorAll("li")].map(x=>x.textContent))
    .toEqual(sourceGroup==="served"?["882:1",lookup,"882:2 · "+shared]:["882:1","882:2"]);
});

it("Telegram invitations shortcut opens sent receipts separately from late ratings",async()=>{
  rpc.mockResolvedValueOnce({data:{...data,feedback:{resolved:[],unresolved:["882:1"],ratings:{"882:1":1},csat:1},
    invitations:{sent:["882:4"],unknown:["882:5"],confirmed:[],unresolved:[],rated:[]}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="invitations"/>);
  const panel=await screen.findByRole("region",{name:"Phản hồi theo lời mời đánh giá"});
  await waitFor(()=>expect(document.activeElement).toBe(panel));
  expect(Array.from(panel.querySelectorAll("details[open] li"),el=>el.textContent)).toEqual([
    "882:4 · Chưa trả lời","882:5 · Chưa xác minh lời mời"]);
  expect(document.querySelector('[data-morning="ratings"] details[open]')).toBeNull();
});

it("Telegram ratings shortcut opens only the rating-day sources",async()=>{
  rpc.mockResolvedValueOnce({data:{...data,feedback:{resolved:["882:1"],unresolved:["882:2"],
    ratings:{"882:1":5,"882:3":2},csat:3.5}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="ratings"/>);
  const panel=await screen.findByRole("region",{name:"Điểm hài lòng của khách"});
  await waitFor(()=>expect(document.activeElement).toBe(panel));
  expect(panel.querySelectorAll("details[open]")).toHaveLength(2);
  expect(Array.from(panel.querySelectorAll("li"),el=>el.textContent)).toEqual([
    "882:3 · Chưa xác nhận","882:1 · Đã giải quyết"]);
});

it("Telegram shortcut splits paid and unpaid initial and repeat bot entries from manual entries",async()=>{
  const [first,again,other,manual]=Array.from({length:4},()=>crypto.randomUUID());
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,
    created:[first,again,other,manual],players:[first,other],paid:[first,again,manual],
    bot:[first,again,other],reentries:[again,manual]}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="bot-entries"/>);
  const summary=await screen.findByText("Đăng ký qua bot · 3 lượt");
  await waitFor(()=>expect(document.activeElement).toBe(summary));
  const list=summary.closest("details")!;
  expect(list.open).toBe(true);
  expect(list.textContent).toContain("Lần đầu · 2 lượt · Thu đủ 1");
  expect(list.textContent).toContain("Re-entry · 1 lượt · Thu đủ 1");
  expect(list.textContent).not.toContain(manual);
  expect(Array.from(list.querySelectorAll("li"),x=>x.textContent)).toEqual([
    "Thu đủ · "+first,"Chưa ghi nhận thu đủ · "+other,"Thu đủ · "+again]);
});

it.each(["seat-paid","seat-bot","seat-seated","seat-history","seat-refunded","seat-closed"] as const)("Telegram shortcut distinguishes %s in the paid cohort",async sourceGroup=>{
  const [seated,refunded,closed,unpaid,receipt,assignment]=Array.from({length:6},()=>crypto.randomUUID());
  const paid=[seated,refunded,closed];
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,
    created:[...paid,unpaid],players:[seated],paid,bot:[seated,unpaid],
    seatCheck:{asOf:data.generatedAt,states:{[seated]:"seated",[refunded]:"refunded",[closed]:"closed"},
      botPaid:[seated],history:{[closed]:{at:data.generatedAt,assignment,receipt}}}}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup={sourceGroup}/>);
  await screen.findByText(/Bản 1 · Lịch sử/);
  const target=await waitFor(()=>{
    const list=document.querySelector('details[open][data-morning="'+sourceGroup+'"]');
    expect(list).not.toBeNull();
    return list!;
  });
  expect(document.activeElement).toBe(target.querySelector("summary"));
  expect(document.querySelectorAll("details[open][data-morning]")).toHaveLength(1);
  const expected={"seat-paid":paid,"seat-bot":[seated],"seat-history":[closed,assignment,receipt],
    "seat-seated":[seated],"seat-refunded":[refunded],"seat-closed":[closed]}[sourceGroup];
  for (const ref of [...paid,unpaid,assignment,receipt]) expect(target.textContent?.includes(ref)).toBe(expected.includes(ref));
});

it.each(["club-open","backlog","seat-waiting","case-open","case-verified","case-staff","case-unknown","orders","seat-review"] as const)("Telegram shortcut opens only the pinned %s list", async sourceGroup=>{
  const dayReview=crypto.randomUUID(), newOpen=crypto.randomUUID();
  rpc.mockClear();
  rpc.mockResolvedValueOnce({data:{...data,
    aiBacklog:{[dayReview]:{source:"882:9",status:"open",carried:true},[newOpen]:{source:"882:1",status:"open",carried:false}},
    activity:{contacts:["882:1"],answers:["882:1","882:2"],offers:["882:3"],decisions:[],clarifications:[],unconfirmed:["882:4"]},
    feedback:{resolved:["882:2"],unresolved:[],ratings:{},csat:null},
    verifiedCases:{[crypto.randomUUID()]:"882:2"},
    standaloneCases:Object.fromEntries(["open","verified","staff","unknown"].map((outcome,i)=>
      [i===0?newOpen:crypto.randomUUID(),{source:"882:"+(i+1),outcome}])),
    bookings:{rooms:{},rides:[],review:[],journeys:{}},
    food:{created:[],paid:[],shipped:[],cancelled:[]},
    registrations:{...data.registrations,
    created:[id,dayReview],players:[id],bot:[id],paid:[id,dayReview],
    seatCheck:{asOf:data.generatedAt,states:{[id]:"waiting",[dayReview]:"review"},botPaid:[id]}}}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup={sourceGroup}/>);
  await screen.findByText(/Bản 1 · Lịch sử/);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("assistant_support_version",{p_club:"a",p_day:day,p_revision:1});
  await waitFor(()=>expect(document.querySelector(`details[open][data-morning="${sourceGroup}"]`)).not.toBeNull());
  if (sourceGroup==="orders") await waitFor(()=>expect(document.querySelector('details[data-morning="orders"] li')?.textContent).toBe(id));
  for (const key of ["club-open","backlog","seat-waiting","case-open","case-verified","case-staff","case-unknown","orders","seat-review"]) {
    const group=document.querySelector<HTMLDetailsElement>(`details[data-morning="${key}"]`);
    expect(group?.open).toBe(key===sourceGroup);
    if(group?.open) expect(document.activeElement).toBe(group.querySelector("summary"));
  }
});

it.each(["denied","revision","day"])("Telegram shortcut rejects %s without opening latest",async mode=>{
  rpc.mockResolvedValueOnce(mode==="denied" ? {status:403} : {data:{...data,
    ...(mode==="revision"?{revision:2}:{day:"2026-12-02"})}});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup="backlog"/>);
  await screen.findByText(mode==="denied"?/Quyền xem báo cáo đã thay đổi/:/Chưa xác minh được số liệu/);
  expect(document.querySelector("[data-morning]")).toBeNull();
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(["assistant_support_version"]);
});

it("opens a period source at its exact revision even after a correction",async()=>{
  rpc.mockResolvedValueOnce({data});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1}/>);
  fireEvent.click(screen.getByText("Xem báo cáo CSKH · Bản 1"));
  await screen.findByText(/Bản 1 · Lịch sử/);
  expect(rpc).toHaveBeenCalledWith("assistant_support_version",{p_club:"a",p_day:day,p_revision:1});
  expect(screen.queryByText("Điều chỉnh báo cáo CSKH")).toBeNull();
});

it.each(["closed", "old", "outside", "duplicate", "future"])("distinguishes historic seat proof from a current seat · %s", async mode => {
  render(panel());
  const second = crypto.randomUUID();
  const proof = { assignment: crypto.randomUUID(), receipt: crypto.randomUUID(),
    at: mode === "future" ? "2030-01-01T00:00:00Z" : data.generatedAt };
  const history = mode === "old" ? undefined : {
    [mode === "outside" ? crypto.randomUUID() : id]: proof,
    ...(mode === "duplicate" ? { [second]: proof } : {}),
  };
  rpc.mockResolvedValueOnce({ data: { ...data, registrations: {
    ...data.registrations, created: [id, second], paid: [id, second], bot: [id],
    seatCheck: { asOf: data.generatedAt, states: { [id]: "closed", [second]: "waiting" }, botPaid: [id], history },
  } } });
  load();
  await screen.findByText("Có ghế đã xác minh · 0");
  if (mode === "closed") {
    fireEvent.click(screen.getByText("Có chứng từ từng xếp ghế · 1/2 lượt thu đủ"));
    expect(screen.getByText(new RegExp(proof.receipt))).toBeTruthy();
    expect(screen.getByText(/Còn 1 lượt chưa xác minh/)).toBeTruthy();
  } else {
    expect(screen.getByText("Chưa có dữ liệu lịch sử xếp ghế.")).toBeTruthy();
    expect(screen.queryByText(new RegExp(proof.receipt))).toBeNull();
  }
});

it.each(["valid", "empty", "historical", "duplicate", "late", "early", "people", "visits", "emptyGroup"])(
  "checks entry check-in evidence independently of registration counts · %s", async mode => {
    render(panel());
    const first = { entry: crypto.randomUUID(), tour: id, at: data.start };
    const second = { entry: mode === "duplicate" ? first.entry : crypto.randomUUID(), tour: crypto.randomUUID(),
      at: mode === "late" ? data.endExclusive : mode === "early" ? "2026-11-30T22:59:59Z" : "2026-12-01T22:59:59.999999Z" };
    const third = { entry: crypto.randomUUID(), tour: id, at: data.start };
    const entryCheckins = mode === "historical" ? undefined : mode === "empty"
      ? { people: 0, visits: 0, groups: [] }
      : { people: mode === "people" ? 1 : 2, visits: mode === "visits" ? 2 : 3,
        groups: mode === "emptyGroup" ? [[first, second, third], []] : [[first, second], [third]] };
    rpc.mockResolvedValueOnce({ data: { ...data, entryCheckins } });
    load();
    if (mode === "valid") {
      fireEvent.click(await screen.findByText("Check-in giải trong ngày · 2 người · 3 lượt"));
      expect(screen.getByText("Người chơi 1 · 2 lượt")).toBeTruthy();
      expect(screen.getByText("Người chơi 2 · 1 lượt")).toBeTruthy();
      const links = screen.getAllByText(/ · Xem mã$/);
      expect(links).toHaveLength(3);
      [first, second, third].forEach((row, index) => {
        fireEvent.click(links[index]);
        const item = links[index].closest("details");
        expect(item?.open).toBe(true);
        expect(item?.textContent).toContain(row.tour);
        expect(item?.textContent).toContain(row.entry);
      });
    } else {
      await screen.findByText(mode === "empty" ? "Check-in giải · Chưa ghi nhận lượt hợp lệ" : "Check-in giải · Chưa có dữ liệu");
      expect(screen.queryByText(new RegExp(first.entry))).toBeNull();
    }
    expect(screen.getByText("Đăng ký giải")).toBeTruthy();
  },
);

it.each(["shared","separate","legacy","missing","inflated","malformed"])("pickup slots · %s",async mode=>{
  render(panel());
  const slot=crypto.randomUUID(),other=crypto.randomUUID();
  const orders=[slot,mode==="separate"?other:slot].map((pickup,i)=>({
    id:crypto.randomUUID(),journey:crypto.randomUUID(),used:data.start,kind:"ride",first:true,firstOfKind:true,
    ...(mode==="legacy" || mode==="missing" && i ? {} : {pickup:mode==="malformed"?"invalid":pickup}),
  }));
  rpc.mockResolvedValueOnce({data:{...data,serviceUsage:{accounts:2,rides:2,rooms:0,
    rideAccounts:2,roomAccounts:0,bothServices:0,orders,
    ...(mode==="legacy"?{}:{rideSlots:["inflated","separate"].includes(mode)?2:1})}}});
  load();
  await screen.findByText("Tài khoản lên xe · 2");
  if(mode==="shared" || mode==="separate"){
    const line=screen.getByText("Lịch đón có xác nhận lên xe · "+(mode==="shared"?1:2));
    fireEvent.click(line);
    const rows=line.closest("details")!.querySelectorAll("li");
    expect(rows.length).toBe(mode==="shared"?1:2);
    for(const order of orders) expect([...rows].some(row=>row.textContent?.includes(order.id) &&
      row.textContent.includes(order.pickup!))).toBe(true);
  } else {
    expect(screen.queryByText(/Lịch đón có xác nhận lên xe ·/)).toBeNull();
    expect(screen.getByText("Chưa đủ dữ liệu tách lịch đón.")).toBeTruthy();
  }
});

it.each(["valid", "noOverlap", "old", "missing", "mismatch", "badFirst", "wrongOverlap"])(
  "counts individual accounts per verified service · %s", async mode => {
    render(panel());
    const split = mode === "noOverlap";
    const room = { id, journey: id, kind: "room", first: true, firstOfKind: true, used: data.start };
    const ride = { ...room, id: crypto.randomUUID(), kind: "ride", first: split, firstOfKind: mode !== "badFirst" };
    const next = { ...ride, id: crypto.randomUUID(), first: false, firstOfKind: mode === "missing" ? undefined : mode === "badFirst" };
    const counts = mode === "old" ? {} : {
      roomAccounts: 1, rideAccounts: mode === "mismatch" ? 2 : 1, bothServices: split || mode === "wrongOverlap" ? 0 : 1,
    };
    rpc.mockResolvedValueOnce({ data: { ...data, serviceUsage: {
      accounts: split ? 2 : 1, rooms: 1, rides: 2, orders: [room, ride, next], ...counts,
    } } });
    load();
    await screen.findByText(/tài khoản · 1 đơn nhận phòng · 2 đơn lên xe/);
    if (split || mode === "valid") {
      const line = screen.getByText("Tài khoản lên xe · 1");
      fireEvent.click(line);
      expect(line.closest("details")?.textContent).toContain(ride.id);
      expect(line.closest("details")?.textContent).not.toContain(next.id);
      expect(screen.getByText("Dùng cả hai dịch vụ · " + (split ? 0 : 1))).toBeTruthy();
    } else {
      expect(screen.getByText(/Chưa đủ dữ liệu tách tài khoản/)).toBeTruthy();
      expect(screen.queryByText(/Tài khoản lên xe ·/)).toBeNull();
    }
  },
);

it.each(["valid", "missing", "empty", "late", "duplicate", "reused"])("matches night proof to its operating day · %s", async mode => {
  render(panel());
  const first = { proof: crypto.randomUUID(), slot: id, order: crypto.randomUUID(), start: data.start };
  const second = { ...first, proof: mode === "reused" ? first.proof : crypto.randomUUID(),
    order: mode === "duplicate" ? first.order : crypto.randomUUID(), start: mode === "late" ? data.endExclusive : data.start };
  const roomNightsUsed = mode === "missing" ? undefined : mode === "empty" ? [] : [first, second];
  rpc.mockResolvedValueOnce({ data: { ...data, roomNightsUsed } });
  load();
  if (mode === "valid") {
    fireEvent.click(await screen.findByText("Đêm lưu trú đã xác minh · 2"));
    expect(screen.getByText(first.proof)).toBeTruthy();
    expect(screen.getByText(second.order)).toBeTruthy();
  } else {
    await screen.findByText(mode === "empty" ? "Chưa có đêm lưu trú được xác minh." : "Đêm lưu trú · Chưa có dữ liệu đối chiếu");
    expect(screen.queryByText(first.proof)).toBeNull();
  }
});

it.each(["valid", "missing", "empty", "late", "duplicate", "mismatch", "wrong rate"])("room capacity · %s", async mode => {
  render(panel());
  const order = crypto.randomUUID();
  const slot = { id, capacity: 3, reserved: 1, start: mode === "late" ? data.endExclusive : data.start,
    orders: mode === "mismatch" ? [] : [order] };
  const slots = mode === "duplicate" ? [slot, slot] : mode === "empty" ? [] : [slot];
  const roomAllotment = mode === "missing" ? undefined : { matched: true, capacity: slots.length * 3,
    reserved: slots.length, percent: !slots.length ? null : mode === "wrong rate" ? 33 : 33.3, slots };
  rpc.mockResolvedValueOnce({ data: { ...data, roomAllotment } });
  load();
  if (mode === "valid") {
    fireEvent.click(await screen.findByText("Quỹ phòng đã đặt · 1/3 đêm (33,3%)"));
    expect(screen.getByText("Mã đơn · " + order)).toBeTruthy();
  } else if (mode === "missing") await screen.findByText("Quỹ phòng · Chưa có dữ liệu đối chiếu");
  else await screen.findByText(mode === "empty" ? /Quỹ phòng đã đặt · Không có quỹ/ : /Quỹ phòng.*Cần đối chiếu/);
});

it.each(["valid", "duplicate", "missing"])("requires separate assisted F&B receipts · %s", async mode => {
  const source = { ...saleSource, order: mode === "duplicate" ? saleSource.order : crypto.randomUUID(),
    payment: crypto.randomUUID(), cancel: crypto.randomUUID(), ticket: crypto.randomUUID(),
    reply: mode === "missing" ? undefined : crypto.randomUUID() };
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, foodSales: saleReport,
    assistedFoodSales: { ...saleReport, sources: [source] } } });
  load();
  if (mode === "valid") {
    await screen.findByText("Phiếu hỗ trợ · " + source.ticket);
    expect(screen.getByText("Phản hồi nhân viên · " + source.reply)).toBeTruthy();
    expect(screen.getAllByText("Giảm trừ do hủy · 120.000 ₫")).toHaveLength(2);
  } else if (mode === "duplicate") {
    await screen.findByText(/chứng từ trùng giữa hai nguồn/);
    expect(screen.queryByText(/Giảm trừ do hủy ·/)).toBeNull();
  } else await screen.findByText("Chưa đối soát được doanh thu F&B có AI hỗ trợ.");
});

it("keeps pending flight work separate from daily registration sales", async () => {
  const item = { registration: id, tour: "22222222-2222-4222-8222-222222222222",
    reference: "VINREG12345678", bot: true, endedAt: data.start };
  const other = { ...item, registration: "33333333-3333-4333-8333-333333333333", bot: false, reference: null };
  for (const [items, label] of [
    [[item, other], "2 đăng ký cần kiểm tra · Bot tạo 1"],
    [[], "Không còn đăng ký chờ ở các lượt đấu đã kết thúc"],
    [[item, item], "Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu"],
    [[{ ...item, endedAt: "2026-12-03T08:00:00Z" }], "Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu"],
    [undefined, "Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu"],
  ] as const) {
    rpc.mockResolvedValueOnce({ data: { ...data, flightReview: items && { items, asOf: data.generatedAt } } });
    const view = render(panel());
    fireEvent.click(screen.getByRole("button", { name: "Xem báo cáo CSKH" }));
    const row = await screen.findByText(label, { exact: false });
    if (items?.length === 2 && items[1] === other) {
      fireEvent.click(row);
      expect(screen.getByText("VINREG12345678")).toBeInTheDocument();
      expect(screen.getByText(other.registration)).toBeInTheDocument();
      expect(screen.getByText(/Không yêu cầu khách chuyển thêm tiền/)).toBeInTheDocument();
    } else expect(screen.queryByText("VINREG12345678")).not.toBeInTheDocument();
    view.unmount();
  }
});

it.each(["waiting","assigned","closed","missing","duplicate","child","conflict","legacy"])(
  "counts a new handoff once and excludes old tickets · %s", async variant => {
    const root = crypto.randomUUID(), next = crypto.randomUUID(), other = crypto.randomUUID();
    const req = crypto.randomUUID(), second = crypto.randomUUID();
    const waiting = variant === "waiting" ? [id,next] : [id];
    const assigned = variant === "assigned" ? [next] : [];
    const closed = [root,other,...(waiting.length === 1 && !assigned.length ? [next] : []),
      ...(variant === "conflict" ? [id] : [])];
    const links = {[req]:root,[second]:other};
    rpc.mockResolvedValueOnce({data:{ ...data, opened:3, closed:closed.length, assigned:assigned.length,
      waiting:waiting.length, backlog:waiting.length+assigned.length,
      activity:{...data.activity,offers:["882:2","882:3"],unconfirmed:["882:4"]},
      sources:{...data.sources,opened:[root,next,other],waiting,assigned,closed},
      staffRequestRoots:{[root]:root,[next]:root,[other]:other},
      standaloneCases:{[req]:{source:"882:2",outcome:"staff"},[second]:{source:"882:3",outcome:"staff"},
        [crypto.randomUUID()]:{source:"882:1",outcome:"open"},[crypto.randomUUID()]:{source:"882:4",outcome:"unknown"}},
      intakeHandoffs:variant==="legacy"?undefined:variant==="missing"?{[req]:root}:
        variant==="duplicate"?{...links,[second]:root}:variant==="child"?{...links,[req]:next}:links,
    }});
    render(panel());
    load();
    await screen.findByText("4 yêu cầu độc lập qua Telegram");
    if (!["waiting","assigned","closed"].includes(variant)) {
      expect(screen.getByText("Trạng thái sau chuyển · Chưa đủ dữ liệu")).toBeTruthy();
      expect(screen.queryByText(/Yêu cầu mới còn mở đã xác định/)).toBeNull();
      return;
    }
    const heading = screen.getByText("Yêu cầu mới còn mở đã xác định · "+(variant==="closed"?1:2));
    fireEvent.click(heading);
    const list = within(heading.closest("details")!);
    expect(list.getByText("Phía AI · Nguồn 882:1")).toBeTruthy();
    expect(list.queryByText(/882:3|882:4/)).toBeNull();
    expect(list.queryByText(new RegExp(root))).toBeNull();
    expect(Boolean(list.queryByText(new RegExp(next)))).toBe(variant!=="closed");
    fireEvent.click(screen.getByText("Đã chuyển nhân viên · 2 (50%)"));
    expect(screen.getAllByText("Phiếu gốc · Đã đóng").map(el => el.textContent)).toEqual([
      "Phiếu gốc · Đã đóng"+root, "Phiếu gốc · Đã đóng"+other,
    ]);
    expect(screen.getByText("Phiếu tiếp nối · "+
      (variant==="closed"?"Đã đóng":variant==="waiting"?"Chờ nhận":"Đang xử lý")).textContent).toContain(next);
  });

it.each(["quiet", "missing activity", "missing verified", "missing roots", "untracked", "unconfirmed", "conflict"])(
  "separates a quiet day from incomplete intake with old backlog · %s", async variant => {
    const empty = {...data.activity, contacts:[], answers:[]};
    rpc.mockResolvedValueOnce({data:{ ...data,
      activity: variant==="missing activity"?undefined:variant==="untracked"?data.activity:
        variant==="unconfirmed"?{...empty,contacts:["882:1"],unconfirmed:["882:1"]}:empty,
      verifiedCases: variant==="missing verified"?undefined:{},
      staffRequestRoots: variant==="missing roots"?undefined:{},
      ...(variant==="conflict"?{closed:1,sources:{...data.sources,closed:[id]}}:{}),
    }});
    render(panel());
    load();
    if (variant==="conflict") {
      await screen.findByText("Phiếu tồn lúc 06:00 · Cần đối chiếu trạng thái phiếu");
      expect(screen.queryByText(compareLabel)).toBeNull();
    } else await screen.findByText("1 phiếu còn tồn lúc 06:00");
    const zero = screen.queryByText("0 yêu cầu độc lập qua Telegram");
    const unavailable = screen.queryByText("Yêu cầu độc lập qua Telegram · Chưa đủ dữ liệu");
    expect(Boolean(zero)).toBe(variant==="quiet");
    expect(Boolean(unavailable)).toBe(variant!=="quiet");
    expect(Boolean(screen.queryByText(/Không có yêu cầu mới để tính tỷ lệ xử lý/))).toBe(variant==="quiet");
    expect(screen.queryByText(/Còn mở phía AI · 0/)).toBeNull();
  });

const compareLabel = "Kiểm tra phản hồi của phiếu tồn lúc 06:00";
const currentRow = {id,dept:"support",revision:null,zone:null,opened_at:data.start,
  due:null,overdue:null,destinations:["cashier"]};
it("compares only cutoff tickets to the current queue and preserves all frozen counts", async () => {
  const assigned=crypto.randomUUID(), later=crypto.randomUUID();
  const queue={club:"a",asOf:data.generatedAt,pending:[currentRow,
    {...currentRow,id:later,opened_at:data.endExclusive,dept:"floor",destinations:[]}]};
  rpc.mockResolvedValueOnce({data:{...data,assigned:1,backlog:2,opened:1,
    sources:{...data.sources,assigned:[assigned],opened:[assigned]}}})
    .mockResolvedValueOnce({data:queue}).mockResolvedValueOnce({data:queue});
  render(panel());
  load();
  const header=await screen.findByText("2 phiếu còn tồn lúc 06:00");
  fireEvent.click(header);
  const list=within(header.closest("details")!);
  expect(list.getByText("Chờ nhận · Từ ngày trước").closest("li")?.textContent).toContain(id);
  expect(list.getByText("Đang xử lý · Mở trong ngày").closest("li")?.textContent).toContain(assigned);
  fireEvent.click(screen.getByText(compareLabel));
  await screen.findByText("Còn chờ phản hồi đầu tiên · 1/2 phiếu tồn lúc 06:00 · Bản 1");
  expect(rpc).toHaveBeenLastCalledWith("assistant_sla_queue",{p_club:"a"});
  expect(screen.queryByText(/Điều hành sảnh · 0 quá hạn/)).toBeNull();
  expect(screen.getByText("CSKH · 0 quá hạn · 1 đang chờ")).toBeTruthy();
  fireEvent.click(screen.getByText("Xem hạn phản hồi hiện tại"));
  await screen.findByText("Điều hành sảnh · 0 quá hạn · 1 đang chờ");
  expect(screen.queryByText(/Còn chờ phản hồi đầu tiên/)).toBeNull();
  expect(header.isConnected).toBe(true);
});
it.each(["stale","club","late","denied","empty"])("checks live evidence against the snapshot · %s",async variant=>{
  rpc.mockResolvedValueOnce({data}).mockResolvedValueOnce(variant==="denied"?{status:403,error:{}}:{data:{
    asOf:variant==="stale"?data.start:data.generatedAt,club:variant==="club"?"b":"a",
    pending:variant==="empty"?[]:[{...currentRow,opened_at:variant==="late"?data.endExclusive:data.start}],
  }});
  render(panel());
  load();
  fireEvent.click(await screen.findByText(compareLabel));
  if(variant==="denied"){
    await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
    expect(screen.queryByText("1 phiếu còn tồn lúc 06:00")).toBeNull();
  }else if(variant==="empty"){
    await screen.findByText(/Còn chờ phản hồi đầu tiên · 0\/1/);
    expect(screen.getByText(/Phiếu vắng mặt có thể/)).toBeTruthy();
    expect(screen.getByText("1 phiếu còn tồn lúc 06:00")).toBeTruthy();
  }else{
    await screen.findByText(/Chưa tải được hạn phản hồi/);
    expect(screen.queryByText(/Còn chờ phản hồi đầu tiên/)).toBeNull();
  }
});

it.each(["settled","pending","missing","wrong-source","duplicate","bad-zero","legacy","unknown"])(
  "opening cost evidence within a frozen Telegram cohort · %s",async mode=>{
    const second=crypto.randomUUID(), request=crypto.randomUUID();
    const pending=mode==="pending";
    const first={source:"882:1",request,day:"2026-11-30",state:"used",micros:"5"};
    const other={source:mode==="wrong-source"?"881:2":"882:2",request:mode==="duplicate"?request:crypto.randomUUID(),
      day:pending?day:null,state:pending?"pending":mode==="unknown"?"unknown":"no_hold",
      micros:pending?null:mode==="bad-zero"?"1":"0"};
    rpc.mockResolvedValueOnce({data:{...data,
      activity:{...data.activity,answers:["882:1","882:2"]},
      feedback:{...data.feedback,resolved:["882:1"]},verifiedCases:{[crypto.randomUUID()]:"882:1"},
      standaloneCases:{[id]:{source:"882:1",outcome:"verified"},[second]:{source:"882:2",outcome:"open"}},
      intakeUsage:mode==="legacy"?undefined:mode==="missing"?{[id]:first}:{[id]:first,[second]:other},
    }});
    render(panel());
    load();
    await screen.findByText("2 yêu cầu độc lập qua Telegram");
    if(mode==="settled" || pending){
      expect(screen.getByText("Mỗi yêu cầu · "+(pending?"Chờ đối soát":"0,000003 USD"))).toBeTruthy();
      expect(screen.getByText("Khách xác nhận AI đã giải quyết · 0,000005 USD/yêu cầu")).toBeTruthy();
      expect(screen.getByText(pending?"Chưa rõ · 1/2":"Không ghi nhận gọi model · 1/2 (50%)")).toBeTruthy();
      expect(screen.getByText("Ngày giữ ngân sách · 2026-11-30")).toBeTruthy();
      expect(screen.getByText("Mã đối soát · "+request)).toBeTruthy();
    }else{
      expect(screen.queryByText(/Mỗi yêu cầu ·/)).toBeNull();
      expect(screen.queryByText("Mã đối soát · "+request)).toBeNull();
      if(mode!=="legacy")expect(screen.getByText("Chi phí câu hỏi mở đầu · Chưa đủ dữ liệu")).toBeTruthy();
    }
  },
);

it.each(["together","separate","pending","opening-only","missing","wrong-count","foreign","cycle","legacy"])(
  "groups Telegram costs by frozen chat evidence · %s",async mode=>{
    const second=crypto.randomUUID();
    const first={source:"882:1",request:crypto.randomUUID(),day,state:"used",micros:"9"};
    const other={source:mode==="foreign"?"883:2":"882:2",request:crypto.randomUUID(),day:null,state:"no_hold",micros:"0"};
    const roots:Record<string,string>={[id]:mode==="cycle"?second:id};
    if(mode!=="missing") roots[second]=mode==="separate"?second:id;
    const pending=mode==="pending";
    rpc.mockResolvedValueOnce({data:{...data,
      activity:{...data.activity,answers:[first.source,other.source,"882:3"]},
      standaloneCases:{[id]:{source:first.source,outcome:"open"},[second]:{source:other.source,outcome:"open"}},
      intakeUsage:{[id]:first,[second]:other},
      chatDay:mode==="legacy"?undefined:{roots,turns:mode==="opening-only"?0:mode==="wrong-count"?2:1},
      directTurns:mode==="opening-only"?undefined:{"882:3":{case:id,parent:first.source,request:crypto.randomUUID(),day,
        state:pending?"pending":"used",micros:pending?null:"4"}},
    }});
    render(panel());
    load();
    await screen.findByText("Mỗi yêu cầu · 0,000005 USD");
    const label="Chi phí theo hội thoại Telegram";
    if(["missing","foreign","wrong-count","cycle","legacy"].includes(mode)){
      expect(screen.queryByRole("region",{name:label})).toBeNull();
      return;
    }
    const region=within(screen.getByRole("region",{name:label}));
    const amount=pending?"Chờ đối soát":mode==="separate"?"0,000007 USD":mode==="opening-only"?"0,000009 USD":"0,000013 USD";
    expect(region.getByText("Bình quân trên "+(mode==="separate"?2:1)+" hội thoại Telegram · "+amount)).toBeTruthy();
    for(const ref of [id,second]) expect(region.getByText("Yêu cầu · "+ref)).toBeTruthy();
  },
);

it.each(["settled","pending-verified","pending-open","free","none","two-verified"])(
  "prices linked turns by verified request, never by message · %s",async mode=>{
    const second=crypto.randomUUID();
    const confirmed=mode==="none"?[]:mode==="two-verified"?["882:1","882:2"]:["882:1"];
    const base={day:null,state:"no_hold",micros:"0"};
    const first={...base,source:"882:1",request:crypto.randomUUID()};
    const other={...base,source:"882:2",request:crypto.randomUUID()};
    const turn={case:id,parent:first.source,request:crypto.randomUUID(),day,state:"used",micros:"5"};
    const child={...turn,parent:"882:3",request:crypto.randomUUID(),micros:"4"};
    const sibling={...base,case:second,parent:other.source,request:crypto.randomUUID(),state:"stopped",day};
    if(mode==="pending-open") Object.assign(sibling,{state:"pending",micros:null});
    if(mode==="pending-verified") Object.assign(child,{state:"pending",micros:null});
    if(mode==="free") turn.micros=child.micros="0";
    rpc.mockResolvedValueOnce({data:{...data,
      activity:{...data.activity,answers:["882:1","882:2","882:3","882:4","882:5"]},
      feedback:{...data.feedback,resolved:confirmed},
      verifiedCases:Object.fromEntries(confirmed.map(source=>[crypto.randomUUID(),source])),
      standaloneCases:{[id]:{source:first.source,outcome:confirmed.length?"verified":"open"},
        [second]:{source:other.source,outcome:confirmed.length===2?"verified":"open"}},
      intakeUsage:{[id]:first,[second]:other},
      directTurns:{"882:4":child,"882:3":turn,"882:5":sibling},
    }});
    render(panel());
    load();
    const region=within(await screen.findByRole("region",{name:"Chi phí gồm lượt hỏi tiếp"}));
    const amount=mode==="none"?"Không áp dụng":mode==="pending-verified"?"Chờ đối soát":
      mode==="free"?"0,000000 USD":mode==="two-verified"?"0,000005 USD":"0,000009 USD";
    expect(region.getByText("Bình quân trên "+confirmed.length+" yêu cầu khách xác nhận AI đã giải quyết · "+amount)).toBeTruthy();
    expect(region.getByText(mode==="pending-open"?"Tỷ lệ yêu cầu không gọi model · Chờ đối soát":
      "Không gọi model trong cả yêu cầu · 1/2 (50%)")).toBeTruthy();
  },
);

it.each(["linked","pending","duplicate","duplicate-opening","wrong-bot","cross-case","cycle","orphan","legacy"])(
  "direct turn costs keep the opening denominator · %s",async mode=>{
    const second=crypto.randomUUID(),key=crypto.randomUUID(),request=crypto.randomUUID();
    const first={source:"882:1",request,day,state:"used",micros:"5"};
    const other={source:"882:2",request:crypto.randomUUID(),day:null,state:"no_hold",micros:"0"};
    const follow={case:id,parent:mode==="cycle"?"882:4":"882:1",request:key,day,state:"used",micros:"1"};
    const child={case:mode==="cross-case"?second:id,parent:mode==="orphan"?"882:5":"882:3",
      request:mode==="duplicate"?key:mode==="duplicate-opening"?request:crypto.randomUUID(),day,
      state:mode==="pending"?"pending":"used",micros:mode==="pending"?null:"3"};
    rpc.mockResolvedValueOnce({data:{...data,
      activity:{...data.activity,answers:["882:1","882:2","882:3","882:4"]},
      standaloneCases:{[id]:{source:"882:1",outcome:"open"},[second]:{source:"882:2",outcome:"open"}},
      intakeUsage:{[id]:first,[second]:other},
      directTurns:mode==="legacy"?undefined:{[mode==="wrong-bot"?"883:4":"882:4"]:child,"882:3":follow},
    }});
    render(panel());
    load();
    await screen.findByText("Mỗi yêu cầu · 0,000003 USD");
    if(mode==="linked"||mode==="pending"){
      expect(screen.getByText("2 lượt hỏi tiếp · 1 yêu cầu")).toBeTruthy();
      expect(screen.getByText("Bình quân trên 2 yêu cầu · "+(mode==="linked"?"0,000005 USD":"Chờ đối soát"))).toBeTruthy();
      expect(screen.getByText("882:4 · Trả lời 882:3")).toBeTruthy();
      expect(screen.getByText("Mã đối soát · "+key)).toBeTruthy();
    }else{
      expect(screen.queryByText(/Bình quân trên 2 yêu cầu/)).toBeNull();
      expect(screen.queryByText("Mã đối soát · "+key)).toBeNull();
      if(mode!=="legacy")expect(screen.getByText("Lượt hỏi tiếp · Cần đối soát")).toBeTruthy();
    }
  },
);

it("groups paid bot registrations by state and excludes other channels and later payments", async () => {
  rpc.mockClear();
  const [waiting, desk, unpaid] = Array.from({ length: 3 }, () => crypto.randomUUID());
  rpc.mockResolvedValueOnce({data:{...data, registrations:{
    ...data.registrations, created:[id, waiting, desk, unpaid], players:[id],
    bot:[id, waiting, unpaid], paid:[id, waiting, desk],
    seatCheck:{asOf:data.generatedAt, states:{[id]:"seated",[waiting]:"waiting",[desk]:"waiting"}, botPaid:[waiting,id]},
  }}});
  render(panel());
  load();
  const group = within(await screen.findByRole("region", {name:"Đăng ký do bot tạo"}));
  expect(group.getByText("Thu đủ trước 06:00 · 2/3 lượt (66,7%)")).toBeTruthy();
  expect(group.getByText("Chờ ghế 1 · Cần kiểm tra 0")).toBeTruthy();
  fireEvent.click(group.getByText("Thu đủ qua bot · 2"));
  const rows = group.getAllByRole("listitem");
  expect(rows.map(row => row.textContent)).toEqual([waiting,id]);
  expect(group.getByText("Chờ ghế · 1").parentElement?.textContent).toContain(waiting);
  expect(group.getByText("Có ghế · 1").parentElement?.textContent).toContain(id);
  expect(screen.getByText("Đã thu đủ, đang chờ ghế · 2")).toBeTruthy();
  const morning=within(screen.getByRole("navigation",{name:"Tóm tắt đầu ngày"}));
  fireEvent.click(morning.getByRole("button",{name:"Thu đủ, chờ ghế 2"}));
  expect(screen.getByText("Đã thu đủ, đang chờ ghế · 2").closest("details")?.open).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it.each([0,1])("distinguishes no bot orders from zero collected with %i bot orders", async count => {
  rpc.mockResolvedValueOnce({data:{...data, registrations:{
    ...data.registrations, created:[id], bot:count ? [id] : [],
    seatCheck:{asOf:data.generatedAt,states:{},botPaid:[]},
  }}});
  render(panel());
  load();
  const group = within(await screen.findByRole("region", {name:"Đăng ký do bot tạo"}));
  expect(group.getByText(count ? "Thu đủ trước 06:00 · 0/1 lượt (0%)" : "Không có lượt đăng ký do bot tạo.")).toBeTruthy();
  expect(group.queryByText(/0\/0/)).toBeNull();
});

it.each(["ok","foreign","unknown","missing","older","revision","denied","retry"])("refreshes only the frozen paid cohort · %s",async mode=>{
  const club=crypto.randomUUID();
  render(panel(club));
  rpc.mockResolvedValueOnce({data:{...data,registrations:{
    ...data.registrations,created:[id],paid:[id],bot:[id],
    seatCheck:{asOf:data.generatedAt,botPaid:[id],states:{[id]:"waiting"}},
  }}});
  load();
  const refresh=await screen.findByRole("button",{name:"Kiểm tra lại ghế"});
  const response={club:mode==="foreign"?crypto.randomUUID():club,day,revision:mode==="revision"?2:1,
    asOf:mode==="older"?data.start:"2026-12-02T08:30:00+07:00",
    states:mode==="missing"?{}:{[id]:mode==="unknown"?"pending":"seated"}};
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403,error:{}}:{data:response});
  fireEvent.click(refresh);
  await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_owner_paid_seats",{p_club:club,p_day:day,p_revision:1}));
  if(mode==="denied"){
    await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
    expect(screen.queryByText("Đã thu đủ, đang chờ ghế · 1")).toBeNull();
    return;
  }
  if(mode==="ok"||mode==="retry"){
    const totals=await screen.findByRole("status");
    expect(Array.from(totals.children,row=>row.textContent)).toEqual(["Chờ ghế 0","Cần kiểm tra 0","Thay đổi 1"]);
    expect(screen.getAllByText(/Chờ ghế → Có ghế/)[0].closest("li")?.querySelector("code")?.textContent).toContain(id);
    if(mode==="retry"){
      rpc.mockRejectedValueOnce(Error("offline"));
      fireEvent.click(refresh);
    }
  }
  if(mode!=="ok"){
    await screen.findByText("Chưa xác minh được tình trạng ghế mới. Bản gốc vẫn giữ nguyên.");
    expect(screen.queryByText(/Chờ ghế → Có ghế/)).toBeNull();
  }
  expect(screen.getByText("Đã thu đủ, đang chờ ghế · 1")).toBeTruthy();
});

it("reconciles daily bot orders by service ID and clears proofs on club change", async () => {
  const [manual, room, ride, review, meal] = [2,3,4,5,6].map(n => id.slice(0,-1) + n);
  rpc.mockResolvedValueOnce({ data: {
    ...data, registrations: { ...data.registrations, created: [id, manual], bot: [id], reentries: [id] },
    bookings: { rooms: { [room]: 2 }, rides: [ride], review: [review],
      journeys: { [room]: manual, [ride]: manual, [review]: manual } },
    food: { created: [meal], paid: [meal], shipped: [], cancelled: [meal] },
  } });
  const view = render(panel());
  load();
  const group = within(await screen.findByRole("region", {name: "Đơn bot tạo trong ngày"}));
  expect(screen.getByRole("navigation",{name:"Tóm tắt đầu ngày"})).toBeTruthy();
  expect(group.getByText("4 đơn")).toBeTruthy();
  fireEvent.click(group.getByText("Xem mã đơn theo dịch vụ"));
  expect((await group.findAllByRole("listitem")).map(el => el.textContent)).toEqual([id, room, ride, meal]);
  view.rerender(panel("b"));
  expect(screen.queryByRole("region", {name: "Đơn bot tạo trong ngày"})).toBeNull();
});

it.each([false,true])("distinguishes absent daily bot orders from a verified zero (complete=%s)", async complete => {
  rpc.mockResolvedValueOnce({ data: { ...data,
    bookings: { rooms: {}, rides: [], review: [], journeys: {} },
    food: complete ? {created: [], paid: [], shipped: [], cancelled: []} : undefined,
  } });
  render(panel());
  load();
  const group = within(await screen.findByRole("region", {name: "Đơn bot tạo trong ngày"}));
  expect(group.getByText(complete ? "0 đơn" : "Chưa đủ dữ liệu")).toBeTruthy();
  expect(group.queryByText("Xem mã đơn theo dịch vụ")).toBeNull();
});

it.each(["food-bot","food-staff"] as const)("Telegram shortcut opens only %s receipts", async sourceGroup => {
  const staff = { order: crypto.randomUUID(), payment: crypto.randomUUID(), sale: true, amount: 30000,
    cancel: null, ticket: crypto.randomUUID(), reply: crypto.randomUUID() };
  rpc.mockResolvedValueOnce({data:{...data,
    foodSales:{...saleReport,afterCancellations:-120000,priorPeriodReversals:120000},
    assistedFoodSales:{sales:30000,reversals:0,review:[],sources:[staff],afterCancellations:30000,priorPeriodReversals:0},
  }});
  render(<OwnerSupportDay club="a" day={day} sourceRevision={1} sourceGroup={sourceGroup}/>);
  await screen.findByText("Sau giảm trừ · 30.000 ₫");
  for (const [group,receipt] of [["food-bot",saleSource],["food-staff",staff]] as const) {
    const target=document.querySelector('[data-morning="'+group+'"]')!;
    expect(document.activeElement===target).toBe(group===sourceGroup);
    expect(target.querySelector("details")?.open).toBe(group===sourceGroup);
    expect(target.textContent).toContain(receipt.payment);
    expect(target.textContent).toContain(receipt.order);
  }
});

it("shows F&B ledger balances separately for bot and staff with prior-period reversals", async () => {
  const paid = { order: crypto.randomUUID(), payment: crypto.randomUUID(), cancel: crypto.randomUUID(),
    sale: true, amount: 30000 };
  const staff = { ...paid, order: crypto.randomUUID(), payment: crypto.randomUUID(),
    cancel: null, ticket: crypto.randomUUID(), reply: crypto.randomUUID() };
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data,
    foodSales: { sales: 30000, reversals: 150000, review: [], sources: [saleSource, paid],
      afterCancellations: -120000, priorPeriodReversals: 120000 },
    assistedFoodSales: { sales: 30000, reversals: 0, review: [], sources: [staff],
      afterCancellations: 30000, priorPeriodReversals: 0 },
  } });
  load();
  await screen.findByText("Sau giảm trừ · -120.000 ₫");
  expect(screen.getByText("Trong đó, đơn thu kỳ trước · 120.000 ₫")).toBeTruthy();
  expect(screen.getByText("Sau giảm trừ · 30.000 ₫")).toBeTruthy();
  expect(screen.getByText("Hủy đơn thu từ kỳ trước có thể làm số sau giảm trừ âm.")).toBeTruthy();
});

it.each([
  { afterCancellations: -120000 },
  { priorPeriodReversals: 120000 },
  { afterCancellations: 0, priorPeriodReversals: 120000 },
  { afterCancellations: -120000, priorPeriodReversals: 0 },
  { afterCancellations: -120000, priorPeriodReversals: 120000, review: [id], sales: null, reversals: null },
])("rejects inconsistent F&B ledger balances", async extra => {
  render(panel());
  rpc.mockResolvedValueOnce({ data: { ...data, foodSales: { ...saleReport, ...extra } } });
  load();
  await screen.findByText("Chưa đối soát được doanh thu F&B do bot tạo.");
  expect(screen.queryByText(/Sau giảm trừ/)).toBeNull();
});
it.each(["ok","mixed","amount","duration","wrongDay","wrongClub","wrongVersion","duplicate","pending","empty","denied"])(
  "dealer base allocation · %s",async mode=>{
    render(panel());
    rpc.mockResolvedValueOnce({data});
    load();
    const button=await screen.findByText("Xem phân bổ lương cơ bản dealer");
    const item={assignment:crypto.randomUUID(),session:crypto.randomUUID(),tour:id,us:1800000000,amount:30000};
    const row={payroll:crypto.randomUUID(),period:crypto.randomUUID(),from:"2026-12-01",to:"2026-12-31",
      base:180001,periodUs:10800000000,dayUs:7200000000,dayAmount:120001,unassignedUs:5400000000+Number(mode==="duration"),
      unassigned:90001+Number(mode==="amount"),items:[item]};
    const other={...row,payroll:crypto.randomUUID(),unassigned:60001,unassignedUs:3600000000,
      items:[{...item,assignment:crypto.randomUUID()}, {...item,assignment:crypto.randomUUID(),tour:null,session:crypto.randomUUID()}]};
    rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:{
      club:mode==="wrongClub"?"b":"a",day:mode==="wrongDay"?"2026-12-02":day,revision:mode==="wrongVersion"?2:1,
      asOf:data.generatedAt,pending:mode==="pending"?1:0,rows:mode==="empty"?[]:mode==="duplicate"?[row,row]:mode==="mixed"?[row,other]:[row]}});
    fireEvent.click(button);
    await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_day_base_pay",{p_club:"a",p_day:day,p_revision:1}));
    if(mode==="mixed"){
      await screen.findByText("Tổng lương cơ bản trong ngày · 240.002 ₫");
      screen.getByText("Bàn giải · 60.000 ₫ · 60 phút");
      screen.getByText("Bàn ngoài giải · 30.000 ₫ · 30 phút");
      screen.getByText("Ngoài bàn, giữ ở cấp ngày · 150.002 ₫ · 150 phút");
    }else if(mode==="ok"||mode==="pending"){
      await screen.findByText("Trong ngày · 120.001 ₫");
      screen.getByText("Giữ ở cấp ngày · 90.001 ₫");
      screen.getByText("30.000 ₫ · 30 phút");
      screen.getByText("Phân công · "+item.assignment);
      if(mode==="pending")screen.getByText("1 dòng lương cần đối chiếu thêm.");
    }else if(mode==="empty")await screen.findByText("Chưa có dòng lương đủ căn cứ cho ngày này.");
    else if(mode==="denied")await waitFor(()=>expect(screen.queryByText("Xem phân bổ lương cơ bản dealer")).toBeNull());
    else await screen.findByText("Chưa xác minh được phân bổ lương.");
    if(!["ok","mixed"].includes(mode))expect(screen.queryByText(/^Tổng lương cơ bản trong ngày/)).toBeNull();
  });
it.each(["off","ok","absent","event","mispriced","duplicate","foreign","review","refund","covered","channel","platform","wrong-net","missing","wrong-sum","late","manual"])("tour funding · %s",async mode=>{
  vi.stubEnv("VITE_ASSISTANT_TOUR_FUNDING",mode==="off"?"false":"true");
  try {
    render(panel());
    const tour=crypto.randomUUID(), movement=crypto.randomUUID();
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
    load();
    fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    expect(screen.getByText(/chỉ tính ở cấp ngày của CLB/)).toBeTruthy();
    const label="Đối chiếu quỹ thưởng toàn giải";
    if(mode==="off"){expect(screen.queryByText(label)).toBeNull();return;}
    const attribution=mode==="manual"?null:{kind:"initial",at:mode==="late"?data.generatedAt:data.start};
    const receipts=[{id:crypto.randomUUID(),refunded:false,movements:[movement],
      fee:mode==="wrong-sum"?17001:17000,confirmation:attribution}];
    if(mode==="refund"||mode==="duplicate")receipts.push({id:crypto.randomUUID(),refunded:true,fee:0,confirmation:null,
      movements:[mode==="duplicate"?movement:crypto.randomUUID(),crypto.randomUUID()]});
    const base={club:mode==="foreign"?"b":"a",day,revision:1,tour,asOf:data.generatedAt};
    rpc.mockResolvedValueOnce({data:mode==="review"||mode==="event"?{...base,state:mode}:
      {...base,state:"verified",capturedAt:data.start,playerFunded:100000,paidBuys:1,uniquePlayers:1,
       waitingSeatBuys:0,refundedBuys:receipts.length-1,receipts,rake:12000,serviceFee:5000,platformFee:1000,
       feeRevenue:mode==="platform"?18000:mode==="missing"?undefined:17000,
       botFee:mode==="channel"?16000:mode==="manual"?0:17000,botCount:mode==="manual"?0:1,
       afterSubsidy:mode==="absent"?null:mode==="covered"?17000:mode==="wrong-net"?33000:-33000,
       collected:118000,guarantee:mode==="absent"?null:mode==="covered"?90000:150000,
       subsidy:mode==="absent"?null:mode==="covered"?0:mode==="mispriced"?49999:50000}});
    fireEvent.click(screen.getByText(label));
    if(mode==="event")await screen.findByText(/Bù quỹ tính ở cấp sự kiện/);
    else if(mode==="absent")await screen.findByText(/Thiếu mức bảo đảm/);
    else if(["ok","refund","covered","manual"].includes(mode)){
      await screen.findByText(mode==="covered"?"Bù quỹ tạm tính · 0 ₫":"Bù quỹ tạm tính · 50.000 ₫");
      expect(screen.getByText(movement)).toBeTruthy();
      expect(screen.getByText("Doanh thu phí toàn giải · 17.000 ₫")).toBeTruthy();
      expect(screen.getByText(mode==="covered"?"Phí sau bù quỹ · 17.000 ₫":"Phí sau bù quỹ · -33.000 ₫")).toBeTruthy();
      expect(screen.getByText(mode==="manual"?"Trong đó qua bot · 0 lượt · 0 ₫":"Trong đó qua bot · 1 lượt · 17.000 ₫")).toBeTruthy();
    }else{
      await screen.findByText(/Chưa đủ chứng từ đối chiếu quỹ/);
      expect(screen.queryByText(/Bù quỹ tạm tính/)).toBeNull();
    }
  }finally{vi.unstubAllEnvs();}
});
it.each(["valid","overlap","duplicate","revision","wrong-day","both","mismatch","unverified","missing"])("tour mixed wages · %s",async mode=>{
  vi.stubEnv("VITE_ASSISTANT_TOUR_BASE_DAYS","true");
  vi.stubEnv("VITE_ASSISTANT_TOUR_DEALER_DAYS","true");
  try{
    render(panel());
    const tour=crypto.randomUUID();
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
    load();
    fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    const button=screen.getByText("Đối chiếu lương đứng bàn qua các ngày");
    const item={assignment:crypto.randomUUID(),session:crypto.randomUUID(),period:crypto.randomUUID(),payroll:crypto.randomUUID(),
      us:3600000000,amount:60000};
    const base={club:"a",day,tour,revision:1,asOf:data.generatedAt,endExclusive:data.endExclusive,
      assignments:3,verified:1,pendingDays:0,amount:null,
      days:[{day,revision:1,start:data.start,endExclusive:data.endExclusive,pending:0,items:[item]}]};
    const receipt={id:crypto.randomUUID(),amount:71000,day,revision:mode==="revision"?2:1,
      at:mode==="wrong-day"?data.endExclusive:data.start,sessions:[crypto.randomUUID(),crypto.randomUUID()],
      assignments:[mode==="both"?item.assignment:crypto.randomUUID(),crypto.randomUUID()]};
    rpc.mockResolvedValueOnce({data:{base,partTimeAssignments:mode==="unverified"?1:2,
      conflict:mode==="overlap",receipts:mode==="duplicate"?[receipt,receipt]:[receipt],
      subtotal:mode==="missing"?null:mode==="mismatch"?"202000":"131000"}});
    fireEvent.click(button);
    await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_tour_dealer_days",
      {p_club:"a",p_day:day,p_revision:1,p_tour:tour}));
    if(mode==="valid"){
      await screen.findByText("Lương đứng bàn và phiếu bán thời gian · 131.000 ₫");
      const section=screen.getByRole("region",{name:"Lương đứng bàn qua các ngày"});
      for(const key of [receipt.id,...receipt.sessions,...receipt.assignments])expect(section.textContent).toContain(key);
      expect(section.textContent).not.toContain("chưa gồm tăng ca và phiếu bán thời gian");
    }else{
      await screen.findByText(mode==="missing"?"Chưa đủ dữ liệu để cộng lương qua các ngày.":"Chưa xác minh được lương qua các ngày.");
      expect(screen.queryByText(/Lương đứng bàn và phiếu bán thời gian/)).toBeNull();
    }
  }finally{vi.unstubAllEnvs();}
});
it.each(["off","days","missing","duplicate","wrong-total","different-tour","revision","pending","gap","denied"])("tour wage days · %s",async mode=>{
  vi.stubEnv("VITE_ASSISTANT_TOUR_BASE_DAYS",mode==="off"?"false":"true");
  try{
    render(panel());
    const tour=crypto.randomUUID();
    rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
    load();
    fireEvent.click(await screen.findByText(/1 lượt qua bot/));
    const name="Đối chiếu lương đứng bàn qua các ngày";
    if(mode==="off")return void expect(screen.queryByText(name)).toBeNull();
    const button=screen.getByText(name);
    const item={assignment:crypto.randomUUID(),session:crypto.randomUUID(),period:crypto.randomUUID(),payroll:crypto.randomUUID(),
      us:1800000000,amount:30000};
    const first={day:"2026-11-30",revision:2,start:"2026-11-30T06:00:00+07:00",endExclusive:data.start,pending:0,items:[item]};
    const second={day,revision:1,start:data.start,endExclusive:data.endExclusive,pending:0,items:[{...item,us:3600000000,amount:60000}]};
    if(mode==="duplicate")second.items.push(second.items[0]);
    if(mode==="gap")second.start="2026-12-01T06:01:00+07:00";
    if(mode==="revision")second.revision=2;
    if(mode==="pending")second.pending=1;
    const missing=mode==="missing";
    rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:{club:"a",tour:mode==="different-tour"?id:tour,day,revision:1,
      asOf:data.generatedAt,endExclusive:data.endExclusive,assignments:1,verified:missing?0:1,pendingDays:0,
      amount:missing?null:mode==="wrong-total"?"90001":mode==="duplicate"?"150000":"90000",days:missing?[second]:[first,second]}});
    fireEvent.click(button);
    await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_tour_base_days",{p_club:"a",p_day:day,p_revision:1,p_tour:tour}));
    if(mode==="days"){
      await screen.findByText("Lương cơ bản đứng bàn đến hết ngày · 90.000 ₫");
      expect(screen.getAllByText(new RegExp(item.assignment))).toHaveLength(2);
      screen.getByText(/2026-11-30 · Bản 2/);
      return;
    }
    if(mode==="denied")await waitFor(()=>expect(screen.queryByText(name)).toBeNull());
    else await screen.findByText(missing?"Chưa đủ dữ liệu để cộng lương qua các ngày.":"Chưa xác minh được lương qua các ngày.");
    expect(screen.queryByText(/Lương cơ bản đứng bàn đến hết ngày/)).toBeNull();
  }finally{vi.unstubAllEnvs();}
});
it.each(["wages-only","wages-missing","no-journal","empty-total","match","pending","foreign","denied","empty","split","refresh","unpaid","orphan","net","changed","delta","owner","stale","lost","mismatch","revoked","wrong-receipt","instant","subtotal","invalid-total","duplicate-cost","no-costs","wrong-category","missing-outside","double-outside","wrong-outside","legacy-cost"])("tour base review · %s",async mode=>{
  render(panel());
  const tour=crypto.randomUUID();
  rpc.mockResolvedValueOnce({data:{...data,registrations:{...data.registrations,created:[id],bot:[id],botTours:{[id]:tour}}}});
  load();
  fireEvent.click(await screen.findByText(/1 lượt qua bot/));
  const readOnly=["wages-only","wages-missing","no-journal","empty-total"].includes(mode);
  const decide=readOnly || ["owner","stale","lost","mismatch","revoked","wrong-receipt","instant","subtotal","invalid-total","duplicate-cost","no-costs","wrong-category","missing-outside","double-outside","wrong-outside","legacy-cost"].includes(mode);
  if(decide)vi.stubEnv("VITE_ASSISTANT_WAGE_REVIEW","true");
  const item={assignment:crypto.randomUUID(),session:crypto.randomUUID(),tour,us:1800000000,amount:30000};
  const other={...item,tour:id,assignment:crypto.randomUUID(),session:crypto.randomUUID()};
  const wage={payroll:crypto.randomUUID(),period:crypto.randomUUID(),from:"2026-12-01",to:"2026-12-31",
    base:180001,periodUs:10800000000,dayUs:7200000000,dayAmount:120001,unassignedUs:3600000000,
    unassigned:60001,items:[item,other]};
  const row={id:crypto.randomUUID(),category:"salary_topup",amount:mode==="split"?20000:30000,paid:true,at:data.start};
  const rows:(typeof row & {adjusts?:string})[]=mode==="split"?[row,{...row,id:crypto.randomUUID(),amount:10000}]:[row];
  if(mode==="unpaid" || readOnly)row.paid=false;
  if(mode==="no-journal" || mode==="empty-total")rows.length=0;
  if(mode==="orphan")rows[0].adjusts=crypto.randomUUID();
  if(mode==="changed" || mode==="delta")rows.push({...row,id:crypto.randomUUID(),amount:mode==="delta"?30000:-10000,adjusts:row.id});
  if(mode==="net"){
    row.category="supplies";
    row.amount=37000;
    const correction={...row,id:crypto.randomUUID(),amount:-9000,adjusts:row.id};
    rows.unshift({...row,id:crypto.randomUUID(),amount:2000,adjusts:correction.id},correction);
    rows.push({...row,id:crypto.randomUUID(),paid:false,amount:5000,adjusts:row.id});
  }
  const pt={id:crypto.randomUUID(),sessions:[item.session],amount:40000,at:data.start};
  const sum=(paid:boolean)=>rows.filter(x=>x.paid===paid).reduce((n,x)=>n+x.amount,0);
  const report={club:"a",day,revision:1,tour,asOf:data.generatedAt,paid:rows.length?sum(true):null,unpaid:rows.length?sum(false):null,ptPaid:40000,ptReceipts:[pt],rows};
  rpc.mockResolvedValueOnce({data:report});
  const read=screen.getByText("Xem sổ chi theo giải trong ngày");
  fireEvent.click(read);
  const button=await screen.findByText("Đối chiếu lương cơ bản của giải");
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:{club:mode==="foreign"?"b":"a",day,revision:1,
    asOf:data.generatedAt,pending:mode==="pending"?1:0,rows:mode==="empty"?[]:[wage]}});
  fireEvent.click(button);
  if(mode==="denied")return waitFor(()=>expect(screen.queryByText("Đối chiếu lương cơ bản của giải")).toBeNull());
  if(mode==="foreign")return void await screen.findByText("Chưa xác minh được phân bổ lương.");
  const review=await screen.findByRole("region",{name:"Lương cơ bản theo giải"});
  if(mode==="empty")return void within(review).getByText("Chưa có phân bổ đã xác minh cho giải này.");
  expect(review.textContent).not.toContain(other.assignment);
  for(const key of [wage.payroll,item.assignment,pt.id,...rows.map(x=>x.id)])expect(review.textContent).toContain(key);
  if(mode==="pending")expect(review.textContent).not.toContain("Tổng phân bổ");
  else within(review).getByText("Tổng phân bổ · 30.000 ₫");
  if(mode==="split")within(review).getByText(/Tổng chi bổ sung đã trả bằng tổng phân bổ/);
  if(decide){
    try{
      const pay={club:"a",day,revision:1,asOf:data.generatedAt,pending:0,rows:[wage]};
      if(readOnly){
        const subtotal=mode==="no-journal"?null:"70000";
        const costs={base:"30000",partTime:"40000",inside:null,outside:null,pending:0,unpaid:rows.length,holds:[],subtotal};
        const snapshot={basis:"a".repeat(64),pay,journal:report,decisions:[],...(mode==="wages-missing"?{}:{costs})};
        const readCosts=screen.getByText("Xem chi phí lương của giải");
        rpc.mockResolvedValueOnce({data:snapshot});
        fireEvent.click(readCosts);
        await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_wage_review",{p_club:"a",p_day:day,p_revision:1,p_tour:tour}));
        if(mode==="wages-only"){
          await screen.findByText("Chi phí đã đối chiếu · 70.000 ₫");
          screen.getByText("Loại khỏi phép tính · 1 phiếu chưa trả");
        }else{
          await screen.findByText(mode==="no-journal"?"Chưa đủ căn cứ cộng chi phí.":"Chưa xác minh được chi phí lương.");
          expect(screen.queryByText(/Chi phí đã đối chiếu/)).toBeNull();
        }
        expect(screen.queryByRole("button",{name:"Ngoài lương"})).toBeNull();
        expect(screen.queryByText("Xác nhận và lưu")).toBeNull();
        return;
      }
      const journal={...report,rows:[{...row,at:mode==="instant"?"2026-11-30T23:00:00.000001Z":"2026-11-30T23:00:00Z"}]};
      const costs={base:"30000",partTime:"40000",inside:null,outside:null,pending:1,unpaid:0,holds:["decisions"],subtotal:null};
      const snapshot={basis:"a".repeat(64),pay,journal,decisions:[],...(mode==="no-costs"?{}:{costs})};
      const panel=within(screen.getByRole("region",{name:"Quyết định của chủ CLB"}));
      rpc.mockResolvedValueOnce({data:mode==="mismatch"?{...snapshot,journal:{...report,tour:id}}:snapshot});
      fireEvent.click(panel.getByText("Xem quyết định của chủ CLB"));
      if(mode==="mismatch" || mode==="instant")return void await panel.findByText(/Nguồn hoặc quyết định/);
      await panel.findByText("Chưa quyết định");
      if(mode==="no-costs"){
        expect(panel.queryByText(/Chi phí đã đối chiếu/)).toBeNull();
        return;
      }
      panel.getByText("Còn 1 phiếu đã trả cần quyết định");
      expect(panel.queryByText(/Chi phí đã đối chiếu/)).toBeNull();
      const before=rpc.mock.calls.length;
      fireEvent.click(panel.getByText("Ngoài lương"));
      fireEvent.click(panel.getByText("Quay lại"));
      const included=!["subtotal","wrong-category","missing-outside","double-outside","wrong-outside","legacy-cost"].includes(mode);
      const bucket={category:mode==="wrong-category"?"marketing":row.category,
        amount:mode==="wrong-outside"?"30001":"30000",receipts:[row.id]};
      const outsideGroups=mode==="legacy-cost"?undefined:included||mode==="missing-outside"?[]:
        mode==="double-outside"?[bucket,bucket]:[bucket];
      fireEvent.click(panel.getByText(included?"Đã nằm trong lương":"Ngoài lương"));
      expect(rpc.mock.calls.length).toBe(before);
      const decision={expense:mode==="wrong-receipt"?id:row.id,at:data.generatedAt,version:1,inSalary:included};
      if(mode==="lost")rpc.mockRejectedValueOnce(new Error("lost"));
      else rpc.mockResolvedValueOnce(mode==="stale"?{status:409}:mode==="revoked"?{status:403}:
        {data:{...snapshot,decisions:[decision],outsideGroups,costs:{...costs,pending:0,holds:[],
          inside:included?"30000":null,outside:!included||mode==="duplicate-cost"?"30000":null,
          subtotal:mode==="invalid-total"?"70001":included?"70000":"100000"}}});
      fireEvent.click(panel.getByText("Xác nhận và lưu"));
      await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("assistant_wage_review",{
        p_club:"a",p_day:day,p_revision:1,p_tour:tour,p_expense:row.id,p_in_salary:included,p_expected:0,p_basis:snapshot.basis,
      }));
      if(mode==="revoked")await waitFor(()=>expect(screen.queryByRole("region",{name:"Quyết định của chủ CLB"})).toBeNull());
      else if(mode==="stale")await panel.findByText(/Nguồn hoặc quyết định/);
      else if(mode==="owner"||mode==="subtotal"||mode==="legacy-cost"){
        await panel.findByText(included?/Đã nằm trong lương · Lần 1/:/Ngoài lương · Lần 1/);
        panel.getByText("Chi phí đã đối chiếu · "+(included?"70.000":"100.000")+" ₫");
        if(mode==="subtotal"){
          const group=panel.getByText("Bổ sung lương · 1 chứng từ · 30.000 ₫");
          fireEvent.click(group);
          within(group.closest("details")!).getByText("30.000 ₫ · "+row.id);
        }else expect(panel.queryByText(/chứng từ · 30.000 ₫/)).toBeNull();
      }
      else await panel.findByText(/Chưa xác minh được kết quả/);
      expect(rpc.mock.calls.length).toBe(before+1);
      return;
    }finally{vi.unstubAllEnvs();}
  }
  expect(screen.queryByRole("region",{name:"Quyết định của chủ CLB"})).toBeNull();
  if(mode==="match" || mode==="net")within(review).getByText(/Cùng số tiền với một dòng lương/);
  if(mode==="net")within(review).getByText("Sau điều chỉnh đã trả trong ngày · 30.000 ₫");
  if(["unpaid","orphan","changed","delta"].includes(mode)){
    expect(review.textContent).not.toContain("Cùng số tiền với");
    expect(review.textContent).not.toContain("Tổng chi bổ sung đã trả bằng tổng phân bổ");
  }
  if(mode==="refresh"){
    rpc.mockResolvedValueOnce({data:report});
    fireEvent.click(read);
    await screen.findByText("Đối chiếu lương cơ bản của giải");
    expect(screen.queryByRole("region",{name:"Lương cơ bản theo giải"})).toBeNull();
  }
});
it.each(["PT409","40001","lost","missing","denied","wrong","scope","invalid"])("owner correction receipt · %s",async mode=>{
  const view=render(panel());
  rpc.mockResolvedValueOnce({data});
  load();
  fireEvent.click(await screen.findByText("Điều chỉnh báo cáo CSKH"));
  fireEvent.change(screen.getByLabelText("Lý do điều chỉnh"),{target:{value:"late_event"}});
  const conflict=mode==="PT409"||mode==="40001";
  if(conflict||mode==="invalid")rpc.mockResolvedValueOnce({error:{code:conflict?mode:"22023"}});
  else rpc.mockRejectedValueOnce(Error("TEST response lost"));
  fireEvent.click(screen.getByText("Xác nhận tạo bản 2"));
  const lookup="Kiểm tra kết quả điều chỉnh";
  if(conflict||mode==="invalid"){
    await screen.findByText(conflict?/Báo cáo đã thay đổi/:/Yêu cầu điều chỉnh không hợp lệ/);
    expect(screen.queryByText(lookup)).toBeNull();
    return;
  }
  const button=await screen.findByText(lookup);
  const [method,args]=rpc.mock.calls.at(-1)!;
  expect(method).toBe("assistant_correct_support_day");
  expect(args.p_request).toEqual(expect.any(String));
  if(mode==="scope"){
    view.rerender(panel("b"));
    expect(screen.queryByText(lookup)).toBeNull();
    return;
  }
  const revised={...data,revision:mode==="wrong"?3:2,correctionReason:"late_event"};
  rpc.mockResolvedValueOnce(mode==="denied"?{status:403}:{data:mode==="missing"?null:revised});
  fireEvent.click(button);
  if(mode==="lost"){
    await screen.findByText(/Bản 2 · Lịch sử/);
    expect(screen.queryByText("Điều chỉnh báo cáo CSKH")).toBeNull();
    expect(screen.queryByText(lookup)).toBeNull();
  }else if(mode==="denied")await screen.findByText(/Quyền xem báo cáo đã thay đổi/);
  else{
    await screen.findByText(/Chưa xác minh được bản điều chỉnh/);
    expect(screen.queryByText(/Bản 3 · Lịch sử/)).toBeNull();
    expect(screen.getByText(lookup)).toBeTruthy();
  }
  expect(rpc).toHaveBeenLastCalledWith("assistant_correction_receipt",args);
  expect(rpc).toHaveBeenCalledTimes(3);
});
