# Reception selected-member card history — source preparation

`list_reception_member_card_history_v1(club,member,before_created_at,before_id)`
reads 30 receipts per page with a scoped timestamp/UUID cursor. Both cursor fields
must be present together and identify an existing row of that exact club/member.
Current club/session authority is checked before and after the read. Missing
members are distinct from verified empty history. No client table grants are added.
Print-requested and cancelled receipts retain their original state and actor.
The old original-actor receipt getter and latest50 club reader remain unchanged.

The new compound index serves member-scoped ordering. An append-only UPDATE/DELETE
trigger reuses the qualified immutable-audit helper; all existing card writers are
INSERT-only. Eight shared helper/card function definitions, owners, ACLs and
configuration were compared before/after and are unchanged. This new audit guard
is part of the critical release scope, even though the new RPC only reads.

Supabase CLI2.101.0 generated `20261206010524_reception_member_card_history_v1.sql`.
It was moved immediately out of active migrations into pending-migrations.
Its generated timestamp precedes its dependencies: do not promote/apply it by
filename order. Final release ordering must place it after qualified card011500,
reception050000 and profile073000 source; final420/421/hosted Auth parity is open.
No old migration is edited. No production apply/Edge/flag/merge occurred.

The portable native module accepts the owned harness's actual GoTrue users,
SDK/PostgREST rpc, sql, ok/proof and exact recoverySql. It does not forge human
identities. Missing-RPC RED is retained, followed by native owned-schema runs.
It creates51 actual selected-member requests plus another guest's receipts,
reads30+21, inserts2 requests between pages and verifies they appear on refresh,
checks foreign/anonymous actors, unknown member, malformed/foreign cursors,
immutable audit failures, current role/session revocation and pinned recovery.
Recovery revokes the new reader, retains the audit guard/index and compares full
member/receipt fingerprints unchanged. A denied authenticated call proves revoke.

Evidence lives in local e05-final-journey-20261130/v03-reception-card-history.
This is a synthetic schema clone. ReceptionCardHistoryPanel now mounts below
the selected customer card operation panel. It loads only on opening, validates
the exact scope/receipt/cursor, rejects repeated pages, distinguishes unavailable
from empty and drops results after session/scope replacement. Cancelled records
cannot be selected for printing. Explicit selection of a historical actor receipt
updates one parent-owned selected receipt. Only that receipt has a print panel;
its reference is visible and ReceptionCardPrintPanel checks current profile
before dispatch. Selecting history replaces the previous current-card selection.
Reception hides the legacy club50 list via an optional default-true prop; Cashier
retains its existing history.100 related component/library cases passed.
Current UI-head full CI and actual browser cross-layer proof are tracked separately. This source
slice does not complete reception/V03 or the full Goal0–6/E01–E10/V01–V16.

Four additional native lock-wait cases qualify the reader's second authority check.
The harness holds ACCESS EXCLUSIVE on the owned history table and records the
actual reader PID through pg_blocking_pids plus wait_event_type=Lock/relation.
An unchanged-authority control returns its receipt after release. Removing the
reception role through the actual owner RPC, deleting the actual GoTrue session,
or removing cashier membership while the query is observed waiting each returns
403/42501 without the receipt. Full member/card-request fingerprints remain equal.
The portable receptionCardHistoryLockWait.native.mjs module accepts the existing
native harness plus withHistoryLock(callback), which supplies PID and release.
Evidence history-lockwait-a.json retains actual blockers/readers. No application,
SQL, Auth helper, grant, flag or dependency changed for this additional coverage.
The previous100 component cases and exact d0 full CI remain applicable to the
unchanged application; required checks on the new test-only commit are separate.
