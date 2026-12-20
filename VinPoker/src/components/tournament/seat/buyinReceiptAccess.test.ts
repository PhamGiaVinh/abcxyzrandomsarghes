import { describe, expect, it } from "vitest";
import { canReadBuyinReceipt, isRetiredSeatForLiveBuyin } from "../../../../supabase/functions/get-buyin-receipt/access";

describe("buy-in receipt actor access", () => {
  const playerId = "player-1";

  it("allows the player who owns the registration", () => {
    expect(canReadBuyinReceipt({ callerId: playerId, playerId, staffAuthorized: false })).toBe(true);
  });

  it("rejects another player even when they know a receipt code", () => {
    expect(canReadBuyinReceipt({ callerId: "other-player", playerId, staffAuthorized: false })).toBe(false);
  });

  it.each(["cashier", "club owner", "super admin"])("allows an authorized %s", () => {
    expect(canReadBuyinReceipt({ callerId: "staff-1", playerId, staffAuthorized: true })).toBe(true);
  });
});

describe("retired seat receipt", () => {
  it.each([
    [{ status: "cancelled" }, "confirmed", null, true],
    [{ cancelled_at: "2026-12-01T00:00:00Z" }, "confirmed", null, true],
    [{ status: "superseded" }, "confirmed", null, true],
    [{ status: "cancelled" }, "pending", null, true],
    [{ status: "cancelled" }, "cancelled", null, false],
    [{ status: "cancelled" }, "confirmed", "paid", false],
    [{ status: "issued", cancelled_at: null }, "confirmed", null, false],
    [null, "pending", null, false],
  ] as const)("checks seat %j with registration %s and refund %s", (seat, reg, refund, hidden) => {
    expect(isRetiredSeatForLiveBuyin(seat, reg, refund)).toBe(hidden);
  });
});
