import type { ScoreBreakdown } from "./pickNextDealer.ts";
import { SWING_POLICY } from "./swingPolicy.ts";

export interface CandidateScoreInput {
  currentState: string;
  restMin: number;
  tier: "A" | "B" | "C";
  tourTier?: "HIGH" | "MEDIUM" | "LOW";
  consecutive: number;
  skills: string[];
  requiredGameTypes?: string[];
  lastTourTier: string;
  lastTableId: string | null;
  currentTableId?: string;
  avgBreakRatio: number | null;
  metric?: { total_break_minutes: number | null; total_worked_minutes: number | null };
  isPrioritySwing: boolean;
  skipFatigueHardCap: boolean;
  fatigueHardCap: boolean;
}

export function scoreDealerCandidate(input: CandidateScoreInput): { score: number; breakdown: ScoreBreakdown } {
  const { currentState, restMin, tier, tourTier, consecutive, skills, requiredGameTypes, lastTourTier, lastTableId, currentTableId, avgBreakRatio, metric, isPrioritySwing, skipFatigueHardCap, fatigueHardCap } = input;
  let score = 0;

  // ── On-break penalty ────────────────────────────────────────────────────────
  // Dealers on_break are eligible but deprioritized vs available dealers.
  // They've rested enough but are currently pulled out of rotation.
  if (currentState === "on_break") { score += SWING_POLICY.scoring.onBreakPenalty; }
  const breakdown: ScoreBreakdown = {
    rest_bonus: 0, tier_bonus: 0,
    back_to_back_penalty: 0, consecutive_penalty: 0,
    mixed_bonus: 0, skill_bonus: 0,
    priority_break_penalty: 0,
    heavy_worker_penalty: 0, consecutive_high_penalty: 0,
    tier_back_to_back_penalty: 0, break_equity_penalty: 0,
    priority_swing_bonus: 0,
    fatigue_penalty: 0,
  };

  // Rest bonus — prefer well-rested dealers
  if (restMin >= SWING_POLICY.scoring.restBonusHighMinutes) { breakdown.rest_bonus = SWING_POLICY.scoring.restBonusHigh; score += SWING_POLICY.scoring.restBonusHigh; }
  else if (restMin >= SWING_POLICY.scoring.restBonusMidMinutes) { breakdown.rest_bonus = SWING_POLICY.scoring.restBonusMid; score += SWING_POLICY.scoring.restBonusMid; }
  else if (restMin >= SWING_POLICY.scoring.restBonusLowMinutes) { breakdown.rest_bonus = SWING_POLICY.scoring.restBonusLow; score += SWING_POLICY.scoring.restBonusLow; }

  // Tier bonus — prefer dealers whose tier matches the table
  if (tourTier === "HIGH") {
    if (tier === "A") { breakdown.tier_bonus = SWING_POLICY.scoring.tierBonusHighA; score += SWING_POLICY.scoring.tierBonusHighA; }
    else if (tier === "B") { breakdown.tier_bonus = SWING_POLICY.scoring.tierBonusHighB; score += SWING_POLICY.scoring.tierBonusHighB; }
  } else if (tourTier === "MEDIUM") {
    if (tier === "B") { breakdown.tier_bonus = SWING_POLICY.scoring.tierBonusMediumB; score += SWING_POLICY.scoring.tierBonusMediumB; }
  } else {
    if (tier === "C") { breakdown.tier_bonus = SWING_POLICY.scoring.tierBonusLowC; score += SWING_POLICY.scoring.tierBonusLowC; }
  }

  // Consecutive penalty — heavy load is tiring
  if (consecutive >= SWING_POLICY.fatigue.consecutivePenaltyThreshold) {
    breakdown.consecutive_penalty = consecutive * SWING_POLICY.scoring.consecutivePenaltyPerSwing;
    score += breakdown.consecutive_penalty;
  }

  // Mixed bonus
  if (skills.includes("Mixed")) { breakdown.mixed_bonus = SWING_POLICY.scoring.mixedBonus; score += SWING_POLICY.scoring.mixedBonus; }

  // Skill bonus — +20 per matching game type
  if (requiredGameTypes) {
    for (const g of requiredGameTypes) {
      if (skills.includes(g)) { breakdown.skill_bonus += SWING_POLICY.scoring.skillBonusPerMatch; score += SWING_POLICY.scoring.skillBonusPerMatch; }
    }
  }

  // Priority break: handled as a TIER-1 HARD GATE in PHASE 1 (excluded until
  // rested ≥ threshold). A2 removed the old -500 soft penalty — a flagged
  // dealer who passed the gate competes normally. breakdown.priority_break_penalty
  // stays 0 (field kept for C1 diagnostics shape).

  // Heavy worker penalty — avoid repeatedly picking the same dealer
  if (consecutive >= SWING_POLICY.fatigue.consecutivePenaltyThreshold) {
    breakdown.heavy_worker_penalty = SWING_POLICY.scoring.heavyWorkerPenaltyPerSwing * (consecutive - SWING_POLICY.scoring.heavyWorkerBaselineSwings);
    score += breakdown.heavy_worker_penalty;
  }

  // Consecutive HIGH penalty — rest after HIGH table assignments
  if (tourTier === "HIGH" && lastTourTier === "HIGH") {
    breakdown.consecutive_high_penalty = SWING_POLICY.scoring.consecutiveHighPenalty;
    score += breakdown.consecutive_high_penalty;
  }

  // Tier-aware back-to-back penalty — reduced penalty if switching tiers
  if (lastTableId && lastTableId === currentTableId) {
    const sameTier = lastTourTier === tourTier;
    breakdown.tier_back_to_back_penalty = sameTier ? SWING_POLICY.scoring.backToBackSameTierPenalty : SWING_POLICY.scoring.backToBackDiffTierPenalty;
    score += breakdown.tier_back_to_back_penalty;
  }

  // ── Break equity penalty ───────────────────────────────────────────────
  // Dealers with below-average break ratio get a small score penalty,
  // making them less likely to be picked for another full swing.
  // avgBreakRatio === null means insufficient data → skip entirely.
  if (avgBreakRatio !== null && avgBreakRatio > 0 && metric) {
    const dealerBreak = metric.total_break_minutes ?? 0;
    const dealerWorked = metric.total_worked_minutes ?? 0;
    const totalDealerTime = dealerBreak + dealerWorked;
    const dealerRatio = totalDealerTime > 0 ? dealerBreak / totalDealerTime : 0;

    if (dealerRatio < avgBreakRatio * SWING_POLICY.scoring.breakEquitySevereRatio) {
      // Significant break deficit: -80 penalty
      breakdown.break_equity_penalty = SWING_POLICY.scoring.breakEquitySeverePenalty;
      score += breakdown.break_equity_penalty;
    } else if (dealerRatio < avgBreakRatio * SWING_POLICY.scoring.breakEquityModerateRatio) {
      // Moderate break deficit: -30 penalty (gentle nudge)
      breakdown.break_equity_penalty = SWING_POLICY.scoring.breakEquityModeratePenalty;
      score += breakdown.break_equity_penalty;
    }
  }

  // Priority swing bonus — +300 ensures the priority table gets next available dealer
  if (isPrioritySwing) {
    breakdown.priority_swing_bonus = SWING_POLICY.scoring.prioritySwingBonus;
    score += SWING_POLICY.scoring.prioritySwingBonus;
  }

  // ── Fatigue penalty (Level 3 emergency override) ────────────────────────
  // When skipFatigueHardCap is active, dealers who haven't rested enough
  // after 4+ consecutive assignments get a -300 score penalty.
  if (skipFatigueHardCap && fatigueHardCap) {
    breakdown.fatigue_penalty = SWING_POLICY.scoring.fatiguePenalty;
    score += breakdown.fatigue_penalty;
  }


  return { score, breakdown };
}

/** Projection at a fresh check-in, after canonical admission/defaults are verified. Not an admission gate. */
export function scoreFreshArrivalCandidate(input: { tier: "A" | "B" | "C"; skills: string[]; avgBreakRatio: number | null }): { score: number; breakdown: ScoreBreakdown } {
  // Canonical _enter_dealer_pool inserts a NEW attendance. The metrics view
  // reports zero assignments/work/break and rest0 at check-in, verified against
  // the actual scheduled-check-in path. This does not assert pool entry occurred.
  return scoreDealerCandidate({ ...input, currentState: "available", restMin: 0,
    consecutive: 0, lastTourTier: "", lastTableId: null,
    metric: { total_break_minutes: 0, total_worked_minutes: 0 },
    isPrioritySwing: false, skipFatigueHardCap: false, fatigueHardCap: false });
}
