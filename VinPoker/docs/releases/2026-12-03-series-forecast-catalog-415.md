# Series forecast catalog replacement 415

Current combined-candidate qualification also replaces payroll367 with416; see
[416, the populated snapshot results and the managed370 limitation](2026-12-04-payroll-named-acl-416.md).
Earlier full-chain schema-only results below remain scoped to their recorded source.

Migration 389 pins the native TEST definition/owner/ACL of `auth.uid()` and the
`auth`/`extensions` schemas. The actual hosted catalog differs. Its ACL ordering
also depends on role OIDs: identical named grants can produce different hashes.
Both the original preflight and postcheck reject the hosted prerequisite.

Migration 415 replaces 389 for production, where 389 is absent from the captured
825-row ledger ending at 351. The original SQL is preserved without changing its
bytes under `supabase/migration-archive/never-apply/`. No history receipt is added
for 389 and no database ledger is repaired. Existing isolated TEST installations
remain intact. The catalog rejects attempts to restore 389 to the active folder.

After removing generated guards and normalizing CRLF, the business SQL in 415 is
identical to 389. Its normalized SHA-256 is
`2801b2336ec0dffaead2e81befdb04bafc1b4ee38eafd7d049f206e890d61062`.
The archived 389 retains normalized SHA-256
`ad2d001eab25326ece3f34df12e019f69c2b6806f7fad96aad9c0f852ce015b2`.

## Exact guards

Both checks retain 59 unique objects, including 15 created by this feature.
Owner, complete normalized routine definition, effective grants, grantor,
grantability, RLS, columns, defaults, constraints, policies, indexes and triggers
remain pinned. ACL and policy-role lists use names with `COLLATE "C"` instead of
cluster-local role OIDs.

The three platform objects form a single tuple: `auth.uid()`, schema `auth` and
schema `extensions`. Only the complete reviewed native tuple or complete captured
hosted tuple is accepted. Missing, mixed and unknown tuples fail closed. The
remaining objects have one exact expected shape. Preflight accepts zero or all
15 feature objects; postcheck requires all 15 with exact hashes before commit.

The current production forecast-table difference is the column and validated
constraint added by prerequisite 378. An exact metadata projection adding those
two items matches the expected canonical table hash; it is not an executed
production upgrade rehearsal.

## Isolated verification

Receipts are under
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/real-network-396-v1/`:

- `series415-native-clone-v2.json`: native replay, eight drift refusals, final
  fault rollback and all 529 table contents unchanged.
- `series415-hosted-profile-clone-v1.json`: reproduce the exact three hosted
  catalog fingerprints on a disposable clone using existing NOLOGIN roles;
  original 389 refuses, 415 accepts; mixed tuple and changed grant/body refuse.
  All 529 table contents and global role attributes remain unchanged.
- `series415-hosted-fresh-v1.json`: zero to 15 feature objects, replay, all 527
  preexisting table contents unchanged; final fault and postcheck ACL drift roll
  back every newly created object.
- `series415-table378-projection-v1.json`: exact structural prerequisite
  projection, with no unexplained forecast-table shape difference.
- `series415-issuance-hold-v1.json`: existing issuance hold/resume controls pass
  on the hosted-profile clone and restore the exact catalog with all 529 table
  contents unchanged.

The first clone test retains a SQL-generator syntax failure. It is preserved as
FAIL; the corrected source passes the versioned second run. These tests validate
catalog compatibility and atomicity, not full hosted services, an actual
351-to-415 rehearsal, staff workload qualification or production behavior.

## Release and recovery

The selected order is `355–370 → 372–388 → 390–415`, excluding preserved 371
and 389. See [the manual-bank replacement](2026-12-04-cashier-prize-compatible-355.md)
for the actual-351 schema rehearsal and its platform/data limitations.
Source review finds no 390–414 dependency on the Series objects introduced by
389. The linked rehearsal verifies this schema ordering; populated-data and
hosted runtime qualification remain required. Source catalog promotion is not
database application or release approval.

Do not apply the archived 389, alter managed schema ownership/ACLs to imitate
TEST, weaken a drift guard, or fabricate a 389 ledger receipt. A fresh recoverable
production backup, exact reviewed package, required checks, one scoped owner
approval and post-release role/web verification are still required.

For operational recovery, retain all forecast/baseline/intent rows and immutable
facts. The existing reviewed `series-baseline-389-suspend.sql` and `resume.sql`
control new issuance while retaining read/cancel paths; their function contracts
are unchanged. Execute such a production control only within the approved
CRITICAL scope. Prefer a reviewed forward fix; do not rewind production or drop
feature data to restore the native-only migration.
