import type { TrackerVoiceCoreCommand } from "./parserCore.ts";

// Browser and Edge both use the pot BEFORE this action, including posted chips.
// Never turn a repair into an all-in, override a named unit or adjust a call.
export function interpretWager(command: TrackerVoiceCoreCommand, pot: number, maxTotal: number) {
  const amount = command.amount;
  const value = amount?.value ?? null;
  if (!value || !amount || amount.ambiguous || command.requiresConfirmation || command.riskTier !== "EXACT"
    || (command.kind !== "bet_to" && command.kind !== "raise_to")
    || !Number.isSafeInteger(pot) || pot <= 0 || !Number.isSafeInteger(maxTotal) || maxTotal <= 0
    || /\bchips?$/.test(command.normalizedTranscript)) return value;

  // Short declarations, e.g. "30" into 40k. Keep small literal bets on small pots.
  if (!amount.explicitUnit && value < 100 && value * 1000 <= pot && value * 1000 >= pot / 10
    && value * 1000 < maxTotal) return value * 1000;

  // An ASR digit expansion must be impossible as spoken. Require exactly one
  // plausible scale near the pot. Explicit "k"/"nghìn"/"triệu" never qualify.
  if (value > maxTotal && /^\d+$/.test(amount.raw ?? "")) {
    // Prefer one spurious zero over two for a large raise. Keep it
    // eligible for dealer readback if it reaches the three-pot threshold.
    const shorter = value / 10;
    if (Number.isSafeInteger(shorter) && shorter < maxTotal && shorter >= pot / 2 && shorter <= pot * 4)
      return shorter;
    const choices = [10, 100, 1000].map(divisor => value / divisor)
      .filter(n => Number.isSafeInteger(n) && n < maxTotal && n >= pot / 4 && n <= pot * 2);
    if (choices.length === 1) return choices[0];
  }
  return value;
}
