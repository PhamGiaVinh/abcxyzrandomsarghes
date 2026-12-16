export function cashierWorklistDelay(
  manualBank: boolean,
  elapsedMs: number,
  selected?: { status: string; total_pay: number; received: number },
) {
  if (!manualBank) return 10_000;
  const due = selected?.status === "pending" && selected.total_pay > selected.received;
  // Keep a 50 ms margin above the 1.8 s minimum read interval.
  // Leave time for the peer to render a payment while avoiding back-to-back reads.
  return Math.max(1_000, (due ? 1_850 : 2_000) - elapsedMs);
}
