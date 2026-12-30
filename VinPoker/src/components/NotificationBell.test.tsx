import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  items: [] as Array<{ type?: string; id: string; title: string; body: string; is_read: boolean }>,
  unreadCount: 0,
  notify: undefined as undefined | ((row: { title: string; body: string }) => void),
  toast: vi.fn(),
  error: null as string | null,
  loading: false,
  refresh: vi.fn(),
  push: false,
  view: vi.fn(),
  markRead: vi.fn(),
}));
vi.mock("@/lib/featureFlags", () => ({FEATURES:{get pushNoticeResume(){return state.push;}}}));
vi.mock("@/hooks/useAuth", () => ({useAuth:()=>({user:{id:"test"},loading:false})}));
vi.mock("sonner", () => ({ toast: state.toast }));
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: (_limit: number, notify?: typeof state.notify, _tab?: string, job?: string) => {
    state.view(_limit,job);
    state.notify = notify;
    return { items: state.items, unreadCount: state.unreadCount, loading: state.loading, error: state.error, markRead: state.markRead, markAllRead: vi.fn(), refresh: state.refresh };
  },
  ICON_FOR: {}, routeForNotification: () => "/notifications", timeAgo: () => "now",
}));
import { NotificationBell } from "./NotificationBell";
import Notifications from "@/pages/Notifications";

function Location() { return <output data-testid="location">{useLocation().pathname}</output>; }

beforeEach(() => { state.push=false; state.view.mockReset(); state.items = []; state.unreadCount = 0; state.notify = undefined; state.toast.mockReset(); state.error = null; state.loading = false; state.refresh.mockReset(); state.markRead.mockReset(); state.markRead.mockResolvedValue(false); });

describe("notification toast freshness", () => {

  it.each(["bell", "page"])("exposes each %s notification as a native keyboard-focusable action", async (surface) => {
    state.items = [{ id: "keyboard", title: "Keyboard TEST", body: "Open safely", is_read: false }];
    state.markRead.mockResolvedValue(true);
    render(<MemoryRouter initialEntries={["/tracker"]}>{surface === "bell" ? <NotificationBell /> : <Notifications />}<Location /></MemoryRouter>);
    if (surface === "bell") fireEvent.click(screen.getByRole("button", { name: /^Thông báo$/ }));
    const action = await screen.findByRole("button", { name: /Keyboard TEST/ });
    expect(action.tagName).toBe("BUTTON");expect(action).toHaveAttribute("type", "button");
    action.focus();expect(action).toHaveFocus();
    fireEvent.click(action);
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/notifications"));
    expect(state.markRead).toHaveBeenCalledOnce();expect(state.markRead).toHaveBeenCalledWith("keyboard");
  });

  it("does not announce historical unread records loaded on page entry", async () => {
    const view = render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    state.items = [{ id: "historical", title: "Registration confirmed", body: "Old registration", is_read: false }];
    state.unreadCount = 6;
    view.rerender(<MemoryRouter><NotificationBell /></MemoryRouter>);
    await waitFor(() => expect(state.toast).not.toHaveBeenCalled());
  });

  it("announces a new scoped INSERT independently of historical unread count", () => {
    render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    expect(state.notify).toBeTypeOf("function");
    act(() => state.notify?.({ title: "New notification", body: "Fresh event" }));
    expect(state.toast).toHaveBeenCalledOnce();
    expect(state.toast).toHaveBeenCalledWith("New notification", { description: "Fresh event" });
  });

  it("shows a retryable read error rather than a false empty list", async () => {
    state.error = "503";
    render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /^Thông báo$/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Không xác minh được thông báo");
    expect(screen.queryByText("Chưa có thông báo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Thử lại$/ }));
    expect(state.refresh).toHaveBeenCalledOnce();
  });

  it("keeps the bell open and does not navigate when marking read is rejected", async () => {
    state.items = [{ id: "test", title: "Test unread", body: "Test", is_read: false }];
    render(<MemoryRouter initialEntries={["/tracker"]}><NotificationBell /><Location /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /^Thông báo$/ }));
    fireEvent.click(await screen.findByText("Test unread"));
    await waitFor(() => expect(state.markRead).toHaveBeenCalledWith("test"));
    expect(screen.getByTestId("location")).toHaveTextContent("/tracker");
    expect(screen.getByText("Test unread")).toBeVisible();
  });

  it("distinguishes chat even when its title imitates a system notice", async () => {
    state.items = [
      { id:"a", type:"chat_message", title:"Thông báo chính thức", body:"Hello", is_read:false },
      { id:"b", type:"registration_confirmed", title:"Flight B", body:"Seat 12", is_read:true },
    ];
    state.unreadCount = 1;
    render(<MemoryRouter><Notifications /></MemoryRouter>);
    expect(screen.getByText("Tin nhắn nhóm")).toBeVisible();
    expect(screen.getByText("Đăng ký giải thành công")).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("tab", {name:"Bản tin"}), {button:0});
    expect(screen.queryByRole("button",{name:"Đọc tất cả"})).toBeNull();
    expect(state.markRead).not.toHaveBeenCalled();
  });

  it("shows page read errors with retry and blocks rejected notification navigation", async () => {
    state.items = [{ id: "test", title: "Test unread", body: "Test", is_read: false }];
    state.unreadCount = 1;
    state.error = "503";
    render(<MemoryRouter initialEntries={["/tracker"]}><Notifications /><Location /></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("Không xác minh được thông báo");
    fireEvent.click(screen.getByRole("button", { name: /^Thử lại$/ }));
    expect(state.refresh).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("Test unread"));
    await waitFor(() => expect(state.markRead).toHaveBeenCalledWith("test"));
    expect(screen.getByTestId("location")).toHaveTextContent("/tracker");
  });
});

describe("private push entry", () => {
  const job="10000000-0000-4000-8000-000000000001";
  it.each([[true,job,1],[false,job,100],[true,"invalid",100]] as const)("uses only a gated UUID for the selected view (%s %s)", (enabled,reference,limit) => {
    state.push=enabled;
    state.items=[];
    state.markRead.mockClear();
    render(<MemoryRouter initialEntries={["/notifications#push="+reference]}><Notifications /></MemoryRouter>);
    expect(state.view).toHaveBeenLastCalledWith(limit,limit===1 ? job : undefined);
    if(limit===1){
      expect(screen.getByText(/không còn khả dụng/)).toBeVisible();
      expect(screen.queryByText("Đọc tất cả")).toBeNull();
      fireEvent.click(screen.getByRole("button",{name:"Xem tất cả"}));
      expect(state.view).toHaveBeenLastCalledWith(100,undefined);
    }
    expect(state.markRead).not.toHaveBeenCalled();
    state.push=false;
  });
});
