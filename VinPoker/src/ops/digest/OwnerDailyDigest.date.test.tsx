// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { Profiler } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ support:vi.fn(), verification:1, owner:false, read: vi.fn(), clubs: vi.fn(), user: { id: "owner" } }));
vi.mock("@/ops/auth/OpsAuthProvider",()=>({useOpsAuth:()=>({user:state.user,loading:false,verificationRevision:state.verification})}));
vi.mock("@/integrations/supabase/opsClient",()=>({opsClient:{rpc:state.support}}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, isClubOwner: true, loading: false }) }));
vi.mock("@/ops/auth/OpsCapabilityProvider", () => ({ useOpsCapabilities: () => ({
  scope:[{club_id:"10000000-0000-4000-8000-000000000001",can_owner:state.owner}],
  moduleClubIds: () => ["10000000-0000-4000-8000-000000000001"],
  clubs: [{ id: "10000000-0000-4000-8000-000000000001", name: "TEST A" }], loading: false,
}) }));
vi.mock("@/ops/workspace/OpsWorkspaceProvider", () => ({ useOpsWorkspace: () => ({ selectedClubId: "10000000-0000-4000-8000-000000000001" }) }));
vi.mock("./ownerDailyDigestFixtures", async (original) => ({
  ...await original<object>(),
  ownerDailyDigestFixtureSource: { getLatest: state.read },
  ownerDailyDigestFixtureClubScopeSource: { listClubs: state.clubs },
}));
import OwnerDailyDigest from "@/pages/OwnerDailyDigest";
import OpsOwnerDailyDigest from "./OpsOwnerDailyDigest";
import { loadOwnerDailyDigestReport, parseOwnerDailyDigestArtifact } from "./ownerDailyDigestReadAdapter";
const original = await vi.importActual<typeof import("./ownerDailyDigestFixtures")>("./ownerDailyDigestFixtures");
const club = original.OWNER_DIGEST_TEST_CLUB_A;
const baseline = await original.ownerDailyDigestFixtureSource.getLatest({ clubId: club });
function artifact(date: string, clubId = club) {
  const copy = structuredClone(baseline) as { club_id: string; content_payload: { business_date: string } };
  copy.club_id = clubId; copy.content_payload.business_date = date; return copy;
}
beforeEach(() => {
  state.user = { id: "owner" };
  state.verification = 1;
  state.read.mockReset().mockImplementation(async ({ clubId, reportDate }) => artifact(reportDate ?? "2026-08-10", clubId));
  state.clubs.mockReset().mockResolvedValue([{ id: club, name: "TEST A" }, { id: original.OWNER_DIGEST_TEST_CLUB_B, name: "TEST B" }]);
});
afterEach(cleanup);
function mount(kind: "primary" | "ops", date: string) {
  return render(<MemoryRouter initialEntries={[`/daily-digest?club=${club}&date=${date}`]}>
    {kind === "primary" ? <OwnerDailyDigest /> : <OpsOwnerDailyDigest />}
  </MemoryRouter>);
}
it.each(["primary", "ops"] as const)("%s reads and links the exact requested business date", async kind => {
  mount(kind, "2026-08-09");
  const link = await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
  expect(state.read).toHaveBeenCalledWith({ clubId: club, reportDate: "2026-08-09" });
  expect(screen.getByLabelText("Ngày báo cáo")).toHaveValue("2026-08-09");
  expect(link).toHaveAttribute("href", `/club/admin/finance?club=${club}&from=2026-08-09&to=2026-08-09`);
});
it.each(["primary", "ops"] as const)("%s retires a delayed previous date after changing the selection", async kind => {
  let finishOld!: (value: unknown) => void;
  state.read.mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }));
  mount(kind, "2026-08-08");
  await waitFor(() => expect(state.read).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText("Ngày báo cáo"), { target: { value: "2026-08-09" } });
  await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
  await act(async () => { finishOld(artifact("2026-08-08")); });
  expect(screen.getByRole("link", { name: "Đối chiếu tài chính ngày này" })).toHaveAttribute("href", expect.stringContaining("from=2026-08-09"));
});
it.each(["primary", "ops"] as const)("%s shows an empty day without substituting the latest report", async kind => {
  state.read.mockResolvedValue(null);
  mount(kind, "2026-08-09");
  await screen.findByText("Chưa có báo cáo cho ngày này");
  expect(state.read).toHaveBeenCalledWith({ clubId: club, reportDate: "2026-08-09" });
  expect(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" })).toBeNull();
});
it.each(["primary", "ops"] as const)("%s rejects an impossible date without reading a replacement report", async kind => {
  mount(kind, "2026-02-31");
  await screen.findByText("Ngày báo cáo không hợp lệ.");
  expect(state.read).not.toHaveBeenCalled();
});
it.each([1, 2])("requires an explicit choice after a denied link with %i available clubs", async count => {
  const choices = [{ id: club, name: "TEST A" }, { id: original.OWNER_DIGEST_TEST_CLUB_B, name: "TEST B" }].slice(0, count);
  state.clubs.mockResolvedValue(choices);
  render(<MemoryRouter initialEntries={["/daily-digest?club=outside&date=2026-08-09"]}><OwnerDailyDigest /></MemoryRouter>);
  await screen.findByText("Bạn không có quyền xem CLB này");
  const select = screen.getByRole("combobox", { name: "CLB đang xem" });
  expect(select).toHaveValue("");
  expect(state.read).not.toHaveBeenCalled();
  const clubId = choices[count - 1].id;
  fireEvent.change(select, { target: { value: clubId } });
  const link = await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
  expect(state.read).toHaveBeenCalledTimes(1);
  expect(state.read).toHaveBeenCalledWith({ clubId, reportDate: "2026-08-09" });
  expect(link).toHaveAttribute("href", `/club/admin/finance?club=${clubId}&from=2026-08-09&to=2026-08-09`);
});
it("does not offer an unavailable club picker when no clubs are assigned", async () => {
  state.clubs.mockResolvedValue([]);
  render(<MemoryRouter initialEntries={["/daily-digest?club=outside"]}><OwnerDailyDigest /></MemoryRouter>);
  await screen.findByText("Bạn không có quyền xem CLB này");
  expect(screen.queryByText(/chọn một CLB/i)).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(state.read).not.toHaveBeenCalled();
});
it("keeps the requested date when selecting another authorized club", async () => {
  mount("primary", "2026-08-09");
  fireEvent.change(await screen.findByLabelText("CLB đang xem"), { target: { value: original.OWNER_DIGEST_TEST_CLUB_B } });
  await waitFor(() => expect(state.read).toHaveBeenCalledWith({ clubId: original.OWNER_DIGEST_TEST_CLUB_B, reportDate: "2026-08-09" }));
});
it("clears the explicit day only when the operator chooses the latest report", async () => {
  mount("primary", "2026-08-09");
  fireEvent.click(await screen.findByRole("button", { name: "Mới nhất" }));
  await waitFor(() => expect(state.read).toHaveBeenCalledWith({ clubId: club }));
});
it("rejects impossible request and artifact dates at the existing read boundary", async () => {
  await expect(loadOwnerDailyDigestReport({ getLatest: state.read }, { clubId: club, reportDate: "2026-02-31" })).rejects.toThrow("OWNER_DIGEST_DATE_MALFORMED");
  expect(state.read).not.toHaveBeenCalled();
  expect(() => parseOwnerDailyDigestArtifact(artifact("2026-02-31"))).toThrow("OWNER_DIGEST_DATE_MALFORMED");
});

it("Ops restricts support by selected club and clears old evidence on denial", async()=>{
  vi.stubEnv("VITE_ASSISTANT_OWNER","true");
  try {
    const date="2026-08-09";
    const initial=mount("ops",date);
    await screen.findByLabelText("Ngày báo cáo");
    expect(screen.queryByText("Xem báo cáo CSKH")).toBeNull();
    initial.unmount();
    state.owner=true;
    mount("ops",date);
    const show=await screen.findByText("Xem báo cáo CSKH");
    expect(state.support).not.toHaveBeenCalled();
    const repeat=crypto.randomUUID();
    const row={day:date,revision:4,timezone:"Asia/Ho_Chi_Minh",start:date+"T06:00:00+07:00",
      endExclusive:"2026-08-10T06:00:00+07:00",activity:{contacts:["111:81"],answers:[]},
      privateCampaigns:{accepted:[club,repeat],accounts:[club],responded:[repeat]},
      telegramReach:{privateReplies:[],privatePeers:[],channelPosts:[club]},
      modelCosts:{currency:"USD",unit:"micros",calls:[
        {request:repeat,dept:"concierge",model:"local",reserved:"300",actual:"125"}],
        links:{[repeat]:{caseId:club,event:"111:81"}}},
      verifiedCases:{[club]:"111:81"},
      timing:{take:5,reply:65,close:null,cases:[{id:club,opened:true,closed:false,
        take_id:"9",take_seconds:5,request_id:repeat,reply_seconds:65,close_seconds:null}]},
      invitations:{sent:["111:81","111:82","111:83"],confirmed:["111:81"],unresolved:["111:83"],rated:["111:81","111:82"],unknown:["111:84"]},
      feedback:{resolved:["111:81"],unresolved:[],ratings:{"111:81":5,"111:82":2},csat:3.5},
      registrations:{created:[club],players:[club],bot:[club],paid:[],movements:[],reentries:[]},
      bookings:{rooms:{[club]:2},rides:[],review:[],journeys:{[club]:club}},
      food:{created:[club],paid:[],shipped:[],cancelled:[]},
      opened:1,closed:0,waiting:1,assigned:0,backlog:1,
      sources:{opened:[club],closed:[],waiting:[club],assigned:[]}};
    state.support.mockResolvedValueOnce({data:row});
    fireEvent.click(show);
    await screen.findByText("Tài khoản Telegram tương tác");
    expect(screen.getByText(/phản hồi đầu có biên nhận · 1 phút 5 giây · 1\/1/)).toBeTruthy();
    expect(screen.getByText(club+" · 1 phút 5 giây · Mã gửi "+repeat)).toBeTruthy();
    expect(screen.getByText("CSAT 3,5/5 · 2 lượt chấm")).toBeTruthy();
    expect(screen.getByText("Xác nhận đã giải quyết · 1/3 · 33,3%")).toBeTruthy();
    expect(screen.getByText("Chưa trả lời về kết quả · 1/3 · 33,3%")).toBeTruthy();
    expect(screen.getByText("Báo chưa giải quyết · 1/3 · 33,3%")).toBeTruthy();
    expect(screen.getByText("111:84 · Chưa xác minh lời mời")).toBeTruthy();
    expect(screen.getByText("111:82 · Chưa trả lời · Đã chấm sao")).toBeTruthy();
    const low=screen.getByText("2 sao · 1 lượt").closest("details");
    expect(low?.querySelector("li")).toHaveTextContent("111:82 · Chưa xác nhận");
    expect(screen.getByText("5 sao · 1 lượt").closest("details")?.querySelector("li")).toHaveTextContent("111:81 · Đã giải quyết");
    for(const label of ["Khách xác nhận đã giải quyết","Lượt do bot tạo","Đơn F&B do bot tạo"]){
      const detail=screen.getByText(label).closest("details");
      expect(detail?.querySelector("strong")).toHaveTextContent("1");
      expect(detail?.querySelector("li")).toHaveTextContent(label.startsWith("Khách")?"111:81":club);
    }
    expect(screen.getByText(/2 đêm phòng đã đặt/)).toBeTruthy();
    expect(state.support).toHaveBeenCalledWith("assistant_owner_support",{p_club:club,p_day:date});
    expect(screen.getByText("2 tin được Telegram xác nhận gửi · 1 tài khoản VinPoker")).toBeTruthy();
    expect(screen.getByText("Phản hồi trực tiếp · 1 tài khoản · 100%")).toBeTruthy();
    expect(screen.getByText("Tài khoản được bot trả lời riêng · 0")).toBeTruthy();
    expect(screen.getByText("Bài tiếp thị đã đăng lên nhóm hoặc kênh · 1")).toBeTruthy();
    expect(screen.getByText("Chi phí lượt gọi đầu tiên · 0,000125 USD/phiếu AI")).toBeTruthy();
    const sample={id:club,locale:"vi",kind:"faq",complexity:2,handling:60,rework:40,
      n:2,samples:[crypto.randomUUID(),crypto.randomUUID()],median:75.5,saved:-24.5};
    const work={club,day:date,revision:4,from:"2026-07-10",until:"2026-08-08",cases:[sample],savedSeconds:-24.5};
    const measure=screen.getByText("Xem thời gian xử lý");
    for(const [value,label] of [
      [work,"Tốn thêm 24,5 giây"],
      [{...work,cases:[{...sample,handling:20,saved:15.5}],savedSeconds:15.5},"Tiết kiệm 15,5 giây"],
      [{...work,cases:[{...sample,n:null,samples:null,median:null,saved:null}],savedSeconds:null},"Chưa đủ số đo để ước tính"],
      [{...work,revision:3},"Chưa đối soát được thời gian xử lý"],
    ] as const){
      state.support.mockResolvedValueOnce({data:value});
      fireEvent.click(measure);
      await screen.findByText(label);
      expect(state.support).toHaveBeenLastCalledWith("assistant_work_report",{
        p_club:club,p_day:date,p_revision:4,p_from:work.from,p_until:work.until});
    }
    state.support.mockResolvedValueOnce({data:{...row,feedback:{...row.feedback,ratings:{},csat:null}}});
    fireEvent.click(show);
    await screen.findByText("Chưa có điểm hài lòng");
    expect(screen.queryByText(/2 sao ·/)).toBeNull();
    const quality = {vi:{answers:1,offers:0,clarifications:0,resolved:1,unresolved:0,
      medianMs:1000,timed:1,events:["111:81"]}};
    const activity = {...row.activity,answers:["111:81"],offers:[],clarifications:[]};
    for(const response of [
      {data:{...row,quality,activity:{...activity,unconfirmed:["111:81"]}}},
      {data:{...row,quality,activity:{...activity,answers:["111:82"]}}},
      {data:{...row,quality:{...quality,en:quality.vi},activity}},
      {data:{...row,invitations:{...row.invitations,confirmed:["111:84"]}}},
      {data:{...row,invitations:{...row.invitations,unresolved:["111:81"]}}},
      {data:{...row,timing:{...row.timing,cases:[{...row.timing.cases[0],id:repeat}]}}},
      {data:{...row,feedback:{...row.feedback,csat:5}}},
      {data:{...row,privateCampaigns:{...row.privateCampaigns,accounts:[club,club]}}},
      {data:{...row,privateCampaigns:{...row.privateCampaigns,responded:[crypto.randomUUID()]}}},
      {data:{...row,telegramReach:{...row.telegramReach,privatePeers:["111:81"]}}},
      {data:{...row,feedback:{...row.feedback,unresolved:["111:81"]}}},
      {data:{...row,bookings:{...row.bookings,journeys:{}}}},
      {data:{...row,registrations:{...row.registrations,bot:[crypto.randomUUID()]}}},
      {data:{...row,food:{...row.food,paid:[crypto.randomUUID()]}}},
      {data:{...row,day:"2026-08-08"}},{data:{...row,backlog:2}},{error:{code:"42501"}}]){
      state.support.mockResolvedValueOnce(response);
      fireEvent.click(show);
      await screen.findByRole("alert");
      expect(screen.queryByText("Tài khoản Telegram tương tác")).toBeNull();
    }
  }finally{state.owner=false;vi.unstubAllEnvs();}
});

it.each(["primary", "ops"] as const)("%s clears the previous owner's digest on the first account-switch commit", async kind => {
  const commits: boolean[] = [];
  const view = () => (
    <MemoryRouter initialEntries={[`/daily-digest?club=${club}&date=2026-08-09`]}>
      <Profiler id="digest" onRender={() => {
        if (state.user.id === "next-owner") {
          commits.push(Boolean(document.querySelector('a[href*="/club/admin/finance"]')));
        }
      }}>
        {kind === "primary" ? <OwnerDailyDigest /> : <OpsOwnerDailyDigest />}
      </Profiler>
    </MemoryRouter>
  );
  const { rerender } = render(view());
  await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
  state.read.mockResolvedValueOnce(null);
  state.user = { id: "next-owner" };
  rerender(view());
  expect(commits[0]).toBe(false);
  await screen.findByText("Chưa có báo cáo cho ngày này");
  expect(state.read).toHaveBeenCalledTimes(2);
  expect(commits).not.toContain(true);
});

it.each(["primary", "ops"] as const)("%s ignores a late response after switching owners on the same day", async kind => {
  let finishOld!: (value: unknown) => void;
  state.read.mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; })).mockResolvedValueOnce(null);
  const view = () => (
    <MemoryRouter initialEntries={[`/daily-digest?club=${club}&date=2026-08-09`]}>
      {kind === "primary" ? <OwnerDailyDigest /> : <OpsOwnerDailyDigest />}
    </MemoryRouter>
  );
  const { rerender } = render(view());
  await waitFor(() => expect(state.read).toHaveBeenCalledTimes(1));
  state.user = { id: "next-owner" };
  rerender(view());
  await screen.findByText("Chưa có báo cáo cho ngày này");
  await act(async () => { finishOld(artifact("2026-08-09")); });
  expect(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" })).toBeNull();
  expect(state.read).toHaveBeenCalledTimes(2);
});

it("rechecks access to the linked club without falling back to the next owner's club", async () => {
  const view = () => <MemoryRouter initialEntries={[`/daily-digest?club=${club}&date=2026-08-09`]}>
    <OwnerDailyDigest />
  </MemoryRouter>;
  const { rerender } = render(view());
  await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
  state.clubs.mockResolvedValueOnce([{ id: original.OWNER_DIGEST_TEST_CLUB_B, name: "TEST B" }]);
  state.user = { id: "owner-b" };
  rerender(view());
  await screen.findByText("Bạn không có quyền xem CLB này");
  expect(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" })).toBeNull();
  expect(screen.getByRole("combobox", { name: "CLB đang xem" })).toHaveValue("");
  expect(state.read).toHaveBeenCalledTimes(1);
});

it("rechecks the same Ops user's report after renewed verification", async () => {
  const view = () => <MemoryRouter initialEntries={["/ops/daily-digest?date=2026-08-09"]}>
    <OpsOwnerDailyDigest />
  </MemoryRouter>;
  const { rerender } = render(view());
  await screen.findByRole("link", { name: "Đối chiếu tài chính ngày này" });
  state.verification++;
  state.read.mockResolvedValueOnce(null);
  rerender(view());
  expect(screen.queryByRole("link", { name: "Đối chiếu tài chính ngày này" })).toBeNull();
  await screen.findByText("Chưa có báo cáo cho ngày này");
  expect(state.read).toHaveBeenCalledTimes(2);
});

it.each(["refresh", "restore"])("primary checks club access again on %s before reading another digest", async mode => {
  mount("primary", "2026-08-09");
  const label = "Đối chiếu tài chính ngày này";
  await screen.findByRole("link", { name: label });
  const reads = state.read.mock.calls.length;
  let release!: () => void;
  state.clubs.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve([]);
  }));
  if (mode === "refresh") {
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  } else {
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  }
  expect(screen.queryByRole("link", { name: label })).toBeNull();
  await waitFor(() => expect(state.clubs).toHaveBeenCalledTimes(2));
  await act(async () => release());
  await screen.findByText("Bạn không có quyền xem CLB này");
  expect(state.read).toHaveBeenCalledTimes(reads);
  expect(screen.queryByText("TEST A")).toBeNull();
});

it("primary preserves the requested club and day only after refreshed access succeeds", async () => {
  mount("primary", "2026-08-09");
  const label = "Đối chiếu tài chính ngày này";
  await screen.findByRole("link", { name: label });
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: false }));
  expect(state.clubs).toHaveBeenCalledTimes(1);
  state.clubs.mockResolvedValueOnce([{ id: club, name: "TEST renamed" }]);
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByRole("link", { name: label });
  expect(state.clubs).toHaveBeenCalledTimes(2);
  expect(state.read).toHaveBeenCalledTimes(2);
  expect(state.read).toHaveBeenLastCalledWith({ clubId: club, reportDate: "2026-08-09" });
  state.clubs.mockRejectedValueOnce(new Error("offline"));
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("Không tải được CLB");
  expect(screen.queryByRole("link", { name: label })).toBeNull();
  expect(state.read).toHaveBeenCalledTimes(2);
});

it("binds a period link to the requested day and clears the revision on date change",async()=>{
  vi.stubEnv("VITE_ASSISTANT_OWNER","true");
  try {
    mount("primary","2026-08-09&supportRevision=3#support-day");
    await screen.findByText("Xem báo cáo CSKH · Bản 3");
    fireEvent.change(screen.getByLabelText("Ngày báo cáo"),{target:{value:"2026-08-10"}});
    await screen.findByText("Xem báo cáo CSKH");
    expect(screen.queryByText("Xem báo cáo CSKH · Bản 3")).toBeNull();
  } finally { vi.unstubAllEnvs(); }
});

it.each(["0", "1.5", "2147483648", "2&supportRevision=3", "1&date=2026-08-09"])(
  "does not substitute a new snapshot for an ambiguous source %s", async revision => {
    mount("primary","2026-08-09&supportRevision="+revision);
    await screen.findByText("Liên kết báo cáo CSKH không hợp lệ");
    expect(state.read).not.toHaveBeenCalled();
    expect(screen.queryByText(/Xem báo cáo CSKH/)).toBeNull();
  },
);

it("retires both panels on a financial permission denial and rechecks club scope on retry", async () => {
  vi.stubEnv("VITE_ASSISTANT_OWNER", "true");
  try {
    state.read.mockRejectedValueOnce(new Error("OWNER_DIGEST_FORBIDDEN"));
    mount("primary", "2026-08-09");
    await screen.findByText("Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.");
    expect(document.querySelector("[data-owner-digest-report], #support-day, #daily-digest-club")).toBeNull();
    state.clubs.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await screen.findByText("Bạn không có quyền xem CLB này");
    expect(state.clubs).toHaveBeenCalledTimes(2);
    expect(state.read).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
  }
});
