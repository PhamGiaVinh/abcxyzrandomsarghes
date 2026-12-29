import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAccountantCapabilities } from "./useAccountantCapabilities";

const h = vi.hoisted(() => ({
  auth: { user: { id: "operator" }, session: { access_token: "first" }, loading: false },
  read: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => h.auth }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (_name: string, args: unknown) => {
    const result = h.read(args);
    return Object.assign(result, { abortSignal: () => result });
  } },
}));
const grant = { data: { is_accountant: true, staff: true, payroll: true, expenses: true }, error: null };
const denied = { data: null, error: { code: "42501" } };
function open() {
  const client = new QueryClient();
  return renderHook((club: string) => useAccountantCapabilities(club).caps, {
    initialProps: "X",
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}
beforeEach(() => {
  h.auth.session = { access_token: "first" };
  h.read.mockReset().mockResolvedValue(grant);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("does not borrow a grant for the same user and club after login changes", async () => {
  const view = open();
  await waitFor(() => expect(view.result.current.staff).toBe(true));
  h.auth.session = { access_token: "second" };
  h.read.mockResolvedValue(denied);
  view.rerender("X");
  expect(view.result.current.staff).toBe(false);
  await waitFor(() => expect(view.result.current.state).toBe("forbidden"));
});

it("retires the open domain after permissions change without removing the club", async () => {
  vi.useFakeTimers();
  const view = open();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(view.result.current.expenses).toBe(true);
  h.read.mockResolvedValue({ data: { ...grant.data, expenses: false }, error: null });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(view.result.current.expenses).toBe(false);
  expect(view.result.current.staff).toBe(true);
});

it("never treats a string false as an accounting grant", async () => {
  h.read.mockResolvedValue({ data: { ...grant.data, payroll: "false" }, error: null });
  const view = open();
  await waitFor(() => expect(view.result.current.state).not.toBe("loading"));
  expect(view.result.current.payroll).toBe(false);
});
