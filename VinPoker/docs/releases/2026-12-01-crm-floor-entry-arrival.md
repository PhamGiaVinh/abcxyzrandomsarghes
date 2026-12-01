# E08: Floor confirms that a player received their seat

Preparation only. Production apply, merge activation and flag activation still require the final CRITICAL release approval. This packet supplies the attendance event; CRM identity merge and the 1 person / 1 parent / 2 flights / 4 entries report remain open.

## Behavior and authority

- Floor explicitly confirms the selected player, entry and current seat/session. Auto-seating after payment does not create attendance; no hand is required before confirmation.
- The server records one immutable arrival per entry, including club, tournament/event, player/member, exact seat/session, server time and confirming actor. Later movement does not replace that event. Refund/profile integration remains part of the open CRM qualification; participation must be retained without rewriting financial or entry history.
- Only the existing Floor, club-owner or super-admin policy may confirm/read this proof. The broader table-operator helper includes Cashier and is deliberately not used for this action.
- Concurrent callers receive the same arrival. Each operation receipt remains bound to its actor, UUID and exact intent. Current authority and tournament scope are rechecked after waiting on the receipt lock and business locks.
- A lost response retains the original journal and request key. Recovery reads that receipt. Explicit retry uses the same key; cancelling writes a tombstone so a delayed confirmation cannot escape cancellation.
- Canonical seat → entry and tournament-table → session links determine location. Legacy `entry.table_id` can retain a prior physical table after a canonical move and is not used to infer current location. The exact seat ID, player, entry number, unique active placement and session epoch are still checked.

## Source and activation

Migration: `20270128000383_floor_entry_arrival_v1.sql`, CLI scaffold `20261201152310`, registered in the owner-gated catalog allowlist with its normalized SHA-256. No prior migration is edited.

Objects:

- `floor_private.entry_arrivals_v1`: private, RLS enabled, no app-role table grants; immutable UPDATE/DELETE trigger.
- `public.get_floor_entry_arrival_v1(uuid,uuid)`: authorized per-entry proof reader.
- `public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text)`: `confirm`, `read`, `cancel`; authenticated EXECUTE only, server authorization inside every call.
- Two private functions supply the existing Floor/owner policy and immutable-row guard. They are not granted to app roles.

`VITE_FLOOR_ENTRY_ARRIVAL_V1=true` enables `FEATURES.floorEntryArrivalV1`; default is OFF. The Floor adapter also enforces this gate. The consumer reads canonical seat IDs through existing `get_floor_tournament_table_roster_v7`; this does not enable `floorFastBustV1` or change its writer. The approved release must verify that reader and its exact dependencies before enabling the new flag.

Frontend: `FloorSeatArrivalPanel`, scoped by actor/club/exact seat identity, inside the valid selected-seat actions. It hides unverified proof, preserves unresolved journals across scope changes, and rechecks server authority. A parent refresh of the same entry does not abort an in-flight operation.

While the selected-seat panel is visible, the authorized reader polls every two seconds; no background mutation is issued. Read context is bounded at 10 seconds with the existing context-read helper; a late response cannot publish proof. A durable-journal failure prevents dispatch and is distinguished from an uncertain server result.

## Isolated evidence

The qualification DB is a local synthetic clone named `vinpoker_e08_arrival383_final_20261201`; it is separate from the six-actor workload DB and production. No hosted DB, Edge, production flag or money writer was changed.

- Fresh full migration replay plus rolled-back SQL suite: auto-seat excluded, no-hand fixture, exact proof, replay, lost ACK, UUID conflict, two Floor callers, foreign actor/club, Cashier denial, cancellation, stale session, canonical moved entry, immutable rows and conservation of financial/seating facts.
- Three independent native sessions prove revocation while blocked on the receipt lock, two Floor confirmations producing one arrival, and cancellation fencing a concurrent late writer. Membership is restored exactly; all non-attendance facts match.
- 118 targeted UI/adapter/intent and existing terminal-state tests pass. New regressions were observed failing before the relevant fixes, including a same-scope parent render, canonical-seat reader selection, a hung context read and journal failure before dispatch.
- Actual Main/Ops bootstrap, real local GoTrue/AuthProvider, PostgREST, Supabase client and dedicated Realtime tenant: a committed confirmation loses its response; one UI read retrieves the exact original result. Two actual Floor sessions render the same arrival ID. Exactly one arrival, unchanged money/entry/seat/hand/payroll fingerprints, zero unexpected runtime errors, and the 375px layout were verified.

Evidence directory: `e08-floor-seat-confirmation` under the local `e05-final-journey-20261130` evidence root. Authoritative files are `arrival-native-final-replay.json`, `arrival-native-concurrency-final.json`, `arrival-floor-ui-v3.json` and their source hashes. Earlier prototype/harness failures remain retained and do not qualify the final source. UI-v3 observed about 2390ms from automation dispatch to peer DOM in its injected lost-response case; this is one diagnostic observation, not a 200-sample performance qualification.

An isolated full dump/restore retained three attendance events at its snapshot, operation receipts, financial/seating facts and function bodies/ACLs (`arrival-local-restore-qualification.json`). Later UI-v2/v3 events are outside that snapshot. This local synthetic restoration proof is not a fresh production backup or authorization to restore production.

## Release and rollback limits

Before production: independent review, exact final SHA/migration hash, live catalog/collision/ACL checks, a fresh restorable backup, dependency order, named flag value and a single owner-approved smoke scope are required. Parent Draft PRs remain part of the dependency stack; this packet does not authorize their activation.

Include the receipt backing table in ACL preflight: ordinary authenticated/anon callers must not directly SELECT `public.table_operation_receipts`. Isolated TEST verified RLS enabled, no app-role SELECT grant and no policies. The private arrival table also has no app-role access.

Rollback disables this frontend consumer and revokes authenticated EXECUTE on the resolver through the reviewed controlled action. Keep arrival rows, operation receipts and authorized historical reads. Do not delete participation, change money/chips/entry rows or restore a database over later financial activity.

Owner test after approved release:

1. In the designated TEST tournament, Floor opens a seated player with no prior confirmation; verify payment/auto-seat alone has not marked participation.
2. Confirm actual receipt of the seat. A second authorized Floor session must show the same confirmation and time.
3. Check the linked CRM counts after the separate identity/report packet is released. Agent TEST proof and owner web UAT must remain separate in the acceptance ledger.
