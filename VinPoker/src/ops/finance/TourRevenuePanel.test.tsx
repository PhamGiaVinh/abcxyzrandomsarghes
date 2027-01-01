import i18n from "@/i18n";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ live: vi.fn(), final: vi.fn(), notify: [] as Array<() => void>, remove: vi.fn(), client: {} }));
vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({ useSupabaseClient: () => mock.client }));
vi.mock("./tourRevenueRead", async original => ({ ...await original<typeof import("./tourRevenueRead")>(), loadLiveTourRevenue: mock.live, loadFinalTourRevenue: mock.final }));
import TourRevenuePanel from "./TourRevenuePanel";
const tour = { tournamentId: "tour-a", name: "Flight A", eventDay: "2026-11-04", registrationClosedAt: null as string | null,
  buyState: "open" as const,
  provisional: true, paidBuys: 9, waitingSeatBuys: 0, uniquePlayers: 8, refundedBuys: 0, unavailableBuys: 0,
  rake: 90000, serviceFee: 45000, platformFee: 0, collected: 1035000 };
const payload = (clubId = "club-a", rake = 90000) => ({ clubId, asOf: "2026-10-29T09:28:00Z", tours: [{ ...tour, rake }] });
beforeEach(() => {
  mock.notify = []; mock.remove.mockReset(); mock.live.mockReset(); mock.final.mockReset();
  const channel = { on: vi.fn((_event: unknown, _filter: unknown, fn: () => void) => { mock.notify.push(fn); return channel; }), subscribe: vi.fn(() => channel) };
  mock.client = { channel: vi.fn(() => channel), removeChannel: mock.remove };
  mock.live.mockResolvedValue(payload()); mock.final.mockResolvedValue({ status: "buy_open", canExport: false, snapshot: null, capturedAt: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("shows provisional paid rake and blocks official export while buy is open", async () => {
  render(<TourRevenuePanel clubId="club-a" />);
  expect(await screen.findByText("90.000 đ")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Xuất báo cáo rake đã chốt" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Đang mở buy · số tạm thu có thể thay đổi.")).toBeTruthy();
});
it("does not describe legacy completed tours with no close marker as open buy", async () => {
  mock.live.mockResolvedValue({ ...payload(), tours: [{ ...tour, buyState: "terminal" }] });
  render(<TourRevenuePanel clubId="club-a" />);
  expect(await screen.findByText(/Giải đã kết thúc hoặc bị hủy/)).toBeTruthy();
  expect(screen.queryByText("Đang mở buy · số tạm thu có thể thay đổi.")).toBeNull();
  expect((screen.getByRole("button", { name: "Xuất báo cáo rake đã chốt" }) as HTMLButtonElement).disabled).toBe(true);
});
it("refreshes on registration events, then removes its subscription on unmount", async () => {
  const view = render(<TourRevenuePanel clubId="club-a" />);
  await screen.findByText("90.000 đ"); mock.live.mockResolvedValue(payload("club-a", 100000));
  await act(async () => { mock.notify[0](); });
  expect(await screen.findByText("100.000 đ")).toBeTruthy();
  view.unmount(); expect(mock.remove).toHaveBeenCalledTimes(1);
});
it("refreshes the visible revenue on focus after missing updates in a background tab", async () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async () => {});
  expect(screen.getByText("90.000 đ")).toBeTruthy();

  visibility.mockReturnValue("hidden");
  mock.live.mockResolvedValue(payload("club-a", 120000));
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(mock.live).toHaveBeenCalledTimes(1);

  visibility.mockReturnValue("visible");
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(mock.live).toHaveBeenCalledTimes(2);
  expect(screen.getByText("120.000 đ")).toBeTruthy();
  expect(screen.queryByText("90.000 đ")).toBeNull();
});
it("refreshes on visibility return even if the window never receives focus", async () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async () => {});
  expect(screen.getByText("90.000 đ")).toBeTruthy();

  visibility.mockReturnValue("hidden");
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(mock.live).toHaveBeenCalledTimes(1);
  mock.live.mockResolvedValue(payload("club-a", 120000));

  visibility.mockReturnValue("visible");
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(mock.live).toHaveBeenCalledTimes(2);
  expect(screen.getByText("120.000 đ")).toBeTruthy();
  expect(screen.queryByText("90.000 đ")).toBeNull();
});
it("polls when realtime is unavailable without overlapping requests", async () => {
  vi.useFakeTimers(); let resolve: (value: unknown) => void = () => {};
  mock.live.mockImplementation(() => new Promise(r => { resolve = r; }));
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(mock.live).toHaveBeenCalledTimes(1);
  await act(async () => { resolve(payload()); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(mock.live).toHaveBeenCalledTimes(2);
});
it("refreshes after reconnecting without waiting for the next poll", async () => {
  vi.useFakeTimers();
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async () => {});
  expect(screen.getByText("90.000 đ")).toBeTruthy();

  mock.live.mockResolvedValue(payload("club-a", 120000));
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(mock.live).toHaveBeenCalledTimes(2);
  expect(screen.getByText("120.000 đ")).toBeTruthy();
});
it("coalesces reconnect signals received during a pending read into one follow-up", async () => {
  vi.useFakeTimers();
  let settle!: (value: ReturnType<typeof payload>) => void;
  mock.live.mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
  mock.live.mockResolvedValue(payload("club-a", 120000));
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
  });
  expect(mock.live).toHaveBeenCalledTimes(1);

  await act(async () => { settle(payload()); });
  expect(mock.live).toHaveBeenCalledTimes(2);
  expect(screen.getByText("120.000 đ")).toBeTruthy();
});
it("clears failed reads instead of displaying old money as current", async () => {
  render(<TourRevenuePanel clubId="club-a" />); await screen.findByText("90.000 đ");
  mock.live.mockRejectedValue(new Error("unavailable"));
  await act(async () => { mock.notify[0](); });
  expect(await screen.findByRole("alert")).toHaveTextContent("Không tải được rake");
  expect(screen.queryByText("90.000 đ")).toBeNull();
});
it("hides another club immediately and ignores its late response", async () => {
  let resolveA: (value: unknown) => void = () => {};
  mock.live.mockImplementation((_client: unknown, club: string) => club === "club-a" ? new Promise(r => { resolveA = r; }) : Promise.resolve(payload("club-b", 200000)));
  const view = render(<TourRevenuePanel key="a" clubId="club-a" />);
  view.rerender(<TourRevenuePanel key="b" clubId="club-b" />);
  expect(await screen.findByText("200.000 đ")).toBeTruthy();
  await act(async () => { resolveA(payload()); });
  expect(screen.queryByText("90.000 đ")).toBeNull();
});
it("rechecks the snapshot at export click and never exports the live figure", async () => {
  const closed = "2026-10-29T09:28:00Z";
  mock.live.mockResolvedValue({ ...payload(), tours: [{ ...tour, buyState: "closed", rake: 100000, registrationClosedAt: closed }] });
  const report = { status: "final", canExport: true, capturedAt: closed, snapshot: { ...tour, buyState: "closed", provisional: false, registrationClosedAt: closed } };
  mock.final.mockResolvedValue(report);
  const create = vi.fn(() => "blob:report"); Object.defineProperty(URL, "createObjectURL", { configurable: true, value: create });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const view = render(<TourRevenuePanel clubId="club-a" />);
  const button = await screen.findByRole("button", { name: "Xuất báo cáo rake đã chốt" });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  mock.final.mockResolvedValueOnce({ status: "closure_changed", canExport: false, snapshot: null, capturedAt: null });
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("Chưa xuất được");
  expect(click).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(mock.final).toHaveBeenCalledTimes(3);
  expect(create).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link", { name: "Tải lại file CSV đã chuẩn bị" }).getAttribute("href")).toBe("blob:report");
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  view.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:report");
});

const closedAt="2026-10-29T09:28:00.123456Z";
const closedTour={...tour,buyState:"closed",registrationClosedAt:closedAt};
const finalRecord={status:"final",canExport:true,capturedAt:closedAt,snapshot:{...closedTour,provisional:false}};
async function exportFixture(){
  mock.live.mockResolvedValue({...payload(),tours:[closedTour]});
  mock.final.mockResolvedValue(finalRecord);
  const create=vi.fn(()=>"blob:one");
  Object.defineProperty(URL,"createObjectURL",{configurable:true,value:create});
  Object.defineProperty(URL,"revokeObjectURL",{configurable:true,value:vi.fn()});
  const click=vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  const view=render(<TourRevenuePanel clubId="club-a"/>);
  const button=await screen.findByRole("button",{name:"Xuất báo cáo rake đã chốt"});
  await waitFor(()=>expect(button).toBeEnabled());
  return {view,button,create,click};
}

it("discards an export if the selected tournament disappears before the download",async()=>{
  const {button,create,click}=await exportFixture();
  let done!:(v:unknown)=>void;
  mock.final.mockReturnValueOnce(new Promise(resolve=>{done=resolve}));
  fireEvent.click(button);
  mock.live.mockResolvedValue({...payload(),tours:[{...tour,tournamentId:"tour-b",name:"Flight B"}]});
  await act(async()=>{mock.notify[1]()});
  expect(screen.getByRole("combobox")).toBeEnabled();
  await act(async()=>done(finalRecord));
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});

it("rejects another close of the same tournament even within the same millisecond",async()=>{
  const {button,click}=await exportFixture();
  mock.final.mockResolvedValueOnce({...finalRecord,snapshot:{...finalRecord.snapshot,registrationClosedAt:"2026-10-29T09:28:00.123457Z"}});
  fireEvent.click(button);
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Chưa xuất được"));
  expect(click).not.toHaveBeenCalled();
});
it("revokes a prepared download as soon as the same tour reopens",async()=>{
  const {button}=await exportFixture();
  fireEvent.click(button);
  await screen.findByRole("link",{name:/Tải lại/});
  mock.live.mockResolvedValue(payload());
  await act(async()=>{mock.notify[1]()});
  expect(screen.queryByRole("link",{name:/Tải lại/})).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:one");
});

it("coalesces live registration and tournament changes during a pending read",async()=>{
  let done!:(v:unknown)=>void;
  mock.live.mockReturnValueOnce(new Promise(resolve=>{done=resolve}));
  mock.live.mockResolvedValue(payload("club-a",120000));
  render(<TourRevenuePanel clubId="club-a"/>);
  act(()=>{mock.notify[0]();mock.notify[0]();mock.notify[1]()});
  expect(mock.live).toHaveBeenCalledTimes(1);
  await act(async()=>done(payload()));
  expect(mock.live).toHaveBeenCalledTimes(2);
  expect(screen.getByText("120.000 đ")).toBeVisible();
});

it("blocks a second capture for the same marker until it is reviewed",async()=>{
  const {button,click}=await exportFixture();
  mock.final.mockResolvedValueOnce({...finalRecord,capturedAt:"2026-10-29T09:29:00Z"});
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("Chưa xuất được");
  expect(click).not.toHaveBeenCalled();
});
it("does not enable export for an earlier close that arrives on the first read",async()=>{
  mock.live.mockResolvedValue({...payload(),tours:[closedTour]});
  mock.final.mockResolvedValue({...finalRecord,snapshot:{...finalRecord.snapshot,registrationClosedAt:"2026-10-29T09:27:00Z"}});
  render(<TourRevenuePanel clubId="club-a"/>);
  await screen.findByText(/Chưa tải được báo cáo chốt/);
  expect(screen.getByRole("button",{name:"Xuất báo cáo rake đã chốt"})).toBeDisabled();
});

it.each([
  ["en","Tournament rake"],["ko","대회별 레이크"],["ja","大会別レーキ"],
  ["zh-CN","各赛事抽水"],["th","เรคตามการแข่งขัน"],["vi","Rake theo giải"]
])("localizes the rake panel and selected tournament in %s",async (language,heading)=>{
  try {
    await i18n.changeLanguage(language);
    render(<TourRevenuePanel clubId="club-a" />);
    await screen.findByRole("combobox");
    expect(screen.getByRole("heading")).toHaveTextContent(heading);
    expect(document.body.textContent).not.toMatch(/rakePanel\.|{{/);
    if(language!=="vi") expect(document.body.textContent).not.toMatch(/Làm mới|đang|tạm thu|báo cáo/i);
  } finally { cleanup(); await i18n.changeLanguage("vi"); }
});
it("marks frozen revisions stale and recovers only on a fresh reading",async()=>{
  vi.useFakeTimers();
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async()=>{});
  expect(screen.getByText("90.000 đ")).toBeVisible();
  await act(async()=>{await vi.advanceTimersByTimeAsync(16000)});
  expect(screen.getByText(/Dữ liệu có thể đã cũ/)).toBeVisible();
  mock.live.mockResolvedValue({...payload(),asOf:"2026-10-29T09:28:20Z"});
  await act(async()=>{await vi.advanceTimersByTimeAsync(5000)});
  expect(screen.queryByText(/Dữ liệu có thể đã cũ/)).toBeNull();
});
it("indicates offline and resync without discarding the previous amount",async()=>{
  vi.useFakeTimers();
  render(<TourRevenuePanel clubId="club-a" />);
  await act(async()=>{});
  fireEvent(window,new Event("offline"));
  expect(screen.getByText(/Mất kết nối/)).toBeVisible();
  expect(screen.getByText("90.000 đ")).toBeVisible();
  mock.live.mockReturnValueOnce(new Promise(()=>{}));
  fireEvent(window,new Event("online"));
  await act(async()=>{await vi.advanceTimersByTimeAsync(1200)});
  expect(screen.getByText(/Đang đồng bộ/)).toBeVisible();
});

it("requires a connection to request an official snapshot",async()=>{
  mock.live.mockResolvedValue({ ...payload(), tours:[closedTour] });
  mock.final.mockResolvedValue(finalRecord);
  render(<TourRevenuePanel clubId="club-a" />);
  const button = await screen.findByRole("button",{name:"Xuất báo cáo rake đã chốt"});
  await waitFor(()=>expect(button).toBeEnabled());
  fireEvent(window,new Event("offline"));
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(mock.final).toHaveBeenCalledTimes(1);
  fireEvent(window,new Event("online"));
  await waitFor(()=>expect(button).toBeEnabled());
});

it("revokes the prepared file offline and checks live scope and the official capture before re-enabling export",async()=>{
  const {button}=await exportFixture();
  fireEvent.click(button);
  await screen.findByRole("link");
  fireEvent(window,new Event("offline"));
  expect(screen.queryByRole("link")).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:one");
  expect(button).toBeDisabled();
  let resume!:(v:unknown)=>void;
  mock.live.mockReturnValueOnce(new Promise(resolve=>{resume=resolve}));
  let verify!:(v:unknown)=>void;
  mock.final.mockReturnValueOnce(new Promise(resolve=>{verify=resolve}));
  fireEvent(window,new Event("online"));
  expect(button).toBeDisabled();
  await act(async()=>resume({...payload(),tours:[closedTour]}));
  expect(button).toBeDisabled();
  expect(mock.final).toHaveBeenCalledTimes(3);
  await act(async()=>verify(finalRecord));
  expect(button).toBeEnabled();
});
it.each(["offline","hidden"])("never downloads a late CSV after going %s",async event=>{
  const {button,click,create}=await exportFixture();
  let finish!:(v:unknown)=>void;
  mock.final.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}));
  fireEvent.click(button);
  if(event==="offline")fireEvent(window,new Event("offline"));
  else{
    vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
    fireEvent(document,new Event("visibilitychange"));
  }
  await act(async()=>finish(finalRecord));
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});
it("pauses polling offline, ignores late readings and suppresses a false delta on reconnect",async()=>{
  vi.useFakeTimers();
  render(<TourRevenuePanel clubId="club-a"/>);
  await act(async()=>{});
  let finish!:(v:unknown)=>void;
  mock.live.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}));
  await act(async()=>mock.notify[0]());
  fireEvent(window,new Event("offline"));
  await act(async()=>finish(payload("club-a",990000)));
  expect(screen.getByText("90.000 đ")).toBeVisible();
  fireEvent.focus(window);
  await act(async()=>{mock.notify[0]();await vi.advanceTimersByTimeAsync(30000)});
  expect(mock.live).toHaveBeenCalledTimes(2);
  mock.live.mockResolvedValue({...payload("club-a",120000),asOf:"2026-10-29T09:29:00Z"});
  await act(async()=>fireEvent(window,new Event("online")));
  await act(()=>vi.advanceTimersByTimeAsync(400));
  expect(screen.getByText("120.000 đ")).toBeVisible();
  expect(screen.queryByText(/\+30.000/)).toBeNull();
});
it("does not regress revenue or reopen an earlier close for out-of-order PostgreSQL microseconds",async()=>{
  mock.live.mockResolvedValueOnce({...payload(),asOf:"2026-10-29T09:28:00.123457Z"});
  render(<TourRevenuePanel clubId="club-a"/>);
  await screen.findByText("90.000 đ");
  mock.live.mockResolvedValueOnce({...payload("club-a",10000),asOf:"2026-10-29T16:28:00.123456+07:00"});
  await act(async()=>mock.notify[1]());
  expect(screen.queryByText("10.000 đ")).toBeNull();
  expect(screen.getByText("90.000 đ")).toBeVisible();
});
it("keeps the official file locked when reconnecting returns a different close",async()=>{
  const {button}=await exportFixture();
  fireEvent(window,new Event("offline"));
  mock.final.mockResolvedValueOnce({...finalRecord,snapshot:{...finalRecord.snapshot,registrationClosedAt:"2026-10-29T09:28:00.123457Z"}});
  await act(async()=>fireEvent(window,new Event("online")));
  expect(button).toBeDisabled();
});

it("uses the same Vietnam time as the flight breakdown even when the device date differs",async()=>{
  mock.live.mockResolvedValueOnce({...payload(),asOf:"2026-10-29T18:00:01Z"});
  render(<TourRevenuePanel clubId="club-a"/>);
  const time=await screen.findByText(/GMT\+7/);
  expect(time).toHaveTextContent("01:00:01");
  expect(time).toHaveTextContent("30/10/2026");
});
it("does not leave the export link usable after returning with access removed",async()=>{
  const {button}=await exportFixture();
  fireEvent.click(button);
  await screen.findByRole("link");
  const tick=vi.spyOn(document,"visibilityState","get");
  tick.mockReturnValue("hidden");
  fireEvent(document,new Event("visibilitychange"));
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByText("90.000 đ")).toBeNull();
  tick.mockReturnValue("visible");
  mock.live.mockRejectedValueOnce(new Error("permission removed"));
  fireEvent(document,new Event("visibilitychange"));
  await screen.findByRole("alert");
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByText("90.000 đ")).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:one");
});

it("labels only differing KPIs with official values and clears the explanation when live catches up", async()=>{
  mock.live.mockResolvedValue({...payload(),tours:[{...closedTour,rake:120000,paidBuys:10}]});
  mock.final.mockResolvedValue(finalRecord);
  render(<TourRevenuePanel clubId="club-a"/>);
  expect(await screen.findByRole("note")).toHaveTextContent("CSV");
  expect(screen.getByText("120.000 đ").closest("dd")).toHaveTextContent("Đã chốt · 90.000 đ");
  expect(screen.getByText("10").closest("dd")).toHaveTextContent("Đã chốt · 9");
  expect(screen.getByText("45.000 đ").closest("dd")).not.toHaveTextContent("Đã chốt");
  expect(screen.getByText("8").closest("dd")).not.toHaveTextContent("Đã chốt");
  mock.live.mockResolvedValue({...payload(),tours:[closedTour],asOf:"2026-10-29T09:29:00Z"});
  await act(async()=>mock.notify[0]());
  expect(screen.queryByRole("note")).toBeNull();
  expect(screen.queryByText("Đã chốt · 9")).toBeNull();
});
it("does not turn an absent live amount into zero or conceal the confirmed fee", async()=>{
  mock.live.mockResolvedValue({...payload(),tours:[{...closedTour,serviceFee:null,unavailableBuys:1}]});
  mock.final.mockResolvedValue(finalRecord);
  render(<TourRevenuePanel clubId="club-a"/>);
  expect(await screen.findByRole("note")).toHaveTextContent("CSV");
  expect(screen.getByText("Đã chốt · 45.000 đ").closest("dd")).toHaveTextContent("Chưa đủ dữ liệu");
  expect(screen.queryByText("0 đ")).toBeNull();
});

it("keeps the initially displayed flight through poll reordering and a newly paid flight",async()=>{
  const b={...tour,tournamentId:"tour-b",name:"Flight B",rake:180000};
  mock.live.mockResolvedValue({...payload(),tours:[{...b,paidBuys:0},tour]});
  render(<TourRevenuePanel clubId="club-a" />);
  const select=await screen.findByRole("combobox");
  expect(select).toHaveValue("tour-a");
  mock.live.mockResolvedValue({...payload(),tours:[b,tour]});
  await act(async()=>mock.notify[0]());
  expect(select).toHaveValue("tour-a");
  expect(screen.getByText("90.000 đ")).toBeVisible();
  expect(mock.final).not.toHaveBeenCalledWith(mock.client,"tour-b");
});
it("requires reselection after a selected flight disappears, even over a temporary empty result",async()=>{
  const b={...tour,tournamentId:"tour-b",name:"Flight B",rake:180000};
  mock.live.mockResolvedValue({...payload(),tours:[tour,b]});
  render(<TourRevenuePanel clubId="club-a" />);
  fireEvent.change(await screen.findByRole("combobox"),{target:{value:"tour-b"}});
  await screen.findByText("180.000 đ");
  mock.final.mockClear();
  for(const tours of [[],[tour],[tour,b]]){
    mock.live.mockResolvedValue({...payload(),tours});
    await act(async()=>mock.notify[0]());
    expect(screen.queryByText("90.000 đ")).toBeNull();
    expect(screen.queryByText("180.000 đ")).toBeNull();
    expect(screen.queryByRole("button",{name:"Xuất báo cáo rake đã chốt"})).toBeNull();
    expect(mock.final).not.toHaveBeenCalled();
  }
  expect(screen.getByRole("combobox")).toHaveValue("");
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"tour-a"}});
  expect(await screen.findByText("90.000 đ")).toBeVisible();
});

it("distinguishes namesake events even when dates and short identifiers collide", async () => {
  const a = {...tour, tournamentId:"event-a-12345678"};
  const b = {...tour, tournamentId:"event-b-12345678", rake:180000};
  const c = {...tour, tournamentId:"event-c-88888888", eventDay:null};
  mock.live.mockResolvedValue({...payload(), tours:[a,b,c]});
  render(<TourRevenuePanel clubId="club-a"/>);
  const select=await screen.findByRole("combobox");
  const options=screen.getAllByRole("option");
  expect(new Set(options.map(o=>o.textContent)).size).toBe(3);
  expect(options[1]).toHaveTextContent("2026-11-04");
  expect(options[1]).toHaveTextContent("event-b-12345678");
  fireEvent.change(select,{target:{value:b.tournamentId}});
  expect(screen.getByText("180.000 đ")).toBeVisible();
  mock.live.mockResolvedValue({...payload(),tours:[c,b,a]});
  await act(async()=>mock.notify[0]());
  expect(select).toHaveValue(b.tournamentId);
  expect(screen.getByText("180.000 đ")).toBeVisible();
});
