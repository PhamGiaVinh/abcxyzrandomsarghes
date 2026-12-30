import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DailyScheduleScreen } from "./DailyScheduleScreen";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const query = vi.hoisted(() => ({ data: null, isError: true, isFetching: false, refetch: vi.fn() }));
vi.mock("@/hooks/dealer/useDealerLink", () => ({
  useDealerLink: () => ({ isDealer: true, dealer: { dealerId: "test" } }),
}));
vi.mock("@/hooks/dealer/useTodayShift", () => ({ useTodayShift: () => query }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback, i18n: { language: "vi" } }),
}));

it("only shows an empty day after a successful read and suppresses duplicate retries", () => {
  const { rerender } = render(<DailyScheduleScreen />);
  expect(screen.queryByText("Không có ca trong ngày này")).toBeNull();
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  query.isFetching = true;
  rerender(<DailyScheduleScreen />);
  expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
  expect(query.refetch).toHaveBeenCalledTimes(1);
  query.isError = query.isFetching = false;
  rerender(<DailyScheduleScreen />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Không có ca trong ngày này")).toBeVisible();
});
