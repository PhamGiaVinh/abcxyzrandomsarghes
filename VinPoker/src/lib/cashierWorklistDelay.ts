export function cashierWorklistDelay(manualBank: boolean, elapsedMs: number) {
  // Avoid back-to-back reads when the server is slow.
  return manualBank ? Math.max(1_000, 2_000 - elapsedMs) : 10_000;
}
