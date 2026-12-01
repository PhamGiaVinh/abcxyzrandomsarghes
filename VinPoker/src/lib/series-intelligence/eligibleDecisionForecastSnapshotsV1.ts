import type { ForecastSnapshot } from "./captureTypes";
import type { DecisionPacketHorizon } from "./decisionPacketV1";

/** UI eligibility only. The existing packet RPC independently validates the chosen row. */
export function eligibleDecisionForecastSnapshotsV1(input: {
  snapshots: readonly ForecastSnapshot[];
  clubId: string;
  eventId: string;
  horizon: DecisionPacketHorizon;
  targetEventTs: string;
  asOfTs: string;
}): ForecastSnapshot[] {
  const target = Date.parse(input.targetEventTs), now = Date.parse(input.asOfTs);
  if (!Number.isFinite(target) || !Number.isFinite(now)) return [];
  return input.snapshots.filter(snapshot => {
    const issued = Date.parse(snapshot.forecast_issued_at ?? ""), asOf = Date.parse(snapshot.as_of_ts ?? "");
    return snapshot.club_id === input.clubId && snapshot.event_id === input.eventId && snapshot.horizon === input.horizon
      && Date.parse(snapshot.target_event_ts ?? "") === target
      && snapshot.provenance_kind === "engine" && snapshot.provenance_completeness === "complete"
      && snapshot.forecast_identity_eligible === true
      && /^[0-9a-f]{7,64}$/.test(snapshot.code_sha ?? "")
      && /^[0-9a-f]{64}$/.test(snapshot.forecast_instance_id ?? "")
      && /^[0-9a-f]{64}$/.test(snapshot.input_content_hash ?? "")
      && Number.isFinite(issued) && Number.isFinite(asOf) && asOf <= issued && issued <= now && issued < target
      && [snapshot.forecast_low, snapshot.forecast_base, snapshot.forecast_high].every(value => value !== null && Number.isFinite(value) && value >= 0);
  }).sort((a, b) => Date.parse(b.forecast_issued_at!) - Date.parse(a.forecast_issued_at!) || a.id.localeCompare(b.id));
}
