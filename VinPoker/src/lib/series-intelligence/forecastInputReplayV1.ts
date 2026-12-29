import type { ForecastSnapshot } from "./captureTypes";
import type { SeriesEvent } from "./nativeData";
import { forecastInputSchemaV1 } from "./forecastInputV1";
import { buildProspectiveEngineSnapshotV1, PROSPECTIVE_HORIZONS, type ProspectiveResearchHorizon } from "./prospectiveResearchCohortV1";

function canonicalTime(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const fraction = value.match(/\.(\d+)/)?.[1];
  if (fraction && /[1-9]/.test(fraction.slice(3))) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Read-only reconstruction. Stored outputs and eligibility are never rewritten. */
export async function replayForecastInputV1(snapshot: Pick<ForecastSnapshot,
  "forecast_input_payload" | "provenance_kind" | "code_sha" | "event_id" | "horizon" |
  "forecast_issued_at" | "as_of_ts" | "target_event_ts" | "forecast_low" | "forecast_base" | "forecast_high" |
  "input_content_hash" | "training_data_hash" | "target_input_hash" | "model_config_hash" |
  "predictor_id" | "forecast_instance_id"
>, runtimeCodeSha: string | null) {
  if (snapshot.provenance_kind !== "engine" || snapshot.forecast_input_payload == null) {
    return { ok: false as const, reason: "input_unavailable" as const };
  }
  // Never label a computation from a different deployed engine as an old-code replay.
  if (!runtimeCodeSha || runtimeCodeSha !== snapshot.code_sha) {
    return { ok: false as const, reason: "code_version_unavailable" as const };
  }
  const parsed = forecastInputSchemaV1.safeParse(snapshot.forecast_input_payload);
  const issuedAt = canonicalTime(snapshot.forecast_issued_at);
  const targetAt = canonicalTime(snapshot.target_event_ts);
  if (!parsed.success || parsed.data.event.event_id !== snapshot.event_id ||
    !issuedAt || !targetAt || canonicalTime(snapshot.as_of_ts) !== issuedAt ||
    !snapshot.code_sha || !PROSPECTIVE_HORIZONS.includes(snapshot.horizon as ProspectiveResearchHorizon)) {
    return { ok: false as const, reason: "input_invalid" as const };
  }
  const result = await buildProspectiveEngineSnapshotV1({
    // The runtime schema checks every required field. This project disables strictNullChecks,
    // under which Zod's inferred object properties appear optional to TypeScript.
    event: parsed.data.event as SeriesEvent, history: parsed.data.history as SeriesEvent[], options: parsed.data.options,
    horizon: snapshot.horizon as ProspectiveResearchHorizon,
    capturedAt: issuedAt, codeSha: snapshot.code_sha,
  });
  if (result.ok === false) return { ok: false as const, reason: "replay_unavailable" as const };
  if (result.insert.target_event_ts !== targetAt) return { ok: false as const, reason: "identity_or_output_mismatch" as const };
  const fields = ["input_content_hash", "training_data_hash", "target_input_hash",
    "model_config_hash", "predictor_id", "forecast_instance_id", "forecast_low", "forecast_base", "forecast_high"] as const;
  if (fields.some(field => result.insert[field] !== snapshot[field])) {
    return { ok: false as const, reason: "identity_or_output_mismatch" as const };
  }
  return { ok: true as const, forecast: result.forecast, inputContentHash: result.insert.input_content_hash };
}
