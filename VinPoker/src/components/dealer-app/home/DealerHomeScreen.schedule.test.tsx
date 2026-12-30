import { act,fireEvent,render,screen } from "@testing-library/react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import { DealerHomeScreen } from "./DealerHomeScreen";
import { FEATURES } from "@/lib/featureFlags";
import { localTodayDate } from "@/lib/dealerApp/clock";

vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
const h=vi.hoisted(()=>({
  today:vi.fn(),week:vi.fn(),retry:vi.fn(),confirm:vi.fn(),checkIn:vi.fn()
}));
vi.mock("@/hooks/dealer/useDealerLink",()=>({useDealerLink:()=>({
  dealer:{dealerId:"d",clubId:"c",fullName:"Test An"},isDealer:true,loading:false
})}));
vi.mock("@/hooks/dealer/useTodayShift",()=>({useTodayShift:h.today}));
vi.mock("@/hooks/dealer/useWeeklySchedule",()=>({useWeeklySchedule:h.week}));
vi.mock("@/hooks/dealer/useShiftActions",()=>({useShiftActions:()=>({confirm:h.confirm,checkIn:h.checkIn,isPending:false})}));
vi.mock("./TableArrivalCard",()=>({TableArrivalCard:()=>null}));
vi.mock("./QuickActionGrid",()=>({QuickActionGrid:()=>null}));
const shift={id:"s",dealerId:"d",clubId:"c",workDate:"2026-12-29",status:"checked_in",
  scheduledStartAt:"2026-12-29T12:00:00Z",scheduledEndAt:"2026-12-29T19:00:00Z",
  checkedInAt:"2026-12-29T11:54:00Z",checkedOutAt:null,role:"Dealer"};
const original=FEATURES.dealerPoolBridge;
beforeEach(()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-29T13:00:00Z"));
  vi.clearAllMocks();
  h.today.mockReturnValue({data:shift,refetch:h.retry});h.week.mockReturnValue({data:[shift],refetch:h.retry});
});
afterEach(()=>{vi.useRealTimers();Object.assign(FEATURES,{dealerPoolBridge:original})});
it("distinguishes failed observations from confirmed empty schedules",()=>{
  h.today.mockReturnValue({isError:true,refetch:h.retry});
  h.week.mockReturnValue({isError:true,refetch:h.retry});
  render(<DealerHomeScreen/>);
  expect(screen.queryByText("Hôm nay bạn không có ca")).toBeNull();
  expect(screen.queryByText("0")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Thử lại"}));
  expect(h.retry).toHaveBeenCalledTimes(2);
});
it("reserves the empty state for an authoritative null and keeps arrivals independent",()=>{
  h.today.mockReturnValue({data:null});render(<DealerHomeScreen/>);
  expect(screen.getByText("Hôm nay bạn không có ca")).toBeVisible();
  expect(document.querySelector("#table-arrivals")).toBeTruthy();
});
it.each([{clubId:"b"},{dealerId:"other"},{workDate:"2026-12-28"},{status:"draft"},{scheduledEndAt:"invalid"}])("does not show another or malformed assignment %o",patch=>{
  h.today.mockReturnValue({data:{...shift,...patch}});
  render(<DealerHomeScreen/>);
  expect(screen.queryByText(/19:00/)).toBeNull();
  expect(screen.getByRole("alert")).toBeVisible();
});
it("hides cached shift controls on a failed read and excludes another club from weekly totals",()=>{
  h.today.mockReturnValue({data:{...shift,status:"published"},isError:true});
  h.week.mockReturnValue({data:[{...shift,workDate:"2026-12-30",clubId:"other",role:"Wrong club"}]});
  render(<DealerHomeScreen/>);
  expect(screen.queryByText("Xác nhận ca")).toBeNull();
  expect(screen.queryByText("Wrong club")).toBeNull();
  expect(screen.queryByText(/40h/)).toBeNull();
});
it("reports check-in from the record without inferring current seating or active pool",()=>{
  Object.assign(FEATURES,{dealerPoolBridge:true});
  render(<DealerHomeScreen/>);
  expect(screen.getByText("18:54")).toHaveAttribute("datetime",shift.checkedInAt);
  expect(screen.queryByText(/Đang trong pool/)).toBeNull();
  expect(screen.queryByText(/40h/)).toBeNull();
  expect(h.checkIn).not.toHaveBeenCalled();
});
it("rolls over at club midnight without writing an attendance marker",async()=>{
  vi.setSystemTime(new Date("2026-12-29T16:59:59Z"));
  render(<DealerHomeScreen/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500)});
  expect(h.today).toHaveBeenLastCalledWith(expect.objectContaining({dealerId:"d",clubId:"c"}),localTodayDate());
  expect(screen.queryByText("18:54")).toBeNull();
  expect(h.checkIn).not.toHaveBeenCalled();expect(h.confirm).not.toHaveBeenCalled();
});
it("shows a closed shift's recorded checkout instead of its scheduled end",()=>{
  const checkedOutAt="2026-12-29T18:42:00Z";
  h.today.mockReturnValue({data:{...shift,status:"closed",checkedOutAt}});
  render(<DealerHomeScreen/>);
  expect(screen.getByText("01:42")).toHaveAttribute("datetime",checkedOutAt);
  expect(screen.queryByText(/Dự kiến vào danh sách/)).toBeNull();
});
it("keeps a paused week from presenting previous totals",()=>{
  h.week.mockReturnValue({isPaused:true,data:[shift],refetch:h.retry});
  render(<DealerHomeScreen/>);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);
  expect(screen.getByText("18:54")).toBeVisible();
});
