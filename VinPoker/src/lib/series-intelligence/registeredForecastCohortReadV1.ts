import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ForecastSnapshot } from "./captureTypes";
import { ENGINE_VERSION } from "./turnoutForecast";
import { canonicalHash, canonicalize } from "./provenanceHash";
import { getDecisionEventState } from "./decisionPacketRpc";
import { readForecastEvaluationV1 } from "./forecastEvaluationReadV1";
import { prepareRegisteredForecastBaselineV1 } from "./registeredForecastBaselineV1";
import { readRegisteredBaselineRegistrationV1, registeredComparisonPolicyV1 } from "./registeredForecastComparisonV1";
import { buildRegisteredForecastCohortV1, selectRegisteredForecastsV1, type RegisteredCohortCandidate,
  type RegisteredCohortSnapshot } from "./registeredForecastCohortV1";

const client = supabase as unknown as SupabaseClient;
const META = "id,club_id,event_id,horizon,as_of_ts,forecast_issued_at,target_event_ts,created_at,predictor_id,engine_version,feature_schema_version,model_config_hash,code_sha,forecast_identity_eligible,provenance_completeness,forecast_base";
const metadataSchema = z.object({ id: z.string().uuid(), club_id: z.string().uuid(), event_id: z.string().uuid(), horizon: z.string(),
  as_of_ts: z.string().nullable(), forecast_issued_at: z.string().nullable(), target_event_ts: z.string().nullable(), created_at: z.string(),
  predictor_id: z.string().nullable(), engine_version: z.string().nullable(), feature_schema_version: z.string().nullable(),
  model_config_hash: z.string().nullable(), code_sha: z.string().nullable(), forecast_identity_eligible: z.boolean().nullable(),
  provenance_completeness: z.string().nullable(), forecast_base: z.number().int().nonnegative().nullable() }).strict();
type SourceTable = "series_forecast_snapshots" | "series_decision_packets_v1" | "series_event_actual_revisions_v1" | "tournaments";

/** Exact row counts, unique IDs and stable page sizes are completeness checks,
 * not missing-data defaults. Never grade the API's first1000 rows as all rows. */
async function readAllRows(table: SourceTable, columns: string, clubId: string, signal: AbortSignal) {
  const rows: Record<string, unknown>[] = [], ids = new Set<string>();
  let expected: number | null = null;
  for (let offset = 0; ; offset += 200) {
    const response = await client.from(table).select(columns, { count: "exact" }).eq("club_id", clubId)
      .order("id", { ascending: true }).range(offset, offset + 199).abortSignal(signal);
    const page: unknown = response.data;
    if (signal.aborted || response.error || !Array.isArray(page) || !Number.isSafeInteger(response.count)
      || response.count < 0) throw Error("cohort_source_unverified");
    expected ??= response.count;
    if (response.count !== expected || page.length !== Math.min(200, Math.max(0, expected - offset)))
      throw Error("cohort_partial_or_changed_page");
    for (const raw of page as unknown[]) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("cohort_duplicate_or_malformed_source");
      const row = raw as Record<string, unknown>;
      if (typeof row.id !== "string" || ids.has(row.id)) throw Error("cohort_duplicate_or_malformed_source");
      ids.add(row.id); rows.push(row);
    }
    if (rows.length === expected) break;
  }
  return rows;
}

async function assertOwner(clubId: string, actorId: string, signal: AbortSignal) {
  const auth = await client.auth.getUser();
  if (signal.aborted || auth.error || auth.data.user?.id !== actorId) throw Error("cohort_actor_unverified");
  const response = await client.from("clubs").select("id,owner_id").eq("id", clubId).abortSignal(signal).maybeSingle();
  if (signal.aborted || response.error || response.data?.id !== clubId || response.data?.owner_id !== actorId)
    throw Error("cohort_owner_unverified");
}

/** Compact immutable/version metadata detects a changed report source. Draft
 * freeze and tournament status changes are included, not just inserted IDs. */
export async function readRegisteredCohortSourceTokenV1(clubId: string, actorId: string, signal: AbortSignal) {
  await assertOwner(clubId, actorId, signal);
  const [snapshots, packets, actuals, events] = await Promise.all([
    client.from("series_forecast_snapshots").select("id", { count: "exact", head: true }).eq("club_id", clubId).abortSignal(signal),
    readAllRows("series_decision_packets_v1", "id,event_id,packet_state,frozen_at,content_hash,forecast_snapshot_id", clubId, signal),
    readAllRows("series_event_actual_revisions_v1", "id,event_id,content_hash", clubId, signal),
    readAllRows("tournaments", "id,status,start_time,updated_at", clubId, signal),
  ]);
  if (signal.aborted || snapshots.error || !Number.isSafeInteger(snapshots.count) || snapshots.count < 0) throw Error("cohort_source_unverified");
  const token = await canonicalHash({ snapshotCount: snapshots.count, packets, actuals, events });
  await assertOwner(clubId, actorId, signal);
  return { token, snapshotCount: snapshots.count };
}

async function eachFour<T>(items: readonly T[], work: (item: T) => Promise<void>, signal: AbortSignal) {
  for (let start = 0; start < items.length; start += 4) {
    if (signal.aborted) throw Error("cohort_aborted");
    const results = await Promise.allSettled(items.slice(start, start + 4).map(work));
    const failure = results.find(result => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }
}

export async function readRegisteredForecastCohortV1(clubId: string, actorId: string, enabled: boolean,
  signal: AbortSignal, progress?: (checked: number, total: number) => void) {
  if (!enabled || signal.aborted) return { ok: false as const, reason: "disabled" as const };
  try {
    await assertOwner(clubId, actorId, signal);
    const metadata = (await readAllRows("series_forecast_snapshots", META, clubId, signal))
      .map(row => metadataSchema.parse(row) as RegisteredCohortSnapshot);
    if (metadata.some(s => s.club_id !== clubId)) throw Error("cohort_scope_mismatch");
    const before = await readRegisteredCohortSourceTokenV1(clubId, actorId, signal);
    if (before.snapshotCount !== metadata.length) throw Error("cohort_source_changed");
    const candidates: RegisteredCohortCandidate[] = new Array(metadata.length);
    let checked = 0;
    await eachFour(metadata.map((snapshot, index) => ({ snapshot, index })), async ({ snapshot, index }) => {
      const read = await readRegisteredBaselineRegistrationV1(snapshot, actorId, signal);
      if (read.ok === false) throw Error("cohort_registration_unverified");
      candidates[index] = { snapshot, registration: read.registration };
      progress?.(++checked, metadata.length);
    }, signal);
    const policy = await registeredComparisonPolicyV1("ON_TIME");
    // This selection runs before ANY outcome reads for grading.
    const selection = selectRegisteredForecastsV1(candidates, policy);
    await eachFour(selection.selected, async candidate => {
      if (candidate.snapshot.engine_version !== ENGINE_VERSION) {
        candidate.missingReason = "engine_version_unsupported"; return;
      }
      const current = await getDecisionEventState(candidate.snapshot.event_id);
      if (signal.aborted || current.ok === false || current.value.event.clubId !== clubId
        || current.value.event.eventId !== candidate.snapshot.event_id) throw Error("cohort_current_state_unverified");
      const state = current.value, packet = state.decisionPackets.find(p => p.packetId === state.scoring.candidatePacketId);
      if (state.scoring.eligibility !== "eligible" || state.scoring.targetMetric !== "entries"
        || packet?.forecastSnapshotId !== candidate.snapshot.id || !state.scoring.candidateActualRevisionId) {
        candidate.missingReason = "no_current_pair_for_first_forecast"; return;
      }
      const full = await client.from("series_forecast_snapshots").select("*").eq("club_id", clubId)
        .eq("id", candidate.snapshot.id).abortSignal(signal).single();
      if (signal.aborted || full.error || !full.data) throw Error("cohort_snapshot_unverified");
      const snapshot = full.data as ForecastSnapshot;
      const sameMetadata = metadataSchema.parse(Object.fromEntries(META.split(",").map(key => [key, snapshot[key]])));
      if (canonicalize(sameMetadata) !== canonicalize(candidate.snapshot)) throw Error("cohort_snapshot_changed");
      const expected = await prepareRegisteredForecastBaselineV1({ payload: snapshot.forecast_input_payload,
        asOfTs: snapshot.as_of_ts, issuedAt: snapshot.forecast_issued_at, horizon: snapshot.horizon as "T-21" | "T-7" | "T-1" | "T-0" });
      if (candidate.registration.status !== "registered" || canonicalize(expected) !== canonicalize(candidate.registration.baseline))
        throw Error("cohort_baseline_input_mismatch");
      const pair = await readForecastEvaluationV1(state, snapshot, signal);
      if (signal.aborted || pair.ok === false) throw Error("cohort_pair_unverified");
      candidate.evaluation = pair.evaluation;
      candidate.current = { packetId: state.scoring.candidatePacketId, actualRevisionId: state.scoring.candidateActualRevisionId };
    }, signal);
    const after = await readRegisteredCohortSourceTokenV1(clubId, actorId, signal);
    if (signal.aborted || after.token !== before.token) throw Error("cohort_source_changed");
    const probe = selection.selected[0] ?? candidates.find(c => c.registration.status === "registered") ?? candidates[0];
    return { ok: true as const, report: buildRegisteredForecastCohortV1(candidates, policy), sourceToken: after.token,
      checkedAt: new Date().toISOString(), registrationProbe: probe ? { snapshot: probe.snapshot, registration: probe.registration } : null };
  } catch {
    return { ok: false as const, reason: "unverified_or_changed_source" as const };
  }
}

export async function isRegisteredCohortStillCurrentV1(value: Extract<Awaited<ReturnType<typeof readRegisteredForecastCohortV1>>, { ok: true }>,
  clubId: string, actorId: string, signal: AbortSignal) {
  const source = await readRegisteredCohortSourceTokenV1(clubId, actorId, signal);
  if (signal.aborted || source.token !== value.sourceToken) return false;
  if (value.registrationProbe) {
    const proof = await readRegisteredBaselineRegistrationV1(value.registrationProbe.snapshot, actorId, signal);
    if (signal.aborted || proof.ok === false || canonicalize(proof.registration) !== canonicalize(value.registrationProbe.registration)) return false;
  }
  return true;
}
