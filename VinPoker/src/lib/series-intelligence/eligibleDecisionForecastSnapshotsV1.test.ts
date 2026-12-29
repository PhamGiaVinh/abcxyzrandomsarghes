import { expect, it } from "vitest";
import type { ForecastSnapshot } from "./captureTypes";
import { eligibleDecisionForecastSnapshotsV1 } from "./eligibleDecisionForecastSnapshotsV1";

const snapshot = { id: "snapshot", club_id: "club", event_id: "event", horizon: "T-7", target_event_ts: "2026-08-08T03:00:00.123+00:00",
  forecast_issued_at: "2026-08-01T03:00:00Z", as_of_ts: "2026-08-01T03:00:00Z", code_sha: "abcdef1",
  provenance_kind: "engine", provenance_completeness: "complete", forecast_identity_eligible: true,
  forecast_instance_id: "a".repeat(64), input_content_hash: "b".repeat(64), forecast_low: 80, forecast_base: 100, forecast_high: 120 } as ForecastSnapshot;
const select = (snapshots: ForecastSnapshot[]) => eligibleDecisionForecastSnapshotsV1({ snapshots, clubId: "club", eventId: "event", horizon: "T-7", targetEventTs: "2026-08-08T10:00:00.123456+07:00", asOfTs: "2026-08-01T04:00:00Z" });

it("offers the matching saved engine snapshot across DB timestamp offsets", () => {
  expect(select([snapshot])).toEqual([snapshot]);
});
it.each([
  { club_id: "other" }, { event_id: "other" }, { horizon: "T-1" }, { target_event_ts: "2026-08-08T03:00:00.124Z" },
  { provenance_kind: "manual" }, { provenance_completeness: "missing_code_sha" }, { forecast_identity_eligible: false },
  { code_sha: null }, { forecast_instance_id: null }, { input_content_hash: null }, { forecast_base: null },
  { forecast_issued_at: "2026-08-01T05:00:00Z" }, { as_of_ts: "2026-08-01T03:01:00Z" },
])("refuses a nonmatching or incomplete snapshot %j", patch => {
  expect(select([{ ...snapshot, ...patch }])).toEqual([]);
});
it("sorts candidates without mutating saved snapshots", () => {
  const newer = { ...snapshot, id: "newer", forecast_issued_at: "2026-08-01T03:30:00Z" };
  const rows = Object.freeze([snapshot, newer]);
  const result = eligibleDecisionForecastSnapshotsV1({ snapshots: rows, clubId: "club", eventId: "event", horizon: "T-7", targetEventTs: snapshot.target_event_ts!, asOfTs: "2026-08-01T04:00:00Z" });
  expect(result.map(s => s.id)).toEqual(["newer", "snapshot"]);
  expect(rows[0]).toBe(snapshot);
});
