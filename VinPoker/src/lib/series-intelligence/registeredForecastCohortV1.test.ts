import { beforeAll, describe, expect, it, vi } from "vitest";
import fixture from "./__fixtures__/forecastEvaluationNative.json";
import { normalizeForecastEvaluationRowsV1 } from "./forecastEvaluationRowsV1";
import type { SeriesForecastEvaluationV1 } from "./forecastEvaluationTypes";
import { registeredComparisonPolicyV1, type RegisteredComparisonPolicy } from "./registeredForecastComparisonV1";
import { buildRegisteredForecastCohortV1, selectRegisteredForecastsV1, type RegisteredCohortCandidate } from "./registeredForecastCohortV1";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
let policy: RegisteredComparisonPolicy, sample: SeriesForecastEvaluationV1;
const uuid = (prefix: string, n: number) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
beforeAll(async () => { policy = await registeredComparisonPolicyV1("ON_TIME"); const r = await normalizeForecastEvaluationRowsV1(fixture); if (!r.ok) throw Error("fixture_invalid"); sample = r.evaluation; });
function candidate(n: number, point = 20, baseline: number | null = 10, actual = 20): RegisteredCohortCandidate {
  const eventId = uuid("30", n), id = uuid("40", n), clubId = "20000000-0000-4000-8000-000000000001", registeredAt = new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
  const snapshot = { id, event_id: eventId, club_id: clubId, horizon: "T-0", as_of_ts: "2026-01-01T00:00:00.000Z",
    forecast_issued_at: "2026-01-01T00:00:00.000Z", target_event_ts: "2026-02-01T00:00:00.000Z", created_at: registeredAt,
    forecast_base: point, predictor_id: "a".repeat(64), engine_version: "turnout-ridge-2", feature_schema_version: "feat-1",
    model_config_hash: "b".repeat(64), code_sha: "c".repeat(40), forecast_identity_eligible: true, provenance_completeness: "complete" };
  const evaluation = { ...sample, clubId, eventId, forecastSnapshotId: id, horizon: "T-0" as const, predictorId: snapshot.predictor_id,
    engineVersion: snapshot.engine_version, pointEstimate: String(point), actual: String(actual),
    packetId: uuid("50", n), actualRevisionId: uuid("60", n),
    band: { ...sample.band, available: true, actualInsideBand: true, width: "4" } };
  return { snapshot, evaluation, current: { packetId: evaluation.packetId, actualRevisionId: evaluation.actualRevisionId },
    registration: { status: "registered", policy, registeredAt, baseline: { version: "series-last3-same-type-mean-v1", clubId, eventId,
      eventType: "main", horizon: "T-0", unit: "entries", asOfTs: snapshot.as_of_ts, issuedAt: snapshot.forecast_issued_at,
      inputHash: "d".repeat(64), estimate: baseline, count: baseline === null ? 0 : 3, sameType: true,
      historyPoolIds: Array.from({ length: 12 }, (_, i) => `history${i}`), excluded: { unavailable: 0, afterCutoff: 0, noOutcome: 0 } } } };
}
const registration = (c: RegisteredCohortCandidate) => { if (c.registration.status !== "registered") throw Error("test_registration"); return c.registration; };

describe("preregistered cohort arithmetic and first-selection policy (synthetic unit fixtures only)", () => {
  it("does not replace a missing earliest pair with a later better-scoring forecast", () => {
    const first = candidate(1), later = candidate(2, 20, 30, 20);
    first.evaluation = null; later.snapshot.event_id = first.snapshot.event_id;
    registration(later).baseline = { ...registration(later).baseline, eventId: first.snapshot.event_id };
    const r = buildRegisteredForecastCohortV1([later, first], policy);
    expect(r.selectedForecasts).toBe(1); expect(r.pairedPredictions).toBe(0); expect(r.missingPairs).toBe(1);
    expect(r.rows.map(x => x.disposition)).toEqual(["missing_pair", "later_registration"]);
    expect(selectRegisteredForecastsV1([later, first], policy).selected[0].snapshot.id).toBe(first.snapshot.id);
  });
  it("breaks equal server timestamps deterministically by snapshot UUID, independent of input order", () => {
    const a = candidate(1), b = candidate(2); b.snapshot.event_id = a.snapshot.event_id;
    registration(b).baseline = { ...registration(b).baseline, eventId: a.snapshot.event_id };
    registration(b).registeredAt = registration(a).registeredAt;
    expect(selectRegisteredForecastsV1([b, a], policy).selected[0].snapshot.id).toBe(a.snapshot.id);
    expect(selectRegisteredForecastsV1([a, b], policy).selected[0].snapshot.id).toBe(a.snapshot.id);
  });
  it("computes paired MAE, signed bias, WAPE, coverage and width with exact integer sums", () => {
    const a = candidate(1, 12, 10, 10), b = candidate(2, 19, 18, 20);
    b.evaluation = { ...b.evaluation!, band: { ...b.evaluation!.band, actualInsideBand: false, width: "6" } };
    const g = buildRegisteredForecastCohortV1([a, b], policy).groups[0];
    expect(g.model.mae).toEqual({ numerator: "3", denominator: 2 }); expect(g.model.bias).toEqual({ numerator: "1", denominator: 2 });
    expect(g.baseline.mae).toEqual({ numerator: "2", denominator: 2 }); expect(g.baseline.bias).toEqual({ numerator: "-2", denominator: 2 });
    expect(g.model.wape).toEqual({ numerator: "3", denominator: "30" });
    expect(g.band).toEqual({ coverage: { numerator: "1", denominator: 2 }, meanWidth: { numerator: "10", denominator: 2 } });
    expect(g.quality.mayClaimObservedImprovement).toBe(false); expect(g.hypothesis).toBe(true);
  });
  it("keeps zero, missing baseline and missing current pair distinct without a zero-denominator WAPE", () => {
    const zero = candidate(1, 1, 0, 0), missing = candidate(2, 1, null, 0), pending = candidate(3); pending.evaluation = null;
    const r = buildRegisteredForecastCohortV1([zero, missing, pending], policy), g = r.groups[0];
    expect(g.pairedTargets).toBe(1); expect(g.missingBaseline).toBe(1); expect(g.missingCurrentPair).toBe(1);
    expect(g.baseline.mae).toEqual({ numerator: "0", denominator: 1 }); expect(g.model.wape).toBeNull(); expect(g.baseline.wape).toBeNull();
    expect(r.missingPairs).toBe(2); expect(r.rows.map(x => x.disposition)).toEqual(["paired", "missing_baseline", "missing_pair"]);
  });
  it("retains late, legacy-unregistered and unqualified rows outside the primary cohort", async () => {
    const late = candidate(1), old = candidate(2), unqualified = candidate(3);
    registration(late).policy = await registeredComparisonPolicyV1("LATE_WITHIN_ALLOWED_WINDOW");
    old.registration = { status: "unavailable" }; unqualified.registration = { status: "unqualified" };
    const r = buildRegisteredForecastCohortV1([late, old, unqualified], policy);
    expect(r.selectedForecasts).toBe(0); expect(r.rows.map(x => x.disposition)).toEqual(["late_not_primary", "unregistered", "unqualified"]);
  });
  it("requires20 distinct primary targets, protected group size5 and no protected regression", () => {
    const main = Array.from({ length: 20 }, (_, n) => candidate(n + 1));
    const good = buildRegisteredForecastCohortV1(main, policy).groups[0]; expect(good.quality.mayClaimObservedImprovement).toBe(true);
    const turbo = Array.from({ length: 5 }, (_, n) => { const c = candidate(n + 21, 21, 20, 20); registration(c).baseline = { ...registration(c).baseline, eventType: "turbo" }; return c; });
    const r = buildRegisteredForecastCohortV1([...main, ...turbo], policy), primary = r.groups.find(g => g.config.eventType === "main")!;
    expect(primary.quality.protectedGroupsReady).toBe(true); expect(primary.quality.protectedNoRegression).toBe(false);
    expect(primary.quality.mayClaimObservedImprovement).toBe(false); expect(primary.quality.automaticPromotion).toBe(false);
    expect(buildRegisteredForecastCohortV1([...main, ...turbo.slice(0, 4)], policy).groups.find(g => g.config.eventType === "main")!.quality.protectedGroupsReady).toBe(false);
  });
  it("does not mix configurations or inflate distinct targets across horizons", () => {
    const a = candidate(1), b = candidate(2), different = candidate(3);
    b.snapshot.event_id = a.snapshot.event_id; b.snapshot.horizon = "T-7";
    registration(b).baseline = { ...registration(b).baseline, eventId: a.snapshot.event_id, horizon: "T-7" };
    b.evaluation = { ...b.evaluation!, eventId: a.snapshot.event_id, horizon: "T-7" };
    different.snapshot.code_sha = "e".repeat(40);
    const r = buildRegisteredForecastCohortV1([a, b, different], policy);
    expect(r.groups).toHaveLength(3); expect(r.pairedPredictions).toBe(3); expect(r.distinctTargets).toBe(2);
  });
  it("refuses duplicate IDs, mixed policy or stale/mismatched current pair instead of counting them as missing", () => {
    const c = candidate(1); expect(() => buildRegisteredForecastCohortV1([c, c], policy)).toThrow("duplicate_snapshot");
    registration(c).policy = { ...policy, policyHash: "f".repeat(64) }; expect(() => buildRegisteredForecastCohortV1([c], policy)).toThrow("policy_mismatch");
    registration(c).policy = policy; c.current = { ...c.current!, actualRevisionId: "newer" };
    expect(() => buildRegisteredForecastCohortV1([c], policy)).toThrow("current_revision_mismatch");
  });
});
