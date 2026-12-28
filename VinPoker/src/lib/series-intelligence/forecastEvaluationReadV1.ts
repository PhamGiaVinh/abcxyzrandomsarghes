import { supabase } from "@/integrations/supabase/client";
import type { ForecastSnapshot } from "./captureTypes";
import type { DecisionEventStateResponse } from "./decisionPacketRuntimeTypes";
import { normalizeForecastEvaluationRowsV1 } from "./forecastEvaluationRowsV1";
import { getDecisionEventState } from "./decisionPacketRpc";

// Share the same read-only getter across the single-event and cohort comparisons.
export { getDecisionEventState };

// Fixed owner-RLS reads only. Text casts preserve integers before JSON parsing:
// https://docs.postgrest.org/en/v13/references/api/tables_views.html#casting-columns
export const EVALUATION_PACKET_COLUMNS = "id,schema_version,club_id,event_id,decision_horizon,target_metric,as_of_ts,source_cutoff,target_event_ts,forecast_snapshot_id,forecast_state,manual_expectation::text,public_evidence_manifest,registration_slice_manifest,campaign_slice_manifest,known_information,recommended_action,recommendation_source_kind,recommendation_source_ref,owner_decision,public_action,decision_reason,alternatives,assumptions,uncertainty_notes,supersedes_packet_id,correction_reason,content_hash,packet_state,frozen_at";
export const EVALUATION_ACTUAL_COLUMNS = "id,schema_version,club_id,event_id,outcome_scope,finality,source_kind,source_timestamp_state,source_timestamp,captured_at,reconciliation_status,entries_availability,entries_value::text,unique_players_availability,unique_players_value::text,total_bullets_availability,total_bullets_value::text,reentries_availability,reentries_value::text,registration_records_availability,registration_records_value::text,paid_places_availability,paid_places_value::text,prize_pool_availability,prize_pool_amount_minor::text,prize_pool_currency,prize_pool_scale,overlay_availability,overlay_amount_minor::text,overlay_currency,overlay_scale,supersedes_revision_id,reconciles_auto_revision_id,reconciles_manual_revision_id,idempotency_key,correction_reason,content_hash";

interface ReadResult { data: unknown; error: unknown; count?: number | null }
interface ReadQuery extends PromiseLike<ReadResult> {
  eq(column: string, value: string): ReadQuery;
  order(column: string): ReadQuery;
  maybeSingle(): ReadQuery;
  abortSignal(signal: AbortSignal): ReadQuery;
}
interface OwnerReadClient {
  from(table: "series_decision_packets_v1" | "series_event_actual_revisions_v1"): {
    select(columns: string, options?: { count: "exact" }): ReadQuery;
  };
}
const client = supabase as unknown as OwnerReadClient;

export async function readForecastEvaluationV1(state: DecisionEventStateResponse, snapshot: ForecastSnapshot, signal: AbortSignal) {
  try {
    if (state.scoring.eligibility !== "eligible" || !state.scoring.candidatePacketId
      || state.event.clubId !== snapshot.club_id || state.event.eventId !== snapshot.event_id) {
      return { ok: false as const, reason: "unverified_or_unavailable" as const };
    }
    const [packet, actual] = await Promise.all([
      client.from("series_decision_packets_v1").select(EVALUATION_PACKET_COLUMNS)
        .eq("club_id", state.event.clubId).eq("event_id", state.event.eventId).eq("id", state.scoring.candidatePacketId).maybeSingle().abortSignal(signal),
      client.from("series_event_actual_revisions_v1").select(EVALUATION_ACTUAL_COLUMNS, { count: "exact" })
        .eq("club_id", state.event.clubId).eq("event_id", state.event.eventId).eq("outcome_scope", "event_total").order("captured_at").abortSignal(signal),
    ]);
    if (signal.aborted || packet.error || actual.error) return { ok: false as const, reason: "unverified_or_unavailable" as const };
    // Recheck AFTER the row reads: another session may have frozen a successor packet.
    const current = await getDecisionEventState(state.event.eventId);
    if (signal.aborted || current.ok === false || current.value.scoring.eligibility !== "eligible"
      || current.value.event.clubId !== state.event.clubId || current.value.event.eventId !== state.event.eventId
      || current.value.scoring.candidatePacketId !== state.scoring.candidatePacketId
      || current.value.scoring.candidateActualRevisionId !== state.scoring.candidateActualRevisionId) {
      return { ok: false as const, reason: "unverified_or_unavailable" as const };
    }
    const result = await normalizeForecastEvaluationRowsV1({ state: current.value, snapshot, packet: packet.data, actualRows: actual.data, actualCount: actual.count });
    return signal.aborted ? { ok: false as const, reason: "unverified_or_unavailable" as const } : result;
  } catch {
    return { ok: false as const, reason: "unverified_or_unavailable" as const };
  }
}
