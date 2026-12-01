import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ForecastSnapshot } from "./captureTypes";
import type { DecisionEventStateResponse } from "./decisionPacketRuntimeTypes";
import { readForecastEvaluationV1 } from "./forecastEvaluationReadV1";
import { canonicalHash, canonicalize } from "./provenanceHash";
import { prepareRegisteredForecastBaselineV1 } from "./registeredForecastBaselineV1";
import { getDecisionEventState } from "./decisionPacketRpc";
import { registeredBaselineSchemaV1 } from "./registeredForecastIssueV1";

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
    groupBy: ["clubId", "eventType", "horizon", "predictorId", "engineVersion", "featureSchemaVersion", "modelConfigHash", "codeSha"] } as const;
  return { ...policy, policyHash: await canonicalHash(policy) };
}

export type RegisteredPairComparison =
  | { status: "off" }
  | { status: "unavailable" }
  | { status: "unqualified" }
  | { status: "missing_history" }
  | { status: "pair"; estimate: string; signedError: string; absoluteError: string;
      primaryTimingEligible: boolean; registeredAt: string; policyHash: string };

export type RegisteredComparisonPolicy = Awaited<ReturnType<typeof registeredComparisonPolicyV1>>;
export type RegistrationSnapshot = Pick<ForecastSnapshot, "id" | "club_id" | "event_id" | "horizon" |
  "as_of_ts" | "forecast_issued_at" | "target_event_ts" | "created_at">;
export type RegisteredBaselineRegistration =
  | { status: "unavailable" }
  | { status: "unqualified" }
  | { status: "registered"; baseline: Awaited<ReturnType<typeof prepareRegisteredForecastBaselineV1>>;
      policy: RegisteredComparisonPolicy; registeredAt: string };

/** Read registration independently of outcomes so selection cannot skip an
 * earlier forecast merely because its result/packet is not currently available. */
export async function readRegisteredBaselineRegistrationV1(snapshot: RegistrationSnapshot, actorId: string, signal: AbortSignal) {
  try {
    const { data, error } = await client.rpc("get_series_forecast_baseline_v1", {
      p_club_id: snapshot.club_id, p_snapshot_id: snapshot.id,
    }).abortSignal(signal);
    if (signal.aborted || error || !data || typeof data !== "object" || Array.isArray(data)) throw Error("unverified");
    const r = data as Record<string, unknown>;
    if (r.version !== "series-forecast-baseline-read-v1" || r.actorId !== actorId || r.clubId !== snapshot.club_id
      || r.eventId !== snapshot.event_id || r.snapshotId !== snapshot.id || r.horizon !== snapshot.horizon) throw Error("scope_mismatch");
    let registration: RegisteredBaselineRegistration;
    if (r.status === "unavailable" && r.reason === "no_registered_baseline") registration = { status: "unavailable" };
    else if (r.status === "unqualified" && r.reason === "unverified_horizon_registration") registration = { status: "unqualified" };
    else if (r.status === "registered") {
      const policy = r.policy as Record<string, unknown> | null, timing = policy?.horizonTimingStatus;
      if (timing !== "ON_TIME" && timing !== "LATE_WITHIN_ALLOWED_WINDOW") throw Error("unverified_policy");
      const expectedPolicy = await registeredComparisonPolicyV1(timing), baseline = registeredBaselineSchemaV1.parse(r.baseline);
      if (canonicalize(policy) !== canonicalize(expectedPolicy) || baseline.clubId !== snapshot.club_id
        || baseline.eventId !== snapshot.event_id || baseline.horizon !== snapshot.horizon
        || Date.parse(baseline.asOfTs) !== Date.parse(snapshot.as_of_ts)
        || Date.parse(baseline.issuedAt) !== Date.parse(snapshot.forecast_issued_at)
        || typeof r.registeredAt !== "string" || !Number.isFinite(Date.parse(r.registeredAt))
        || !Number.isFinite(Date.parse(snapshot.target_event_ts))
        || Date.parse(r.registeredAt) !== Date.parse(snapshot.created_at)
        || Date.parse(r.registeredAt) < Date.parse(snapshot.forecast_issued_at)
        || Date.parse(r.registeredAt) >= Date.parse(snapshot.target_event_ts)) throw Error("unverified_registration");
      registration = { status: "registered", baseline: baseline as Awaited<ReturnType<typeof prepareRegisteredForecastBaselineV1>>,
        policy: expectedPolicy, registeredAt: r.registeredAt };
    } else throw Error("unverified_status");
    return { ok: true as const, registration };
  } catch {
    return { ok: false as const, reason: "unverified_or_unavailable" as const };
  }
}

export async function readRegisteredForecastComparisonV1(state: DecisionEventStateResponse, snapshot: ForecastSnapshot,
  actorId: string, enabled: boolean, signal: AbortSignal) {
  const result = await readForecastEvaluationV1(state, snapshot, signal);
  if (result.ok === false) return result;
  let comparison: RegisteredPairComparison = { status: "off" };
  if (!enabled) return { ...result, comparison };
  try {
    const read = await readRegisteredBaselineRegistrationV1(snapshot, actorId, signal);
    if (read.ok === false) throw Error("unverified_registration");
    const r = read.registration;
    if (r.status === "unavailable" || r.status === "unqualified") comparison = { status: r.status };
    else {
      const baseline = await prepareRegisteredForecastBaselineV1({ payload: snapshot.forecast_input_payload,
        asOfTs: snapshot.as_of_ts, issuedAt: snapshot.forecast_issued_at,
        horizon: snapshot.horizon as "T-21" | "T-7" | "T-1" | "T-0" });
      if (canonicalize(baseline) !== canonicalize(r.baseline) || result.evaluation.targetMetric !== "entries"
        || result.evaluation.forecastSnapshotId !== snapshot.id) throw Error("unverified_registration");
      if (baseline.estimate === null) comparison = { status: "missing_history" };
      else {
        const signed = BigInt(baseline.estimate) - BigInt(result.evaluation.actual);
        comparison = { status: "pair", estimate: String(baseline.estimate), signedError: String(signed),
          absoluteError: String(signed < 0n ? -signed : signed), primaryTimingEligible: r.policy.horizonTimingStatus === "ON_TIME",
          registeredAt: r.registeredAt, policyHash: r.policy.policyHash };
      }
    }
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
