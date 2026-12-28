import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFloorReprint } from "./useFloorReprint";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
const data = { ok: true, tournament_id: "tour", entry_id: "entry", receipt_code: "FD-TEST", status: "issued",
  tournament_table_id: "logical", table_session_id: "session", seat_id: "seat", table_number: 2, seat_number: 3,
  player_name: "TEST Player", tournament_name: "TEST Tour", issued_at: "2026-10-10T08:00:00Z", stack_at_issue: 20000 };
const start = () => renderHook(({ actor, tour, entry }) => useFloorReprint(actor, tour, { seat: entry }),
  { initialProps: { actor: "staff", tour: "tour", entry: "entry" } });
const seat = { seat_id: "seat" };
describe("floor reprint", () => {
  it("only opens the server ticket and clears on entry replacement", async () => {
    rpc.mockResolvedValueOnce({ data });
    const h = start();
    await act(() => h.result.current.openReceipt(seat));
    expect(h.result.current.receipt).toMatchObject({ qrValue: "FD-TEST", startingStack: 20000,
      floorSeatContext: { actorId: "staff", tournamentId: "tour", entryId: "entry" } });
    h.rerender({ actor: "staff", tour: "tour", entry: "next" });
    expect(h.result.current.receipt).toBeNull();
  });
  it("never substitutes a seat or entry identifier on failure", async () => {
    const h = start();
    for (const answer of [{ error: new Error("offline") }, { data: { ...data, seat_id: "old" } }]) {
      rpc.mockResolvedValueOnce(answer);
      await act(() => h.result.current.openReceipt(seat));
      expect(h.result.current.receipt).toBeNull();
    }
    rpc.mockClear();
    await act(() => h.result.current.openReceipt({ seat_id: "missing" }));
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["actor","tour","entry","close"])("discards pending lookup after %s changes", async key => {
    let resolve!: (v: unknown) => void;
    rpc.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const h = start();
    const pending = h.result.current.openReceipt(seat);
    if (key === "close") act(() => h.result.current.closeReceipt());
    else h.rerender({ actor: "staff", tour: "tour", entry: "entry", [key]: "other" });
    await act(async () => { resolve({ data }); await pending; });
    expect(h.result.current.receipt).toBeNull();
  });
});
