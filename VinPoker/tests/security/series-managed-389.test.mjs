import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const digest = text => createHash("sha256").update(text).digest("hex");
const folder = "../../scripts/production/review/series-389/";
const base = read(folder + "reference.sql.review");
const active = read("../../supabase/migrations/20270128000389_series_registered_forecast_baseline_v1.sql");
const candidate = read(folder + "managed.sql.review");
const probe = read(folder + "preflight.sql");
const managed = ["auth", "auth.uid()", "extensions", "public"];

function checkDelta(sql) {
  const groups = [...base.matchAll(/DECLARE expected jsonb:='(\[.*?\])'::jsonb/g)];
  assert.equal(groups.length, 2);
  const original = groups[0][1];
  assert.equal(groups[1][1], original);
  const updated = sql.match(/DECLARE expected jsonb:='(\[.*?\])'::jsonb/)?.[1];
  assert.ok(updated);
  assert.equal(sql, base.replaceAll(original, updated), "pre/post must agree and all other SQL must stay identical");
  const source = JSON.parse(original);
  const target = JSON.parse(updated);
  assert.equal(source.length, 59);
  assert.equal(source.filter(row => row.owned).length, 15);
  assert.equal(target.length, source.length);
  const changes = [];
  for (const [i, row] of source.entries()) {
    if (row.hash === target[i].hash) continue;
    assert.equal(row.owned, false);
    assert.match(target[i].hash, /^[0-9a-f]{32}$/);
    changes.push(row.key);
    row.hash = target[i].hash;
  }
  assert.deepEqual(changes.sort(), managed);
  assert.deepEqual(target, source);
  return updated;
}

test("managed 389 changes only the four reviewed dependencies in both checks", () => {
  assert.equal(digest(base), "ad2d001eab25326ece3f34df12e019f69c2b6806f7fad96aad9c0f852ce015b2");
  assert.equal(digest(active), digest(candidate));
  const manifest = checkDelta(candidate);
  assert.equal(digest(candidate), "263fd43eae5d1a75d1f9aa5eac21397b561191b39293dfa2b9aebdf81d9d6774");
  assert.equal(digest(probe), "e221557c2009bb983896e9c333c2dafd8d1885c610f549be7ed78e1b6f236642");
  assert.ok(probe.startsWith("BEGIN READ ONLY;"));
  assert.ok(probe.includes("jsonb_array_elements('" + manifest + "'::jsonb)"));
});

test("reject inconsistent gates, altered owned checks and changes outside the manifests", () => {
  const manifest = checkDelta(candidate);
  const owned = JSON.parse(manifest).find(row => row.owned);
  const tampered = manifest.replace(owned.hash, "0".repeat(32));
  assert.throws(() => checkDelta(candidate.replace(manifest, tampered)));
  assert.throws(() => checkDelta(candidate.replaceAll(manifest, tampered)));
  assert.throws(() => checkDelta(candidate.replace("SECURITY DEFINER", "SECURITY INVOKER")));
});
