import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const rows = JSON.parse(read("ledger-history-20261215.json"));
const history = JSON.parse(read("../../scripts/ops/all-fixes-backend-20261103-baseline.json"));
const catalog = JSON.parse(read("../../supabase/migration-archive/floor-v3-catalog-reconciliation.manifest.json"));
const migration = file => read("../../supabase/migrations/" + file);
const digest = data => createHash("sha256").update(data).digest("hex");

// Match the captured statement lengths and hashes in order. Separators between
// SQL statements are not part of the stored trimmed statement bytes.
function matches(text, parts) {
  const bytes = Buffer.from(text.trim());
  let at = 0;
  for (const [length, hash] of parts) {
    if (length <= 0 || at + length > bytes.length) return false;
    if (digest(bytes.subarray(at, at + length)) !== hash) return false;
    at += length;
    if (bytes[at] === 59) at++;
    while ([9, 10, 32].includes(bytes[at])) at++;
  }
  return at === bytes.length;
}

test("the twelve historical exceptions retain their recorded names and limits", () => {
  assert.equal(rows.length, 12);
  assert.equal(new Set(rows.map(x => x.version)).size, 12);
  for (const row of rows) {
    const prior = history.find(x => x.version === row.version);
    const recorded = catalog.remoteLedgerVersions.find(x => x.version === row.version);
    assert.equal(prior.name, row.ledgerName);
    assert.equal(recorded.name, row.ledgerName);
    assert.notEqual(row.ledgerName, row.catalogName);
    assert.ok(migration(row.version + "_" + row.catalogName + ".sql").length);
    if (row.ledgerName === null) {
      assert.equal(prior.normalized_sql_sha256, null);
      assert.equal(row.evidence, "no-ledger-sql");
    }
  }
  assert.equal(rows.filter(x => x.evidence === "no-ledger-sql").length, 4);
  assert.deepEqual(rows.filter(x => x.evidence === "unmatched").map(x => x.version), ["20260607191545"]);
});

test("six historical sources match every captured statement without replay", () => {
  const known = rows.filter(x => x.source);
  assert.equal(known.length, 6);
  for (const row of known) {
    let source = row.evidence === "archive-only"
      ? read("../../supabase/migration-archive/removed-sensitive/" + row.source)
      : migration(row.source);
    if (row.evidence === "before-rename") {
      // Collision cleanup 3e6c83daf also changed this one statement.
      assert.equal(matches(source, row.part), false);
      source = source.replace("CREATE OR REPLACE FUNCTION perform_swing(", "CREATE FUNCTION perform_swing(");
    }
    if (row.blob) {
      const header = "blob " + Buffer.byteLength(source) + "\0";
      assert.equal(createHash("sha1").update(header).update(source).digest("hex"), row.blob);
    }
    assert.equal(matches(source, row.part), true, row.version);
    assert.equal(matches(source + "\nSELECT 1;", row.part), false);
    assert.equal(matches(source, row.part.slice(1)), false);
  }
});

test("the two June 12 fragments establish only the partial index statement", () => {
  const row = rows.find(x => x.version === "20260612000000");
  assert.equal(row.evidence, "index-fragments-only");
  const source = migration(row.version + "_" + row.catalogName + ".sql");
  const index = source.match(/CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_no_shift[^;]+/)[0];
  const fragments = index.replace(/\s+/g, " ").split(",").map(s => s.trim());
  assert.equal(fragments.length, 2);
  assert.deepEqual(fragments.map(s => [Buffer.byteLength(s), digest(s)]), row.part);
  assert.equal(matches(source, row.part), false);
});
