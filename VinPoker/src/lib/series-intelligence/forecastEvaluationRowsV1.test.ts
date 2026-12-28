import { expect, it } from "vitest";
import fixture from "./__fixtures__/forecastEvaluationNative.json";
import { normalizeForecastEvaluationRowsV1 } from "./forecastEvaluationRowsV1";
import { buildDecisionPacketContent, type DecisionPacketContentInput } from "./decisionPacketV1";

it("scores the genuine native rows with the existing kernel and exact evaluation identity", async () => {
  const result = await normalizeForecastEvaluationRowsV1(fixture);
  expect(result).toMatchObject({ ok: true, evaluation: { evaluationId: fixture.expectedEvaluationId, actual: "0", pointEstimate: "1", absoluteError: "1", signedError: "1" }, aggregate: { n: 1, wape: null, sampleGate: "descriptive_only_small_sample" } });
});

it.each([
  { label: "partial graph", mutate: (f: typeof fixture) => { f.actualCount += 1; } },
  { label: "forged packet", mutate: (f: typeof fixture) => { f.packet.decision_reason = "changed after freeze"; } },
  { label: "forged actual", mutate: (f: typeof fixture) => { f.actualRows[0].entries_value = "1"; } },
  { label: "unsafe count", mutate: (f: typeof fixture) => { f.actualRows[0].entries_value = "9007199254740992"; } },
  { label: "foreign club", mutate: (f: typeof fixture) => { f.actualRows[0].club_id = "11111111-1111-4111-8111-111111111111"; } },
  { label: "foreign snapshot", mutate: (f: typeof fixture) => { f.snapshot.event_id = "11111111-1111-4111-8111-111111111111"; } },
  { label: "wrong horizon", mutate: (f: typeof fixture) => { f.snapshot.horizon = "T-7"; } },
  { label: "unknown engine", mutate: (f: typeof fixture) => { f.snapshot.engine_version = "unreviewed"; } },
  { label: "stale candidate", mutate: (f: typeof fixture) => { f.state.scoring.candidateActualRevisionId = "11111111-1111-4111-8111-111111111111"; } },
  { label: "duplicate graph", mutate: (f: typeof fixture) => { f.actualRows.push(structuredClone(f.actualRows[0])); f.actualCount += 1; } },
  { label: "sub-millisecond hash input", mutate: (f: typeof fixture) => { f.actualRows[0].captured_at = "2026-12-01T03:30:43.000001Z"; } },
])("refuses $label without inventing a score", async ({ mutate }) => {
  const changed = structuredClone(fixture);
  mutate(changed);
  expect(await normalizeForecastEvaluationRowsV1(changed)).toMatchObject({ ok: false });
});

it("accepts equivalent DB timestamp offsets without changing the evaluation", async () => {
  const changed = structuredClone(fixture);
  changed.packet.as_of_ts = new Date(changed.packet.as_of_ts).toISOString();
  changed.packet.source_cutoff = new Date(changed.packet.source_cutoff).toISOString();
  changed.actualRows[0].captured_at = new Date(changed.actualRows[0].captured_at).toISOString();
  expect(await normalizeForecastEvaluationRowsV1(changed)).toMatchObject({ ok: true, evaluation: { evaluationId: fixture.expectedEvaluationId } });
});

it("does not score an honestly hashed shadow packet as a real outcome", async () => {
  const changed = structuredClone(fixture);
  const shadow = await buildDecisionPacketContent({ ...fixture.canonicalPacket, ownerDecision: "[SHADOW] Did not run" } as DecisionPacketContentInput);
  changed.packet.owner_decision = shadow.ownerDecision;
  changed.packet.content_hash = shadow.contentHash;
  changed.state.decisionPackets[0].contentHash = shadow.contentHash;
  expect(await normalizeForecastEvaluationRowsV1(changed)).toMatchObject({ ok: false });
});
