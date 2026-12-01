import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ForecastSnapshot } from "./captureTypes";
import type { DecisionEventStateResponse } from "./decisionPacketRuntimeTypes";
import { readForecastEvaluationV1 } from "./forecastEvaluationReadV1";
import { canonicalHash, canonicalize } from "./provenanceHash";
import { prepareRegisteredForecastBaselineV1 } from "./registeredForecastBaselineV1";
import { getDecisionEventState } from "./decisionPacketRpc";

const client = supabase as unknown as SupabaseClient;
type Timing = "ON_TIME" | "LATE_WITHIN_ALLOWED_WINDOW";
/** Must match migration389, including the selection rule BEFORE collecting data. */
export async function registeredComparisonPolicyV1(timing: Timing) {
  const policy = { version: "series-baseline-mae-shadow-v1", mode: "shadow", primaryMetric: "MAE",
    minimumDistinctTargets: 20, protectedMinimumDistinctTargets: 5, automaticPromotion: false,
    horizonPolicyId: "series-research-horizon-policy-v1", horizonTimingStatus: timing, primaryTimingStatus: "ON_TIME",
    successCriterion: "lower_mae_without_protected_regression", unit: "entries", targetMetric: "entries",
    forecastSelection: "first_registered_on_time_per_target_and_configuration",
    actualSelection: "current_authoritative_native_revision", claimScope: "observed_registered_pairs_only",
    groupBy: ["clubId", "eventType", "horizon", "predictorId", "engineVersion", "featureSchemaVersion", "modelConfigHash", "codeSha"] };
  return { ...policy, policyHash: await canonicalHash(policy) };
}

export type RegisteredPairComparison =
  | { status: "off" }
  | { status: "unavailable" }
  | { status: "unqualified" }
  | { status: "missing_history" }
  | { status: "pair"; estimate: string; signedError: string; absoluteError: string;
      primaryTimingEligible: boolean; registeredAt: string; policyHash: string };

export async function readRegisteredForecastComparisonV1(state: DecisionEventStateResponse, snapshot: ForecastSnapshot,
  actorId: string, enabled: boolean, signal: AbortSignal) {
  const result = await readForecastEvaluationV1(state, snapshot, signal);
  if (result.ok === false) return result;
  let comparison: RegisteredPairComparison = { status: "off" };
  if (!enabled) return { ...result, comparison };
  try {
    const { data, error } = await client.rpc("get_series_forecast_baseline_v1", {
      p_club_id: snapshot.club_id, p_snapshot_id: snapshot.id,
    }).abortSignal(signal);
    if (signal.aborted || error || !data || typeof data !== "object" || Array.isArray(data)) throw Error("unverified");
    const r = data as Record<string, unknown>;
    if (r.version !== "series-forecast-baseline-read-v1" || r.actorId !== actorId || r.clubId !== snapshot.club_id
      || r.eventId !== snapshot.event_id || r.snapshotId !== snapshot.id || r.horizon !== snapshot.horizon) throw Error("scope_mismatch");
    if (r.status === "unavailable" && r.reason === "no_registered_baseline") comparison = { status: "unavailable" };
    else if (r.status === "unqualified" && r.reason === "unverified_horizon_registration") comparison = { status: "unqualified" };
    else if (r.status === "registered") {
      const policy = r.policy as Record<string, unknown> | null;
      const timing = policy?.horizonTimingStatus;
      if (timing !== "ON_TIME" && timing !== "LATE_WITHIN_ALLOWED_WINDOW") throw Error("unverified_policy");
      const expectedPolicy = await registeredComparisonPolicyV1(timing);
      const baseline = await prepareRegisteredForecastBaselineV1({ payload: snapshot.forecast_input_payload,
        asOfTs: snapshot.as_of_ts, issuedAt: snapshot.forecast_issued_at,
        horizon: snapshot.horizon as "T-21" | "T-7" | "T-1" | "T-0" });
      if (canonicalize(policy) !== canonicalize(expectedPolicy) || canonicalize(baseline) !== canonicalize(r.baseline)
        || typeof r.registeredAt !== "string" || !Number.isFinite(Date.parse(r.registeredAt))
        || Date.parse(r.registeredAt) >= Date.parse(snapshot.target_event_ts)
        || result.evaluation.targetMetric !== "entries" || result.evaluation.forecastSnapshotId !== snapshot.id) throw Error("unverified_registration");
      if (baseline.estimate === null) comparison = { status: "missing_history" };
      else {
        const signed = BigInt(baseline.estimate) - BigInt(result.evaluation.actual);
        comparison = { status: "pair", estimate: String(baseline.estimate), signedError: String(signed),
          absoluteError: String(signed < 0n ? -signed : signed), primaryTimingEligible: timing === "ON_TIME",
          registeredAt: r.registeredAt, policyHash: expectedPolicy.policyHash };
      }
    } else throw Error("unverified_status");
    const current = await getDecisionEventState(snapshot.event_id);
    if (signal.aborted || current.ok === false || current.value.event.clubId !== snapshot.club_id
      || current.value.event.eventId !== snapshot.event_id || current.value.scoring.eligibility !== "eligible"
      || current.value.scoring.candidatePacketId !== result.evaluation.packetId
      || current.value.scoring.candidateActualRevisionId !== result.evaluation.actualRevisionId) throw Error("pair_changed");
    return { ...result, comparison };
  } catch {
    // A denied/failed read is not "no baseline"; discard the earlier pair too.
    return { ok: false as const, reason: "unverified_or_unavailable" as const };
  }
}
