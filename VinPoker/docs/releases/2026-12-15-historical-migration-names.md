# Historical migration names reviewed on 15 December 2026

This is a read-only review of twelve ledger names that differ from the local filenames. It grants no release exception. Do not replay a historical file, repair the ledger, or use these tests as an apply gate. The release decision remains open under CONTROLLED_DB_APPLY.md.

## Evidence

The December 15 read-only ledger contained 834 rows. The twelve recorded names match both the earlier 483-row baseline and the reconciliation manifest. Eight have statement data. The offline test compares SHA-256 and byte lengths of the trimmed UTF-8 statements in order, ignoring inter-statement delimiters and whitespace. Four lack both a name and statements.

| Recorded version | Finding |
| --- | --- |
| 20260429060607 | All 26 statements match the archived original at the parent of ebc4ac01e. The active preview-safe replacement differs. The archived SQL must remain inactive. |
| 20260607191545 | One statement concerns notify_dealer_ready_v2. No exact source match was established. Keep the contained implementation and preserve the credential boundary. |
| 20260608000001 | All three statements match soft_min_rest at 20260608000007. |
| 20260608000002 | All five statements match short_notice_ot_bonus at 20260608000008. |
| 20260609000000 | All three statements match create_pit_function at 20260609000005. |
| 20260612000000 | Two fragments match the single index statement after normalizing whitespace and splitting at its column comma. The remainder of the local migration is unproven. A live index with the expected name and properties was not found. No index change is proposed. |
| 20260617000000 | All six statements match the original batch_swing_duration blob before 3e6c83daf. The file at 20260617000001 changed CREATE FUNCTION to CREATE OR REPLACE FUNCTION. |
| 20260701000010 | Both stored statements match test_helper_functions at 20260701000014. |

## Four unnamed September receipts

The following comparisons cover function bodies only. They cannot establish the identity of a historical deployment, its grants, or the entire migration.

- 20260922000000. The present release_dealer_assignments and reconcile_ghost_assignments bodies match. The cleanup_stale_attendance body matches the saved PRE_20260926 rollback snapshot. Catalog cleanup 626a562de moved a different source that previously shared this number.
- 20260924000000. The perform_swing body matches the saved PRE_20260925 rollback snapshot.
- 20260925000000. One live perform_swing overload matches the source body.
- 20260926000000. The present cleanup_stale_attendance body differs. The live predicate checks unreleased assignments including pre-assigned attendance. The older two-hour predicate cannot be assumed to represent current behavior.

## Remaining work

Obtain authoritative deployment receipts for the four unnamed versions and the June 7 notification change. Independently reconcile the June 12 partial evidence and current index definition before considering any corrective migration. Preserve the original catalog and the existing release checks until a reviewed reconciliation resolves the outstanding differences.

Run `node --test tests/security/ledger-history-20261215.test.mjs` from VinPoker to verify the saved evidence locally. The tests do not connect to a database.
