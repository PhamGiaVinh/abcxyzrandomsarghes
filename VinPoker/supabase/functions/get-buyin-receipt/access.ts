export type BuyinReceiptAccessInput = {
  callerId: string;
  playerId: string;
  staffAuthorized: boolean;
};

/** Pure BOLA/IDOR guard shared by the Edge handler and its actor-matrix test. */
export function canReadBuyinReceipt(
  { callerId, playerId, staffAuthorized }: BuyinReceiptAccessInput,
): boolean {
  return callerId === playerId || staffAuthorized;
}

/** A cancelled seat can remain visible in a cancelled or refunded buy-in's history.
 * A live registration must never turn that old seat back into a valid QR. */
export function isRetiredSeatForLiveBuyin(
  receipt: { status?: unknown; cancelled_at?: unknown } | null,
  registrationStatus: unknown,
  refundStatus: unknown,
): boolean {
  return receipt !== null &&
    (receipt.status === "cancelled" || receipt.status === "superseded" || receipt.cancelled_at != null) &&
    registrationStatus !== "cancelled" && refundStatus !== "paid";
}
