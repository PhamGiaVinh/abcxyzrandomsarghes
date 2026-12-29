import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { RequestShiftDialog } from "./RequestShiftDialog";

const h = vi.hoisted(() => ({
  rpc: vi.fn(), order: vi.fn(), success: vi.fn(), error: vi.fn(), close: vi.fn(), club: "a",
}));
vi.mock("sonner", () => ({ toast: { success: h.success, error: h.error } }));
vi.mock("@/hooks/dealer/useDealerLink", () => ({
  useDealerLink: () => ({ dealer: { clubId: h.club, dealerId: h.club } }),
}));
vi.mock("@/lib/dealerApp/dataSource", () => ({ dealerDataSource: () => "live" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: h.rpc, from: () => ({
    select() { return this; }, eq() { return this; }, order: h.order,
  }) },
}));
const receipt = { outcome: "submitted", kind: "preferred", request_id: "10000000-0000-4000-8000-000000000009" };
function mount(date = "2099-06-15") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = () => <QueryClientProvider client={client}>
    <RequestShiftDialog dealerId={h.club} open initialDate={date} onOpenChange={h.close} />
  </QueryClientProvider>;
  const view = render(ui());
  return () => view.rerender(ui());
}
const send = () => screen.getByRole("button", { name: "Gửi yêu cầu" });
beforeEach(() => {
  vi.resetAllMocks();
  h.club = "a";
  h.order.mockResolvedValue({ data: [{ id: "early", club_id: "a", label: "Early" }], error: null });
  h.rpc.mockResolvedValue({ data: receipt, error: null });
});
it.each([null, {}, { ...receipt, request_id: null }, { ...receipt, kind: "leave" },
  { ...receipt, outcome: "requested" }])("retains an unconfirmed submission %j", async data => {
  h.rpc.mockResolvedValue({ data, error: null });
  mount();
  fireEvent.click(await screen.findByText("Early"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "keep" } });
  fireEvent.click(send());
  await waitFor(() => expect(h.rpc).toHaveBeenCalledOnce());
  await waitFor(() => expect(send()).toBeEnabled());
  expect(h.success).not.toHaveBeenCalled();
  expect(h.close).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox")).toHaveValue("keep");
  expect(screen.getByRole("alert")).toBeVisible();
});
it("never sends a past date", async () => {
  mount("2000-01-01");
  fireEvent.click(await screen.findByText("Early"));
  expect(send()).toBeDisabled();
});
it("does not carry a note or template to another club", async () => {
  const refresh = mount();
  fireEvent.click(await screen.findByText("Early"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "private" } });
  h.order.mockImplementation(() => new Promise(() => {}));
  h.club = "b";
  refresh();
  expect(screen.queryByText("Early")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(send()).toBeDisabled();
});
it("distinguishes failed template reads from an empty list", async () => {
  h.order.mockResolvedValue({ data: null, error: {} });
  mount();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(send()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Xin nghỉ" }));
  expect(send()).toBeEnabled();
});
it("sends one request for repeated clicks and waits for the receipt", async () => {
  let finish!: (result: unknown) => void;
  h.rpc.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  mount();
  fireEvent.click(await screen.findByText("Early"));
  const button = send();
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(h.rpc).toHaveBeenCalledOnce());
  expect(h.close).not.toHaveBeenCalled();
  expect(h.rpc).toHaveBeenCalledWith("dealer_submit_availability", {
    p_dealer_id: "a", p_kind: "preferred", p_work_date: "2099-06-15", p_template_id: "early", p_note: null,
  });
  finish({ data: receipt, error: null });
  await waitFor(() => expect(h.close).toHaveBeenCalledWith(false));
  expect(h.success).toHaveBeenCalledOnce();
});
it.each([["Xin nghỉ", "leave"], ["Báo bận", "unavailable"]])("requires a matching receipt for %s", async (label, kind) => {
  h.rpc.mockResolvedValueOnce({ data: null, error: null })
    .mockResolvedValueOnce({ data: { ...receipt, outcome: "requested", kind }, error: null });
  mount();
  fireEvent.click(await screen.findByText(label));
  fireEvent.click(send());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(h.close).not.toHaveBeenCalled();
  fireEvent.click(send());
  await waitFor(() => expect(h.close).toHaveBeenCalledOnce());
  expect(h.rpc).toHaveBeenLastCalledWith("dealer_request_leave_or_swap", {
    p_dealer_id: "a", p_work_date: "2099-06-15", p_kind: kind, p_note: null,
  });
  expect(h.success).toHaveBeenCalledOnce();
});
it("rejects an unrelated template response and retries on the current club", async () => {
  h.order.mockResolvedValueOnce({ data: [{ id: "other", label: "Wrong club", club_id: "b" }] });
  mount();
  await screen.findByRole("alert");
  expect(screen.queryByText("Wrong club")).toBeNull();
  expect(send()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByText("Early")).toBeVisible();
  expect(send()).toBeEnabled();
});
it("accepts an available request without a template when the list is empty", async () => {
  h.order.mockResolvedValue({ data: [] });
  h.rpc.mockResolvedValue({ data: { ...receipt, kind: "available" } });
  mount();
  await screen.findByText(/Chưa có mẫu ca/);
  fireEvent.click(screen.getByText("Rảnh mọi ca"));
  fireEvent.click(send());
  await waitFor(() => expect(h.close).toHaveBeenCalledWith(false));
  expect(h.rpc).toHaveBeenCalledWith("dealer_submit_availability", {
    p_dealer_id: "a", p_kind: "available", p_work_date: "2099-06-15", p_template_id: null, p_note: null,
  });
});
