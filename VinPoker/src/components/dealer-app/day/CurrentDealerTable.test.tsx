import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DailyScheduleScreen } from "./DailyScheduleScreen";

const api = vi.hoisted(() => ({ rpc: vi.fn(), dealerId: "first", source: "live" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: api.rpc } }));
vi.mock("@/hooks/dealer/useDealerLink", () => ({
  useDealerLink: () => ({ isDealer: true, source: api.source,
    dealer: { dealerId: api.dealerId, clubId: "club", userId: "self" } }),
}));
vi.mock("@/hooks/dealer/useTodayShift", () => ({ useTodayShift: () => ({ data: null }) }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback, i18n: { language: "vi" } }),
}));

beforeEach(() => {
  api.rpc.mockReset();
  api.dealerId = "first";
  api.source = "live";
});

function view() {
  const client = new QueryClient();
  const tree = () => <QueryClientProvider client={client}><DailyScheduleScreen /></QueryClientProvider>;
  const mounted = render(tree());
  return () => mounted.rerender(tree());
}

it("shows the current table independently of schedule and hides it on other days", async () => {
  api.rpc.mockResolvedValue({ data: 7, error: null });
  view();
  expect(await screen.findByText("Bàn 7")).toBeVisible();
  expect(screen.getByText("Chưa xếp ca cho ngày này")).toBeVisible();
  expect(api.rpc).toHaveBeenCalledWith("get_my_current_dealer_table_v1", { p_club_id: "club", p_dealer_id: "first" });
  fireEvent.click(screen.getByText("Ngày mai"));
  expect(screen.queryByText("Bàn 7")).toBeNull();
});

it("discards a late result after switching dealer", async () => {
  let finish!: (v: unknown) => void;
  api.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue({ data: 2, error: null });
  const refresh = view();
  await waitFor(() => expect(api.rpc).toHaveBeenCalledTimes(1));
  api.dealerId = "second";
  refresh();
  expect(await screen.findByText("Bàn 2")).toBeVisible();
  finish({ data: 9, error: null });
  await waitFor(() => expect(screen.getByText("Bàn 2")).toBeVisible());
  expect(screen.queryByText("Bàn 9")).toBeNull();
});

it("distinguishes a failed lookup from no current assignment", async () => {
  api.rpc.mockResolvedValueOnce({ error: new Error("offline") }).mockResolvedValue({ data: null, error: null });
  view();
  fireEvent.click(await screen.findByText("Tải lại bàn"));
  await waitFor(() => expect(screen.queryByText("Tải lại bàn")).toBeNull());
  expect(api.rpc).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Bàn đang phụ trách")).toBeNull();
});

it("does not request live tables during a preview", () => {
  api.source = "mock";
  view();
  expect(api.rpc).not.toHaveBeenCalled();
});
