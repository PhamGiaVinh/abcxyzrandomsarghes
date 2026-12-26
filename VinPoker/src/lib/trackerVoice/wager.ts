import type { TrackerVoiceCoreCommand } from "./parserCore.ts";

// Only the V3 live action queue pins explicit speech to a verified turn.
// A mismatch in a legacy request still follows the narrower wager policy.
export function pinActionToTurn(command: TrackerVoiceCoreCommand, actor:number, seats?:readonly number[]) {
  const spoken=command.spokenSeatNumber;
  return spoken != null && spoken!==actor && Number.isInteger(spoken) && spoken>=1 && spoken<=10
    && command.riskTier==="EXACT" && command.requiresConfirmation===false && !command.amount?.ambiguous
    && ["fold","check","call","all_in","bet_to","raise_to"].includes(command.kind)
    && !!seats && seats.length>=2 && seats.includes(actor);
}

export function emptyWagerSeat(command: Pick<TrackerVoiceCoreCommand,"kind"|"spokenSeatNumber"|"riskTier"|"requiresConfirmation">,
  actor: number, seats?: readonly number[]) {
  const spoken=command.spokenSeatNumber;
  return spoken != null && spoken !== actor && command.riskTier==="EXACT" && !command.requiresConfirmation
    && (command.kind==="bet_to" || command.kind==="raise_to")
    && !!seats && seats.length>=2 && seats.includes(actor) && !seats.includes(spoken);
}

// Compare total wagers against the pre-action pot. The minimum includes
// the hand's blind and any full raise increment from this street.
export function wagerChoices(command: TrackerVoiceCoreCommand, pot: number, maxTotal: number, minTotal = 1): number[] {
  const amount = command.amount;
  const value = amount?.value;
  if (!value || !amount || amount.ambiguous || command.requiresConfirmation || command.riskTier !== "EXACT"
    || (command.kind !== "bet_to" && command.kind !== "raise_to")
    || !Number.isSafeInteger(pot) || pot <= 0 || !Number.isSafeInteger(maxTotal) || maxTotal <= 0
    || !Number.isSafeInteger(minTotal) || minTotal < 1
    || /\bchips?$/.test(command.normalizedTranscript)) return [];

  // ASR sometimes renders "12 thousand" as 120k. Only remove one zero
  // when the literal total exceeds the stack and the result fits the pot.
  if (amount.explicitUnit && !/^\d+$/.test(amount.raw ?? "")) {
    const smaller=value/10;
    return /^\d+0\s*k$/i.test(amount.raw ?? "") && value>maxTotal && smaller<maxTotal
      && Number.isSafeInteger(smaller) && smaller>=Math.max(minTotal,pot/4) && smaller<=2*pot ? [smaller] : [];
  }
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
