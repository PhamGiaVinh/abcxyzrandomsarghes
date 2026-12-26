import type { TrackerVoiceCoreCommand } from "./parserCore.ts";

// Compare total wagers against the pre-action pot. The minimum includes
// the hand's blind and any full raise increment from this street.
export function wagerChoices(command: TrackerVoiceCoreCommand, pot: number, maxTotal: number, minTotal = 1): number[] {
  const amount = command.amount;
  const value = amount?.value;
  if (!value || !amount || amount.ambiguous || command.requiresConfirmation || command.riskTier !== "EXACT"
    || (command.kind !== "bet_to" && command.kind !== "raise_to")
    || !Number.isSafeInteger(pot) || pot <= 0 || !Number.isSafeInteger(maxTotal) || maxTotal <= 0
    || !Number.isSafeInteger(minTotal) || minTotal < 1
    // The parser also marks bare numerals >= 1000 as explicit. Keep named units literal.
    || (amount.explicitUnit && !/^\d+$/.test(amount.raw ?? ""))
    || /\bchips?$/.test(command.normalizedTranscript)) return [];

  // A short declaration like "30" into 40k uses thousands. Do not infer an all-in.
  if (value < 100 && value * 1000 <= pot && value * 1000 >= Math.max(minTotal,pot / 10)
    && value * 1000 < maxTotal) return [value * 1000];

  if (!/^\d+$/.test(amount.raw ?? "") || value < minTotal || value === maxTotal) return [];
  // Keep a possible literal bet intact. Alternative scales prompt a readback
  // when multiple sizes fit. Never silently downsize a legal overbet.
  const scaled = [10,100,1000].map(divisor => value / divisor)
    .filter(n => Number.isSafeInteger(n) && n < maxTotal && n >= Math.max(minTotal,pot / 4) && n <= pot * 4);
  return value < maxTotal ? [value,...scaled] : scaled;
}

export function interpretWager(command: TrackerVoiceCoreCommand, pot: number, maxTotal: number, minTotal = 1) {
  return wagerChoices(command,pot,maxTotal,minTotal)[0] ?? command.amount?.value ?? null;
}
