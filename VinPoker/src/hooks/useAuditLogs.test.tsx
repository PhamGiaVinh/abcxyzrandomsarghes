import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useAuditLogs } from "./useDealerSwing";

const h = vi.hoisted(() => ({ id: "first", read: vi.fn(), select: vi.fn(), filter: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: h.id } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q = {
    select: (fields: string) => { h.select(fields); return q; },
    in: (name: string, values: string[]) => { h.filter(name, values); return q; },
    order: () => q, limit: () => q, abortSignal: () => q, returns: h.read,
  };
  return q;
} } }));
it("isolates operational history by club and actor and distinguishes errors from empty results", async () => {
  const client = new QueryClient();
  const wrapper = ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  h.read.mockResolvedValueOnce({data:[{id:"1", action:"assign", dealer_name:"A", table_name:"12", extra:"omit"}]})
    .mockResolvedValueOnce({data:[],error:{message:"denied"}}).mockResolvedValueOnce({data:[]});
  const view = renderHook(({ club }) => useAuditLogs([club]), {wrapper,initialProps:{club:"a"}});
  await waitFor(() => expect(view.result.current.status).toBe("ready"));
  expect(h.select).toHaveBeenCalledWith("id, action, created_at, dealer_name:payload->>dealer_name, table_name:payload->>table_name");
  expect(h.filter).toHaveBeenCalledWith("action",["assign","mass_assign","checkout_dealer","table_closed","telegram_failed","tournament_break"]);
  expect(view.result.current.logs[0]).not.toHaveProperty("extra");
  view.rerender({club:"b"});
  expect(view.result.current.logs).toEqual([]);
  await waitFor(() => expect(view.result.current.status).toBe("unavailable"));
  h.id = "second";
  view.rerender({club:"b"});
  await waitFor(() => expect(view.result.current.status).toBe("ready"));
  expect(view.result.current.logs).toEqual([]);
  expect(h.read).toHaveBeenCalledTimes(3);
});
