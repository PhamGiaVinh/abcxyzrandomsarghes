import { buildDecisionPacketContent, buildEventActualRevision, DECISION_PACKET_SCHEMA_VERSION, EVENT_ACTUAL_REVISION_SCHEMA_VERSION,
  type DecisionPacketContentInput, type EventActualRevisionInput } from "./decisionPacketV1";
import { parseDecisionEventStateResponse } from "./decisionPacketRuntimeTypes";
import { evaluateForecastActualV1 } from "./forecastEvaluationV1";
import { aggregateForecastEvaluationsV1 } from "./forecastEvaluationAggregate";
import { ENGINE_VERSION } from "./turnoutForecast";

type Row = Record<string, unknown>;
function row(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("row_missing");
  return value as Row;
}
function text(value: unknown): string {
  if (typeof value !== "string") throw Error("text_invalid");
  return value;
}
function nullableText(value: unknown): string | null { return value === null ? null : text(value); }
function hash(value: unknown): string {
  const result = text(value);
  if (!/^[a-f0-9]{64}$/.test(result)) throw Error("hash_invalid");
  return result;
}
function instant(value: unknown): string {
  const result = text(value), fraction = result.match(/\.(\d+)/)?.[1];
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(result) || !Number.isFinite(Date.parse(result))
    || (fraction && /[1-9]/.test(fraction.slice(3)))) throw Error("timestamp_invalid");
  return new Date(result).toISOString();
}
/** PostgREST casts bigints to text BEFORE JSON parsing. Never repair a rounded JSON number. */
function count(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value) || BigInt(value) > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("count_invalid");
  return Number(value);
}
function forecastCount(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw Error("forecast_invalid");
  return value;
}

/** Existing owner-readable rows → existing hash/graph/scoring kernels. No writes or reconstructed guesses. */
export async function normalizeForecastEvaluationRowsV1(input: unknown) {
  try {
    const source = row(input), stateResult = parseDecisionEventStateResponse(source.state);
    if (stateResult.ok === false) throw Error("state_invalid");
    const state = stateResult.value;
    if (state.scoring.eligibility !== "eligible" || state.scoring.targetMetric !== "entries") throw Error("not_eligible");
    const selected = state.decisionPackets.find(packet => packet.packetId === state.scoring.candidatePacketId);
    if (!selected || selected.packetState !== "frozen" || selected.forecastState !== "forecast_identity_eligible") throw Error("packet_unavailable");
    const p = row(source.packet), snapshot = row(source.snapshot);
    if (p.id !== selected.packetId || p.schema_version !== DECISION_PACKET_SCHEMA_VERSION || p.packet_state !== "frozen"
      || p.club_id !== state.event.clubId || p.event_id !== state.event.eventId
      || p.forecast_snapshot_id !== selected.forecastSnapshotId || p.forecast_state !== selected.forecastState
      || p.owner_decision && text(p.owner_decision).startsWith("[SHADOW]")) throw Error("packet_identity_mismatch");
    const content = await buildDecisionPacketContent({
      clubId: p.club_id, eventId: p.event_id, horizon: p.decision_horizon, targetMetric: p.target_metric,
      asOfTs: instant(p.as_of_ts), sourceCutoff: instant(p.source_cutoff), targetEventTs: instant(p.target_event_ts),
      forecastSnapshotId: p.forecast_snapshot_id, forecastState: p.forecast_state, manualExpectation: count(p.manual_expectation),
      publicEvidence: p.public_evidence_manifest, registrationSlice: p.registration_slice_manifest, campaignSlice: p.campaign_slice_manifest,
      knownInformation: p.known_information,
      recommendedAction: p.recommended_action === null ? null : { text: text(p.recommended_action), sourceKind: p.recommendation_source_kind, sourceReferenceId: p.recommendation_source_ref },
      ownerDecision: p.owner_decision, publicAction: p.public_action, decisionReason: p.decision_reason,
      alternatives: p.alternatives, assumptions: p.assumptions, uncertaintyNotes: p.uncertainty_notes,
      supersedesPacketId: p.supersedes_packet_id, correctionReason: p.correction_reason,
    } as DecisionPacketContentInput);
    if (content.contentHash !== hash(p.content_hash) || content.contentHash !== selected.contentHash
      || content.horizon !== selected.horizon || content.targetMetric !== selected.targetMetric
      || content.asOfTs !== instant(selected.asOfTs) || content.sourceCutoff !== instant(selected.sourceCutoff)
      || content.targetEventTs !== instant(state.event.targetEventTs)
      || Date.parse(text(p.frozen_at)) !== Date.parse(selected.frozenAt!)) throw Error("packet_hash_mismatch");
    if (snapshot.id !== selected.forecastSnapshotId || snapshot.club_id !== state.event.clubId || snapshot.event_id !== state.event.eventId
      || snapshot.horizon !== content.horizon || instant(snapshot.target_event_ts) !== content.targetEventTs
      || snapshot.provenance_kind !== "engine" || snapshot.provenance_completeness !== "complete" || snapshot.forecast_identity_eligible !== true
      || snapshot.engine_version !== ENGINE_VERSION) throw Error("forecast_identity_mismatch");
    if (!Array.isArray(source.actualRows) || !Number.isSafeInteger(source.actualCount) || source.actualCount !== source.actualRows.length) throw Error("partial_actual_graph");
    const revisions = await Promise.all(source.actualRows.map(async value => {
      const a = row(value);
      if (a.schema_version !== EVENT_ACTUAL_REVISION_SCHEMA_VERSION || a.club_id !== state.event.clubId || a.event_id !== state.event.eventId || a.outcome_scope !== "event_total") throw Error("actual_identity_mismatch");
      const metric = (prefix: string) => ({ availability: a[prefix + "_availability"], value: count(a[prefix + "_value"]) });
      const money = (prefix: string) => ({ availability: a[prefix + "_availability"], amountMinor: nullableText(a[prefix + "_amount_minor"]), currency: a[prefix + "_currency"], scale: a[prefix + "_scale"] });
      const revision = await buildEventActualRevision({
        revisionId: a.id, clubId: a.club_id, eventId: a.event_id, scope: a.outcome_scope, finality: a.finality,
        sourceKind: a.source_kind, sourceTimestampState: a.source_timestamp_state,
        sourceTimestamp: a.source_timestamp === null ? null : instant(a.source_timestamp), capturedAt: instant(a.captured_at),
        reconciliationStatus: a.reconciliation_status,
        metrics: { entries: metric("entries"), uniquePlayers: metric("unique_players"), totalBullets: metric("total_bullets"),
          reentries: metric("reentries"), registrationRecords: metric("registration_records"), paidPlaces: metric("paid_places"),
          prizePool: money("prize_pool"), overlay: money("overlay") },
        supersedesRevisionId: a.supersedes_revision_id, reconcilesAutoRevisionId: a.reconciles_auto_revision_id,
        reconcilesManualRevisionId: a.reconciles_manual_revision_id, idempotencyKey: a.idempotency_key, correctionReason: a.correction_reason,
      } as EventActualRevisionInput);
      if (revision.contentHash !== hash(a.content_hash)) throw Error("actual_hash_mismatch");
      return revision;
    }));
    const evaluation = await evaluateForecastActualV1({
      packet: { packetId: selected.packetId, packet: content, packetState: "frozen", frozenAt: selected.frozenAt },
      forecast: { snapshotId: text(snapshot.id), clubId: text(snapshot.club_id), eventId: text(snapshot.event_id), targetMetric: "entries",
        forecastIssuedAt: instant(snapshot.forecast_issued_at), asOfTs: instant(snapshot.as_of_ts), provenanceCompleteness: "complete", forecastIdentityEligible: true,
        pointEstimate: forecastCount(snapshot.forecast_base), low: forecastCount(snapshot.forecast_low), high: forecastCount(snapshot.forecast_high),
        engineId: "turnout-ridge", engineVersion: ENGINE_VERSION, predictorId: hash(snapshot.predictor_id), bandSemantics: "descriptive_range" },
      revisions,
    });
    if (evaluation.kind !== "evaluation" || evaluation.actualRevisionId !== state.scoring.candidateActualRevisionId) throw Error("stale_actual_candidate");
    const aggregate = aggregateForecastEvaluationsV1([evaluation])[0];
    return { ok: true as const, evaluation, aggregate };
  } catch {
    return { ok: false as const, reason: "unverified_or_unavailable" as const };
  }
}
