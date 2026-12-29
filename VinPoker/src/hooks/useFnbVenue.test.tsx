import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useFnbVenue } from "./useFnbVenue";

const h = vi.hoisted(() => ({ load: vi.fn(), rpc: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "cook" }, loading: false }) }));
vi.mock("@/ops/auth/opsCapabilityLoader", () => ({ loadOpsCapabilities: h.load }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: h.rpc, from: () => ({ select: () => ({ in: async () => ({ data: [{ id: "b", name: "River" }] }) }) }),
} }));

it("rechecks kitchen rights after focus even when staff membership remains valid", async () => {
  const rights = (kitchen: boolean) => ({
    global: { is_super_admin: false }, scope: [{ club_id: "b", can_fnb_server: true, can_fnb_kitchen: kitchen }],
  });
  let complete!:(value: unknown) => void;
  h.load.mockResolvedValueOnce(rights(true)).mockImplementationOnce(() => new Promise(done => { complete = done; }));
  h.rpc.mockResolvedValue({ data: ["b"] });
  const { result } = renderHook(() => useFnbVenue("kitchen"), {
    wrapper: ({ children }) => <MemoryRouter initialEntries={["/fnb/kitchen?club=b"]}>{children}</MemoryRouter>,
  });
  await waitFor(() => expect(result.current.activeClub).toBe("b"));
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(result.current.activeClub).toBeUndefined();
  await waitFor(() => expect(h.load).toHaveBeenCalledTimes(2));
  await act(async () => complete(rights(false)));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.activeClub).toBeUndefined();
  expect(result.current.clubs).toEqual([]);
  expect(h.rpc.mock.calls.map(([name]) => name)).toEqual(["fnb_club_ids", "fnb_club_ids"]);
});
