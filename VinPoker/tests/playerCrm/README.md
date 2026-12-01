# Owner CRM identity and attendance384

Prepared CRITICAL source, not production acceptance. Depends on explicit received-seat383 and its exact forward chain. `VITE_PLAYER_CRM_ATTENDANCE_V1` stays OFF unless exactly `true`; server owner/superadmin authority is independent.

`identityAttendance384.sql` runs in a transaction and rolls back. Supply `vinpoker.test.crm_fixture` with synthetic owner/Floor/Cashier/club IDs on the retained schema containing five independent confirmed arrivals. The database name must begin `vinpoker_e08_crm384_`. It checks exact receipt replay, one audit, stale identity rejection, cancellation tombstones, role denials, immutable audit, deduplicated people and conserved source facts. Never run this fixture on production.

Native PostgreSQL17 qualification additionally used separate authenticated sessions with proven `pg_blocking_pids`: concurrent merges produce one audit; revoked ownership during receipt lookup or report aggregation denies the result; revocation while receipt persistence waits rolls back both audit and receipt. These are actual commits and waits, not SQL mocks.

Actual Main/Ops/AuthProvider/GoTrue/PostgREST/Realtime qualification used one synthetic club: three received-seat entries through initial payment and two re-entries in flight A, a fourth payment and explicit Floor confirmation in flight B, no hands. Payment/auto-seat alone left the count at three. Seven registrations include an unconfirmed no-show, a held registration and a cancelled flight. Two profiles merged to **1 person / 1 parent / 2 flights / 4 entries**. A response intentionally lost after commit was recovered by a read with the original UUID; two real report DOMs agreed. Open-page revocation cleared counters, aliases and prior proof. Source fingerprints accompany every run.

Evidence is retained locally under `e08-crm-identity-attendance` in the Goal acceptance evidence root. Failed fixture/harness attempts remain labelled failures. Full local dump/restore reproduces the original authenticated merge receipt, source fingerprints and 1/1/2/4 totals. The synthetic dump is not in Git.

**Still open:** the real refund-after-play/no-show journeys encounter the existing retained-chip refund fence. The failed results are preserved; a separate new migration and money-path qualification are required. This package does not claim full E08, workload qualification, production release or owner UAT.
