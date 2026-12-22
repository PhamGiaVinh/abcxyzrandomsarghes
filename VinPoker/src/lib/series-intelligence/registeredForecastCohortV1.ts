import type { ForecastSnapshot } from "./captureTypes";
import type { SeriesForecastEvaluationV1 } from "./forecastEvaluationTypes";
import type { RegisteredBaselineRegistration, RegisteredComparisonPolicy, RegistrationSnapshot } from "./registeredForecastComparisonV1";

export type RegisteredCohortSnapshot = RegistrationSnapshot & Pick<ForecastSnapshot, "predictor_id" | "engine_version" |
  "feature_schema_version" | "model_config_hash" | "code_sha" | "forecast_identity_eligible" | "provenance_completeness" | "forecast_base">;
export interface RegisteredCohortCandidate {
  snapshot: RegisteredCohortSnapshot;
  registration: RegisteredBaselineRegistration;
  evaluation?: SeriesForecastEvaluationV1 | null;
  current?: { packetId: string; actualRevisionId: string };
  missingReason?: string;
}
export type RegisteredCohortDisposition = "unregistered" | "unqualified" | "identity_ineligible" | "late_not_primary" |
  "later_registration" | "missing_pair" | "missing_baseline" | "paired";
const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const count = (s: string) => { if (!/^(0|[1-9][0-9]*)$/.test(s)) throw Error("cohort_invalid_count"); return BigInt(s); };
const abs = (n: bigint) => n < 0n ? -n : n;
const rational = (sum: bigint, n: number) => n ? { numerator: String(sum), denominator: n } : null;

function identity(c: RegisteredCohortCandidate) {
  const s = c.snapshot, r = c.registration;
  if (r.status !== "registered") return null;
  if (r.baseline.clubId !== s.club_id || r.baseline.eventId !== s.event_id || r.baseline.horizon !== s.horizon)
    throw Error("cohort_registration_scope_mismatch");
  if (s.forecast_identity_eligible !== true || s.provenance_completeness !== "complete" || !s.engine_version
    || !s.feature_schema_version || !/^[a-f0-9]{64}$/.test(s.predictor_id ?? "")
    || !/^[a-f0-9]{64}$/.test(s.model_config_hash ?? "") || !/^[a-f0-9]{40}$/.test(s.code_sha ?? "")) return null;
  const config = { clubId: s.club_id, eventType: r.baseline.eventType, horizon: s.horizon, predictorId: s.predictor_id,
    engineVersion: s.engine_version, featureSchemaVersion: s.feature_schema_version, modelConfigHash: s.model_config_hash, codeSha: s.code_sha };
  return { config, group: JSON.stringify(Object.values(config)),
    family: JSON.stringify([s.club_id, s.predictor_id, s.engine_version, s.feature_schema_version, s.model_config_hash, s.code_sha]) };
}

/** Select using server registration facts ONLY, before reading outcomes. An
 * unavailable first pair cannot be replaced with a later, better-scoring one. */
export function selectRegisteredForecastsV1(candidates: readonly RegisteredCohortCandidate[], policy: RegisteredComparisonPolicy) {
  const ids = new Set<string>(), first = new Map<string, string>();
  const rows = new Map<string, RegisteredCohortDisposition>();
  const ordered = [...candidates].sort((a, b) => {
    const ar = a.registration.status === "registered" ? Date.parse(a.registration.registeredAt) : 0;
    const br = b.registration.status === "registered" ? Date.parse(b.registration.registeredAt) : 0;
    if (!Number.isFinite(ar) || !Number.isFinite(br)) throw Error("cohort_invalid_registration_time");
    return ar - br || lexical(a.snapshot.id, b.snapshot.id);
  });
  const selected: RegisteredCohortCandidate[] = [];
  for (const candidate of ordered) {
    const s = candidate.snapshot, r = candidate.registration;
    if (ids.has(s.id)) throw Error("cohort_duplicate_snapshot"); ids.add(s.id);
    if (r.status !== "registered") { rows.set(s.id, r.status === "unavailable" ? "unregistered" : "unqualified"); continue; }
    if (!Number.isFinite(Date.parse(r.registeredAt))) throw Error("cohort_invalid_registration_time");
    const key = identity(candidate);
    if (!key) { rows.set(s.id, "identity_ineligible"); continue; }
    if (r.policy.horizonTimingStatus !== policy.primaryTimingStatus) { rows.set(s.id, "late_not_primary"); continue; }
    if (r.policy.policyHash !== policy.policyHash) throw Error("cohort_policy_mismatch");
    const targetKey = JSON.stringify([key.group, s.event_id]);
    if (first.has(targetKey)) { rows.set(s.id, "later_registration"); continue; }
    first.set(targetKey, s.id); selected.push(candidate);
  }
  return { selected, excluded: rows };
}

export function buildRegisteredForecastCohortV1(candidates: readonly RegisteredCohortCandidate[], policy: RegisteredComparisonPolicy) {
  const selection = selectRegisteredForecastsV1(candidates, policy);
  type Group = { key: string; family: string; config: NonNullable<ReturnType<typeof identity>>["config"];
    selected: number; n: number; missingBaseline: number; missingPair: number; actual: bigint;
    modelAbsolute: bigint; modelSigned: bigint; baselineAbsolute: bigint; baselineSigned: bigint;
    bandN: number; inside: number; widthN: number; width: bigint; hypothesis: boolean; snapshotIds: string[] };
  const groups = new Map<string, Group>(), rows = new Map(selection.excluded), targets = new Set<string>();
  for (const candidate of selection.selected) {
    const s = candidate.snapshot, r = candidate.registration;
    if (r.status !== "registered") throw Error("cohort_selection_contract");
    const key = identity(candidate)!;
    const g = groups.get(key.group) ?? { key: key.group, family: key.family, config: key.config, selected: 0, n: 0,
      missingBaseline: 0, missingPair: 0, actual: 0n, modelAbsolute: 0n, modelSigned: 0n, baselineAbsolute: 0n,
      baselineSigned: 0n, bandN: 0, inside: 0, widthN: 0, width: 0n, hypothesis: false, snapshotIds: [] };
    groups.set(key.group, g); g.selected++; g.snapshotIds.push(s.id);
    g.hypothesis ||= r.baseline.historyPoolIds.length < 12;
    const e = candidate.evaluation;
    if (!e) g.missingPair++;
    if (r.baseline.estimate === null) g.missingBaseline++;
    if (e && (e.kind !== "evaluation" || e.lifecycle !== "current" || e.targetMetric !== "entries"
      || e.forecastSnapshotId !== s.id || e.clubId !== s.club_id || e.eventId !== s.event_id || e.horizon !== s.horizon
      || e.engineVersion !== s.engine_version || e.predictorId !== s.predictor_id || e.pointEstimate !== String(s.forecast_base)
      || candidate.current?.packetId !== e.packetId || candidate.current?.actualRevisionId !== e.actualRevisionId))
      throw Error("cohort_pair_identity_or_current_revision_mismatch");
    if (r.baseline.estimate === null) { rows.set(s.id, "missing_baseline"); continue; }
    if (!e) { rows.set(s.id, "missing_pair"); continue; }
    const actual = count(e.actual), modelSigned = count(e.pointEstimate) - actual, baselineSigned = BigInt(r.baseline.estimate) - actual;
    g.n++; g.actual += actual; g.modelSigned += modelSigned; g.modelAbsolute += abs(modelSigned);
    g.baselineSigned += baselineSigned; g.baselineAbsolute += abs(baselineSigned);
    if (e.band.available && e.band.actualInsideBand !== null) { g.bandN++; if (e.band.actualInsideBand) g.inside++; }
    if (e.band.available && e.band.width !== null) { g.widthN++; g.width += count(e.band.width); }
    targets.add(JSON.stringify([s.club_id, s.event_id])); rows.set(s.id, "paired");
  }
  const values = [...groups.values()].sort((a, b) => lexical(a.key, b.key));
  const reportGroups = values.map(g => {
    const protectedGroups = values.filter(other => other.family === g.family);
    const sampleReady = g.n >= policy.minimumDistinctTargets;
    const protectedGroupsReady = protectedGroups.every(other => other.n >= policy.protectedMinimumDistinctTargets);
    const protectedNoRegression = protectedGroups.every(other => other.modelAbsolute <= other.baselineAbsolute);
    const lowerMaeObserved = g.n > 0 && g.modelAbsolute < g.baselineAbsolute;
    return { key: g.key, config: g.config, selectedForecasts: g.selected, pairedTargets: g.n, missingTargets: g.selected - g.n,
      missingBaseline: g.missingBaseline, missingCurrentPair: g.missingPair, hypothesis: g.hypothesis || g.n < 12,
      model: { mae: rational(g.modelAbsolute, g.n), bias: rational(g.modelSigned, g.n),
        wape: g.actual > 0n ? { numerator: String(g.modelAbsolute), denominator: String(g.actual) } : null },
      baseline: { mae: rational(g.baselineAbsolute, g.n), bias: rational(g.baselineSigned, g.n),
        wape: g.actual > 0n ? { numerator: String(g.baselineAbsolute), denominator: String(g.actual) } : null },
      band: { coverage: rational(BigInt(g.inside), g.bandN), meanWidth: rational(g.width, g.widthN) },
      quality: { sampleReady, protectedGroupsReady, protectedNoRegression, lowerMaeObserved,
        mayClaimObservedImprovement: sampleReady && protectedGroupsReady && protectedNoRegression && lowerMaeObserved,
        automaticPromotion: policy.automaticPromotion }, snapshotIds: g.snapshotIds };
  });
  const dispositions = [...rows.entries()].sort(([a], [b]) => lexical(a, b)).map(([snapshotId, disposition]) => ({ snapshotId, disposition }));
  return { version: "series-registered-cohort-v1" as const, policyHash: policy.policyHash, unit: "entries" as const,
    snapshotRows: candidates.length, selectedForecasts: selection.selected.length, pairedPredictions: reportGroups.reduce((n, g) => n + g.pairedTargets, 0),
    distinctTargets: targets.size, missingPairs: reportGroups.reduce((n, g) => n + g.missingTargets, 0),
    groups: reportGroups, rows: dispositions };
}
