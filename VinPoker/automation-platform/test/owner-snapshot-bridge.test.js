import test from "node:test";
import assert from "node:assert/strict";
import { createContractValidator } from "../src/contracts/validator.js";
import { buildDigestArtifactFromCanonicalSnapshot } from "../src/domain/digest.js";
import { loadFixtureDefinition, materializeCanonicalSnapshotFixture, materializeSnapshotCreatedEvent } from "../src/fixtures.js";
import { loadOwnerDailyDigestReport } from "../../src/ops/digest/ownerDailyDigestReadAdapter.ts";
import { ownerDailyDigestFixtureSource, OWNER_DIGEST_TEST_CLUB_A } from "../../src/ops/digest/ownerDailyDigestFixtures.ts";
import { readOwnerSnapshot } from "../src/domain/read-owner-snapshot.js";

const validator = createContractValidator();
const fixture = loadFixtureDefinition();

function sample(index, instant = "2026-12-28T00:00:00Z") {
  const club = structuredClone(fixture.clubs[index]);
  if (index === 0) club.canonical_snapshot_template.metrics.rake_paid_vnd.value = 0;
  const scheduled = fixture.scheduled_events.find(row => row.club_id === club.club_id);
  const snapshot = materializeCanonicalSnapshotFixture({ club, scheduled, nowMs: Date.parse(instant) });
  const event = materializeSnapshotCreatedEvent({ club, scheduled, snapshot });
  const artifact = buildDigestArtifactFromCanonicalSnapshot({ event, club: { ...club, canonical_snapshot: snapshot } });
  // Match the JSON transport, which omits the optional undefined fallback.
  return JSON.parse(JSON.stringify(artifact));
}

test("V1 web fixture remains readable without inventing V2 metadata", async () => {
  globalThis.window = { setTimeout };
  try {
    const input = { clubId: OWNER_DIGEST_TEST_CLUB_A, reportDate: "2026-08-10" };
    const result = await readOwnerSnapshot(validator, ownerDailyDigestFixtureSource, input);
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.report.registrations, 12);
    assert.equal(result.report.snapshot_version, undefined);
  } finally {
    delete globalThis.window;
  }
});

test("V2 unavailable is distinct from a verified zero, including on retry", async () => {
  const data = sample(1);
  const input = { clubId: data.club_id, reportDate: "2026-12-27" };
  const source = { getLatest: async () => data };
  await assert.rejects(loadOwnerDailyDigestReport(source, input), /SCHEMA_UNSUPPORTED/);
  const read = () => readOwnerSnapshot(validator, source, input);
  const result = await read();
  assert.equal(result.schemaVersion, 2);
  assert.deepEqual(result.report.content_payload.metrics.rake_paid_vnd, { state: "UNAVAILABLE", value: null });
  assert.deepEqual(await read(), result);
  data.content_payload.metrics.rake_paid_vnd.value = 0;
  await assert.rejects(read());
});

test("V2 rejects wrong club, wrong day and modified metrics", async () => {
  const data = sample(0);
  const source = { getLatest: async () => data };
  const input = { clubId: data.club_id, reportDate: "2026-12-27" };
  await assert.rejects(readOwnerSnapshot(validator, source, { ...input, clubId: fixture.clubs[1].club_id }), /CROSS_CLUB/);
  await assert.rejects(readOwnerSnapshot(validator, source, { ...input, reportDate: "2026-12-26" }), /DATE_MISMATCH/);
  data.content_payload.metrics.entries_count.value++;
  await assert.rejects(readOwnerSnapshot(validator, source, input), /hash/);
});

test("business day switches at 06:00 Bangkok without mixing source windows", async () => {
  for (const [time, date] of [["22:59:59", "2026-12-26"], ["23:00:00", "2026-12-27"]]) {
    const data = sample(0, "2026-12-27T" + time + "Z");
    const result = await readOwnerSnapshot(validator, { getLatest: async () => data }, { clubId: data.club_id, reportDate: date });
    assert.equal(result.report.content_payload.business_date, date);
    assert.deepEqual(result.report.content_payload.metrics.rake_paid_vnd, { state: "AVAILABLE", value: 0 });
  }
});
