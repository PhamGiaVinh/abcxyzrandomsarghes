# Satellite tournament runtime implementation plan

**Execution:** One writer, implement and verify each task in order using the project's Superpowers workflow. No delegation or routine owner plan gate.

**Goal:** Connect verified tournament entries to the existing online engine, run one/multiple-table TEST tournaments, stop correctly at the Satellite boundary, record TD rulings, and redeem exactly the resulting tickets.

**Architecture:** Reuse the existing engine, persistence, private-hole projections, Cashier entries and Satellite funding/issuance/redemption. Add a server-owned tournament lifecycle and explicit entry/table/seat bindings. Tournament round and runner authority must be checked by the actual persistence paths, including the automatic runner, rather than by UI buttons alone.

**Stack:** Existing PostgreSQL17/Supabase RPCs, Deno online-poker-action and shared pokerRuntime, React. No new package or parallel poker engine.

**Spec:** D:/Quy trình/deliverables/VBacker-ke-hoach-hoan-tat-2026-12-01.md E09/E10 and C:/Users/Lenovo/.codex/attachments/43b064a8-2395-4a46-86c8-4743c84fdb23/pasted-text-1.txt Goal6.

## Verified starting point

- Read-only local catalog: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/satellite-current-catalog-v1.json and satellite-runtime-dependencies-v1.json. Database vinpoker_e09_deno_20261201, dedicated PostgreSQL5549; no production metadata claim.
- Online tables currently bind club/host, seats bind table/user, hands bind table. Catalog has no tournament/entry bridge or H4H barrier relations. Existing Satellite issuance/redemption APIs are present. Their canonical bodies are under supabase/pending-migrations; remote-history receipt files do not substitute for definitions.
- Existing actual HTTP/WS action/privacy/recovery cases are scoped evidence, not a completed Satellite tournament. Preserve them and qualify their dependencies.
- Integration source2164e007a is9520/E08 plus the Dealer checkout-read correction. The standalone correction is merged as3df978f30f22437c8823e25fb6d212a446f762cd via PR1864, but production delivery is not verified.

## Constraints

- Server/DB owns money, chips, cards, results, round membership and current runner authority. Clients submit intent only.
- Preserve all historical financial/audit/ticket/entry records and old migrations. New migrations must be CLI-scaffolded, collision-checked and catalog-pinned before qualification; no guessed existing signatures.
- Freeze rules, funding/award-plan revision and level/button/ante policy before the first hand. Exact level configuration must reach the actual engine, including short antes and heads-up.
- All busts in one H4H round that affect tickets require TD resolution, regardless of stack equality or arrival order. No tickets before all tables finish and the ruling is locked. Fixture explicitly chooses P3 with a reason.
- Stop dealing when three eligible survivors can receive the three tickets without dispute. Extra hands must equal zero.
- Entry movement is between hands only; old table/seat/runner commands cannot mutate either session afterward. Recheck actor/club/lease after lock waits and before returning a receipt.
- No hidden cards or undealt deck in public HTTP/WS/metadata/evidence. Preserve private engine storage/projections.
- Unknown-response retries recover the original receipt; different request IDs cannot duplicate a hand, entry or ticket redemption. No client-computed prize/chip settlement.
- Native/mock tests alone do not qualify HTTP/WS/UI. Synthetic fixtures do not establish production/pilot capacity.
- Full staff workload failures,100ms schedule gate,5s cadence,200 samples/type and2s/3s p95 remain unchanged. New runtime work does not relabel those runs.
- Production remains untouched until the final approved CRITICAL package; do not use another channel to circumvent denied production metadata access or a protection gate.

## Task1 — Pin the actual persistence and runner contracts

- [ ] Read only op_start_hand, op_submit_action, op_load_action_context, runner and settlement definitions plus their triggers/ACL/constraints from the isolated catalog. Match available source definitions and record gaps/hash drift.
- [x] Trace both online-poker-action.handleStart and _shared/pokerRuntime/dealNextHand.ts/tableRunner.ts. Identify every actual start/commit path and where settled stacks are authoritative.
- [ ] Trace the existing locked award plan, issue_v2 and correction/reversal contract. Verify whether result revision, played-entry383 and all-round completion are currently enforced; do not infer from names.
- [ ] Record a failing executable fixture for the absent tournament/entry binding and round gate before adding production code. Retain original failure evidence.

## Task2 — Authoritative registration/seat bridge and frozen rules

- [ ] CLI-scaffold the next free migration, then check origin/main/current worktree/catalog collisions before choosing the project's ordered slot. Add only required lifecycle, immutable rules revision, entry binding and receipt objects.
- [ ] Admit only paid/eligible canonical entries from the same club/tournament; bind each to exactly one online seat and user, with no open-table wallet conversion. Refuse duplicate/live bindings, wrong actor/tenant, unconfirmed/cancelled entries and mismatched frozen rules.
- [ ] Use existing canonical Cashier and registration paths for the fixture; freeze a funded three-ticket plan before play. Never construct fake successful receipts.
- [ ] Verify concurrency, retry, lost ACK and conservation in native transactions. Preserve the original registration and chip lineage.

## Task3 — Actual engine authority and safe table handoff

- [ ] Add explicit runner/session epochs and a bounded lease with authoritative takeover. Legacy open-table behavior remains scoped to unbound tables.
- [ ] Fence actual hand starts and commits for bound tables, including scheduled automatic starts. A client-side or Edge-only check is insufficient. Choose lock ordering after reading existing commit code.
- [ ] Supply frozen blind/ante/button configuration to createHand on every path. Test heads-up, short ante, two all-ins, side pot and timeout using actual persisted state.
- [ ] Move a bound entry only at the allowed completed-hand boundary; advance relevant epochs and invalidate the old seat. Delayed old-runner/table commands must leave hand/turn/stacks unchanged.

## Task4 — H4H barrier, TD ruling and immutable results

- [ ] Freeze round table/hand membership and starting stacks. Collect authoritative settled outcomes, independent of message order; reject partial/duplicate/old-round submissions.
- [ ] Wait for all round tables. If busts affect tickets, create an auditable TD case and block both deal paths and issuance. Equal and unequal starting stacks both remain TD cases.
- [ ] Record current-authority TD ruling/reason and immutable ranked result revision. Fixture awards P1/P2/P3, never P4. Retry returns the same ruling/issuance.
- [ ] With exactly three eligible survivors and no dispute, finalize without another hand. Bind existing issuance to the locked result revision, preserving existing funding guards.

## Task5 — Actual user surfaces and redemption/correction

- [ ] Extend existing tournament/Satellite surfaces with the server's lifecycle, round waiting state, TD candidate evidence and explicit ruling action. Reuse existing components/contracts; no client ranking or automatic promotion.
- [ ] Two Cashiers redeem one ticket using distinct request IDs: one effective destination entry/transfer, both can recover authoritative status.
- [ ] Correct a result after the destination entry has received its seat: preserve entry and consumed ticket proof, block automatic reissue, create the required TD/owner/Cashier adjustment case. Test the pre-play audited reversal separately.
- [ ] Actor/club changes, pending replies and revoked permissions must clear stale operational results while preserving unrelated club rights.

## Task6 — Runtime qualification and release package

- [ ] Run one full registration -> real Deno engine -> one/multiple tables -> locked result ->3tickets -> Cashier redemption fixture through actual Auth/HTTP/WS and role UI. Verify two devices against DB revisions and private/public payloads.
- [ ] Run both H4H message orders with equal/unequal stacks, old runner takeover, old table intent, lost ACK and double redemption. Keep every error and missing outcome.
- [ ] Report observed pilot tables/players/spectators/hands, click-to-own/peer p95 and failures; do not substitute prior HUD capacity or synthetic mock results.
- [ ] Pin catalog/drift/ACL guards, rollback, migration/Edge/source hashes, flags and dependency order. Restore the combined candidate and recover already-issued receipts.
- [ ] Add per-criterion evidence and exact-version scope to the Goal ledger. Prepare one concrete CRITICAL release request, then verify the approved hostname revision and real roles. Keep Goal open until every mandatory web criterion and handoff is satisfied.

## Current external conditions

- D has insufficient free storage for the frozen staff load admission. Windows C backup/restore works, but WSL NAT -> Windows private PostgreSQL connectivity timed out; the temporary server was stopped and HBA restored, with no firewall change. This is not permission to weaken workload admission or expose the DB.
- Current Vercel connector cannot resolve the serving hostname/project; an asynchronous owner question requests the correct project/team. Existing protected deployment/preflight remains intact.
- Original pre03 provenance, current production backup/catalog access and final production approval are still open. Continue independent implementation/TEST cases while these conditions remain.

## Preparation checkpoint — native C TEST

New390 is an uncommitted WIP preparation layer only: immutable rules/eligible-entry snapshots and actor-scoped request receipt. It creates no online table, seat or hand. Two canonical Cashier/Floor fixtures each have4entries and400000VND TEST movement. Native initial concurrency, cached/getter lock-wait revocation, exact recovery and frozen metadata tests passed. A full current-source clean install preserves1425old function bodies;9original engine/runner/Satellite bodies match the prior E09 database.

Migration catalog currently FAILS because390is outside its active Floor allowlist; preserve this gate and qualify the eventual release-policy change explicitly. No release or completed runtime claim. Exact hashes, failed prototype runs and current limits: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/runtime390-preparation-checkpoint-v1.json.

Actual old online SELECT policies are PUBLIC USING true. The next runtime binding work must add scoped privacy and legacy-operation fences before inserting any bound online rows. Both start paths also need the frozen level/ante adapter and current runner/session authority. Existing prepared ge-1.6/BBA fixtures are historical preparation tests only; do not rewrite their immutable snapshots or claim they can run antes.

## Privacy checkpoint — native only

Current390 adds private table-binding/viewer metadata, audited actor/request grants and revocations,6bound-only read predicates with drift preflight, explicit service SELECT policies, and table/seat/hand legacy-write triggers. Current own participant heartbeats and all unbound practice behavior are preserved. A pinned forward delta adds a bound-table gate to op_stand_up before its legacy ledger-key replay shortcut; other original bodies remain unchanged. Scope revalidation now checks current tournament club and the frozen runtime club before/after waits and returns. Actual RLS, grant/revoke/retry, wait revocation, cached-key and scope-change regressions passed natively; failed runs remain.

Bound engine writes remain deliberately unavailable until the controlled authority path is implemented. No actual Auth/HTTP/WS/UI or playable-tournament proof. Exact source/evidence: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/runtime390-privacy-checkpoint-v1.json. Next: ante/level engine support and controlled real persistence, not further speculative changes to unrelated modules.

## Ante and initial-settlement checkpoint — native TEST only

Engine ge-1.7 adds opt-in schema2 big-blind ante, with the resolved live BB as payer and an explicit frozen blinds_first/ante_first policy. Dead ante is included in totalCommitted/gross pot, excluded from live call sizing and uncalled refunds, and kept in a separate main-pot layer when an ante-only all-in cannot contest live wagers. Decimal-string public persistence carries the policy and paid ante; resume rejects inconsistent paid amounts. Public projections and events retain the private-card boundary. No-ante schema1 state and event streams match the pinned2164 parent across160 legal lines/998 comparisons. The existing no-ante folded-overhang refund contract remains unchanged; the newly reachable ante-only survivor case retains folded dead money.

Qualification:199tests/22files PASS, including320 short-stack action lines with conservation/resume checks, heads-up/dead SB/short priorities/side pots/folds/replay/timeout/payment event order. Scoped ESLint PASS. Engine TypeScript passes with explicit existing Vite ambient types; the stock engine command fails on ImportMeta.env declarations in unchanged featureFlags.ts, and its failed log is retained.

Native PostgreSQL found an independent persisted-stack bug: a hand complete inside createHand stored final hand seats but left table seats at starting stacks. New390 now includes a second pinned forward function delta, op_start_hand, which locks seats, rejects stale preparation/hand numbers and settles an initially complete hand atomically. Actual wait tests cover cashout-first, start-first and duplicate-start; one cashout or hand is effective and150 chips are conserved. Five actual Node-engine/native-SQL ante cases prove initial and action settlement, exact action retry and persisted recovery; all five transaction fixtures roll back. These are not Deno/HTTP/WS tests. A fresh combined389 clone installs the full current390 and preserves1423 old function bodies, all old owners/ACL, with only the two pinned stand-up/start deltas and11new functions.

Current bound tables still reject legacy starts/writes. No tournament activation, lease, move, H4H/TD/result/ticket bridge or UI has been implemented; prepared historical ge-1.6/BBA snapshots are not playable ge-1.7 fixtures. Current390 remains WIP and is not release-qualified. Catalog allowlist failure, full staff200, production release/revision and owner UAT remain open. Exact current hashes and retained failures are in runtime390-ante-checkpoint-v1.json beside the prior privacy checkpoint.

## Canonical table bridge and runner setup checkpoint — native only

Current390 now creates closed online seats from the immutable eligible-entry snapshot through op_tournament_open_tables_v1. An exact actor/request receipt recovers the same table IDs; duplicate publications, changed payloads, duplicate entries/seats, invalid layouts and other-tournament entries are refused. Current canonical registration/status/stack are checked under row locks. An internal transaction/backend/table capability permits only the exact initial seed matching the canonical entry; no client GUC or direct role grant enables it. Wallets, financial history, source entries and registrations remain unchanged by this preparation operation. This is not hand activation or a CRM received-seat marker.

Fresh canonical Cashier/Floor fixturesv5/v6/v7 use ge-1.7. Actual two-waiter concurrency creates two tables/four seats/one receipt; a separate Floor fixture creates one table/four seats. Cancelled-entry and changed-stack fault injections are rejected and entirely rolled back before a valid bridge. Old ge-1.6 preparation receipts still recover exactly and are not rewritten.

Runner setup uses a server-clock30second lease with actor/session/runtime/table/lease epochs and immutable request/reason receipts. Same-key retry never renews; an explicit live takeover needs the current epoch and a reason. A new device, different actor or expired lease advances the fence, while an in-time same-session renewal keeps its epoch. Actual elapsed expiry, old-session denial, replay without reacquisition, actor revocation while cached lease/layout/context waits, and runtime/table epoch invalidation passed natively. The service-only context returns frozen rules and linked seats, never cards. It does not authorize hand persistence; both real Edge/automatic start and commit paths still require controlled wrappers and integration.

Fresh source install in vinpoker_e09_install390_runner_20261202 matches the prototype: all1425non-system old functions retained,1423bodies unchanged, only the two pinned stand-up/start fixes, all old owners/ACL unchanged,16new functions. All private tables have RLS and no client write grants. Fake seed GUC still cannot enable a bound legacy start; unbound legacy starts work. Exact source and evidence are pinned by runtime390-runner-setup-checkpoint-v1.json. No new release, Deno/HTTP/WS/pilot or web claim.

Next implementation: freeze the actual Satellite award/funding plan and lifecycle/round configuration before activation, then connect current lease and entry epochs to actual engine start/commit, round barrier/TD and tickets. Existing setup APIs must not be mistaken for a running tournament. Full staff200 and final release/web/UAT remain mandatory.

Freeze390 at this foundation milestone after the current native qualification; subsequent lifecycle and controlled-writer changes belong in a new CLI-scaffolded migration. The catalog/promotion gate still needs its final qualified contract. This does not approve any production apply or release.

## Lifecycle391 and controlled-start checkpoint — native TEST only

Migration391 is still an uncommitted, unregistered WIP beside this branch. It adds canonical funded activation and clock synchronization, frozen tournament rounds, a service-only start context, and an atomic lease-fenced start wrapper. The pure shared tournament builder uses the existing ge1.7 engine, frozen round blinds/BBA and recorded blind lineage. It preserves schema1 at zero ante and refuses to infer missing positions. It is not connected to the Edge or automatic runner yet.

Native TEST proofs: two real round waiters create one round/two table members/four frozen seats; a real elapsed clock expiry refuses another deal. Four received-seat confirmations go through the canonical Floor API before a start context becomes ready. Two real start waiters create one engine hand and one immutable receipt. Lost-response replay after pause returns the original hand even when a retry regenerated cards/ID. Revocation during a cached start's real row wait denies recovery until authority is restored. No private permit remains. Real canonical Floor bust could still compete with the online source (entire probe rolled back); a new activated-source entry/seat/Tracker fence now denies that path. No unactivated legacy behavior is changed by this fence.

The full current source installed cleanly in a new native clone before the canonical fence addition, preserving all1441old function owners/ACL with only the pinned bound-write guard body changed. That checkpoint is not qualification of later source. The native regression is183tests/21files, with scoped engine typecheck and lint. Exact versioned proofs, hashes and retained RED failures are in e09-deno-runtime/runtime391-*-v1 artifacts and the Goal ledger.

Next: implement the narrowly scoped canonical settlement bridge and actual action/player/entry/session fences, then hand-boundary moves, all-table round settlement, H4H/TD results and canonical ticket issuance. An initially forced-complete hand currently refuses atomically until that bridge exists. Missing prior blind lineage also refuses rather than guessing. Verify both real Edge/manual and automatic paths, actual Auth/HTTP/WS/UI and the full Satellite journey. This checkpoint is not a playable/released Satellite feature; staff200, production release/revision and owner UAT remain open.

## Exact catalog registration

Draft1865 is stacked on1863. Initial CI catalog/control failures are retained: an unknown390 prevented verification/exclusion of historical comment-only receipts, producing cascading semantic-collision reports. The existing ownerGatedActiveAllowlist now pins only390 filename/version/hash d68f34f9df2ab0458daf2b5daf4f7155855276660ff192a6e1300a517d4c4c91. No validator, workflow, prior pin, safety setting or production permission changed. Local catalog/control/static-promotion checks and53catalog/control/payroll-preparation guard tests pass. Final release-package qualification still includes the forthcoming lifecycle migration and actual runtime/web evidence.

## Freeze391 — native lifecycle and controlled engine writes

Freeze391 at normalized SHA2564c92ab0c06bb2c7ae7326d4b58624c9ac9e6135a327c77a5d8b12a045f9868f9. The native qualification manifest is docs/releases/satellite391-native-qualification.json. Subsequent moves, blind-lineage metadata, H4H/TD and result/ticket bridges belong in a new migration. This is a foundation checkpoint; actual Edge/manual and automatic paths are not connected yet.

Controlled commits bind the current runner/session/runtime/table/lease/round and entry epoch to the actual engine action. Canonical tournament locking precedes runtime locking, matching clock/entry triggers. Two real waiters create one action, one immutable receipt, one settlement and one CAS advance. Entry, physical seat, online seat and hand seat agree. Paused lost-response retry recovers the original proof; wrong actor, stale binding, changed intent and revocation during a real cached wait refuse. An actual unbound legacy action reproduced a global-key collision; the controlled wrapper now refuses it and verifies returned hand/version and persisted state. Failed probes rolled back and are retained.

The canonical four-entry fixture ran six real engine hands across three frozen rounds on two tables. P1/P2 survive at40000 each; P3/P4 bust in the final round. A new-round request returns result_required with2eligible/3tickets and0extra hands. TD case/ruling and source close/report/ticket integration remain missing. A freshly paid/seated/funded50-chip fixture also proves immediately complete starts: two hands settle canonical stacks with0action rows and exact receipt replay. No fabricated successful receipts or historical chip edits were used.

Activated-source canonical entry/seat/Tracker mutation and uncontrolled closure are fenced. Existing close_tournament already refuses two active survivors; the new fence blocks a direct authenticated owner completion update. Unactivated legacy behavior remains. The activated auto-finalizer fence prevents legacy bust ordering from publishing H4H results. A source-generator newline mismatch initially omitted this fence; failed full-install qualification is retained and the actual definition corrected.

391 is one atomic DDL transaction. Injecting a final fault originally showed a partial multi-transaction install; the current fault test restores all original functions, owners/ACL, private tables and permit schema exactly. Current clean install preserves1441old owners/ACL, changes only three pinned bound-write/scope-lock/activated-auto-finalizer bodies and adds15functions matching functional TEST. Only391's exact owner-gated registry item was added; validators, previous pins and production permission are unchanged. Catalog/control/static-promotion/credential checks pass. These are native SQL subjects and Node engine results, not actual GoTrue/HTTP/WS/UI qualification.

Next: hand-boundary moves and recorded blind positions; both H4H message orders, equal/unequal stacks, TD case/ruling and immutable result; canonical close/report/ticket issuance/redemption/correction; both actual Edge paths; actual Auth/HTTP/WS/UI/full journey. Staff200, combined recovery, final scoped production approval, exact served revision/role flows and owner UAT remain mandatory. Goal remains open.

## Result bridge392 — concrete execution sequence

392 was CLI-created and checked against current refs and native API names. The native clone has no Supabase migration-history relation; no production-ledger claim follows from that check. Preserve frozen390/391 and the existing paid fixtures. Actual review RPC is absent (runtime392-review-round-red-v1.json).

1. Add immutable completed-round cases, result/request records and a private transaction context. Review only the latest fully settled frozen round under canonical parent then runtime locks; retain all same-round bust candidates independently of starting-stack equality/message order. Set awaiting_td and pause the canonical clock with genuine actor/audit metadata. Wire the same core to the last-table completion and adapt the controlled start's final check for a legitimate immediately completed final hand. Getter and replay must recheck current rights after waits. Native tests cover early/foreign/stale/replay/concurrent review and frozen candidate evidence.
2. Add the TD result lock: validate the whole canonical entry set, survivors and ticket candidates; store the reason and immutable rank revision. Use the existing entry status finished and an explicit finished physical-seat status, preserving final stacks/history. Finish the source seats, close empty physical tables through close_tournament_table_v4, close online tables and complete the runtime in the same transaction. Extend only the exact pinned391 guards with this checked result context. Test choosingP3, changed ruling refusal, two actual waiters, stale epoch and current-authority loss. Hand-boundary moves and complete blind-lineage metadata remain a separate next migration.
3. Preserve the existing financial role split: owner/Cashier closes the actual report through close_tournament; owner/Floor issues through satellite_issue_tickets_v2 using only the locked result. Add result-bound source/issuance guards so older APIs cannot publish another ranking. Keep existing funding/fee/conservation/history conditions. Test the real report and three tickets forP1/P2/P3, zero forP4, exact replay and changed recipient refusal, then existing redemption/correction paths. Finish both message orders, equal/unequal stacks, exact-survivor/no-extra-hand and fresh one-table/full Auth/HTTP/WS/UI qualification before the release package.

The canonical close report records actual cash/prize figures; ticket liability is not a fake cash payment or profit. The existing close API already rejects active seats. Closing game play will mark survivors finished and release their source seats without changing their final stacks, then use the real financial close API. Native SQL subjects remain explicitly separate from actual authenticated browser acceptance.

## Native392 frozen checkpoint — 2026-12-02

Freeze392 at normalized SHA256 b5d268fcde346979b001f19ae24c7caef7725810f3ff882adeb2a5efcb6a426c. Manifest: docs/releases/satellite392-native-qualification.json.390/391 remain unchanged. Native qualification is not release/web acceptance; subsequent source changes require a new migration.

Actual settlement inserts now create the all-table result case and pause the canonical clock only when every frozen member has settled. Both completion orders pass with equal50/50 and unequal400/1000 candidate starting stacks. Both candidates remain in an explicit TD case; the fixture choosesP3 with a reason. All four fresh paid/funded scenarios lock one official result, close through the actual Cashier report and issue exactly three canonical tickets toP1/P2/P3, neverP4, with no extra hand. A fresh one-table real-engine journey also finishes with three survivors, preserves80000chips, closes and issues; actual redemption creates one destination entry and Floor confirms received-seat before any destination hand.

Actual row-wait tests cover result/review/issue/cached receipt authority and competing Cashiers. New scope-bound ticket APIs converge on the same canonical effective receipt; the older cached redemption/receipt paths now recheck current authority. An unplayed ticket's genuine initial chip projection is archived during the actual owner-approved TEST reversal; effective status becomes reversed and code is withheld. A received-seat destination remains intact and refuses reversal. The TD correction proposal and Cashier financial link use the real held correction request, preserve the original ruling and ticket, and do not automatically reissue. The real close report retains400000cash and separate300000ticket liability, unreconciled; no fabricated prize or profit.

Full-source clean install preserves1456old owners/ACL with10pinned body deltas and25new functions. Final-install fault and wrong-parent-definition tests atomically leave no result objects.27private tables haveRLS/no direct anon/authenticated/service access;10new public APIs grant authenticated only and15new private helpers grant no client roles. Catalog/control/static-promotion/credential checks and49guard tests pass without validator or prior-pin changes. Promotion without remote ledger correctly refuses; only static status is qualified. All failed harness/probe receipts remain in the evidence directory and subsequent checks resume actual committed state.

NEXT: hand-boundary moves and complete recorded blind lineage, then actual manual Edge and automatic runner integration, GoTrue/HTTP/WS/UI/privacy/reconnect/pilot. Fullstaff200FAIL, combinedrestore/provenance, final scoped production approval, exact served revision/roles and ownerUAT remain open.

##393 plan — canonical Floor table/session/seat bridge and recorded blind lineage

Actual392 fixture inspection found online groups/seats need not match canonical Floor tables/seats. Native392 still qualifies engine/result/ticket components only; it does not qualify Floor table integration. Preserve all old fixtures/evidence and fix forward.

1. Record a real failing392 activation probe in ROLLBACK for a mismatched online/physical layout. New private table links identify exact canonical tournament table, game asset, session and control epoch. A new authenticated publication API derives the online layout from actual active canonical seats; no client-generated seating truth. Preserve the old preparation API but reject a new activation without complete matching physical links. Historical exact activation receipts remain recoverable.
2. Validate current physical table/session, live seat/entry identity and stacks under runtime authority at controlled context/start/action entry and after waits; do not expose private records or grant clients direct writes. Qualify current-role replay, session reuse/mismatch, two actual waiters, no financial writes and fresh full engine/TD/close/ticket flow.
3. Add explicit sbPosition to newly recorded tournament blinds events using the actual initial SB or the previous recorded BB under frozen lineage policy. Return this recorded field from DB context; a missing legacy dead-SB position still refuses instead of inferring adjacency. Test a live multi-hand dead-SB sequence and exact source qualification.
4. Hand-boundary moves require their own exact actor/request, canonical move receipt, epoch advance and old-runner/entry/table refusal. Do not relax existing canonical guards until the narrowly scoped move bridge and its actual concurrency/rollback tests exist. After this foundation, implement moves then BOTH Edge paths and real Auth/HTTP/WS/UI/pilot.

## Native393 frozen checkpoint — 2026-12-02

Freeze393 normalizedSHA256542a64b241d149eec12674f37cd9de46586bc88127a0e71d16bba4c6c27a601d. Manifest docs/releases/satellite393-native-qualification.json pins the exact new builder and evidence.390/391/392 remain unchanged. New work requires a new migration.

Real392 mismatched Floor/online activation reproduced in ROLLBACK. New authenticated canonical publication derives layout from current Floor seats and records exact tournament table/session/game asset/control epoch. New activation requires matching links; current runner checks canonical session/seat/stacks. Two real parent-row waiters publish one layout/two links/four seats without changing canonical entries. Cached receipt after committed Floor-role revocation refuses; exact role restored. Changed canonical seat before activation and changed physical control epoch before activation/current-runner context refuse with full rollback.

FreshF17 has actual matched Floor and online seats, real forced-complete engine hands, all-table case, explicit TD P3 ruling, real Cashier close and exactly3tickets. FreshF18 has5paid entries on one physical/online table: prior BB busts, hand2 records dead SB position, DB context returns that exact field and hand3 uses it without adjacency inference. Three actual hands/settlements conserve100000chips; source then paused canonically. Missing or wrong position metadata refuses before a new hand. Legacy missing dead-SB position still refuses.

Full-source install preserves1481old owners/ACL,4pinned body deltas and3new functions. Final-install fault atomically restores parent catalog.29private tables haveRLS/no direct client/service access; one new authenticated public API and two private helpers have exact grants.177tests/20files, engine TypeScript with existing vite/client ambient types and scopedESLint PASS. Catalog/control/staticpromotion/credential checks PASS without validator, prior-pin or production-permission changes. Earlier syntax/harness/bundle failures are retained.

NEXT: new migration for actual canonical hand-boundary moves, table/entry/runner epochs and delayed old commands. Explicit placement is required when prior BB disappears from a heads-up table; no guessing. Then BOTH actual Edge/manual and automatic paths, realAuth/HTTP/WS/UI/privacy/reconnect/pilot and fresh final-source journeys. Staff200FAIL, pre03provenance/combinedrestore/finalscopeGO/exactwebroles/ownerUAT remainopen. Native qualification is not production or web acceptance.

##394 implementation plan — canonical hand-boundary moves

- [ ] Native RED: missing op_tournament_move_entry_v1 and real move_player_seat_v4 refusal on F18completed-round fixture, both ROLLBACK. Pin exact source/destination physical+online slots, epochs, completed round and fresh physical revisions.
- [ ] Add private immutable move receipts and retired-zero-binding proofs plus a transaction/backend-bound move context. The authenticated API accepts only actor intent: tour/entry/from+to online table/targetseat/runtime+entry+tableepochs/completedround/reason/request. Resolve canonical physical sessions and revisions on server. Acquire private and canonical v4/v2 request locks before parent/runtime, then canonical inventory/session/table/entry/seat locks; recheck current rights after waits.
- [ ] Allow exactly the existing canonical v4 move writes under the private context: one source physical seat moved, one new destination seat, one entry seat pointer. Retire a busted zero-stack destination binding only with actual prior settlement proof; preserve its immutable snapshot and canonical entry/history. Move the existing online seat row and current binding atomically, increment entry epoch and both affected table epochs. No wallet, chip settlement or historical edit; no automatic dealer/table release.
- [ ] Update review/locked-result/published-result projection validation to accept only genuine immutable retired-zero proofs, retaining full cohort, stack conservation and actual report/ticket contracts. Current live/finished entries still need exact canonical online stacks. Never treat missing projection as zero.
- [ ] Native tests: valid same/cross-table moves, reuse busted slot, two real waiters/one canonical receipt, current-authority loss, stale runtime/entry/table/round, open-hand and partial-round refusal, occupied/foreign destination, old runner and delayed old action, new runner/real subsequent hand, result/three tickets after moves, rollback/fault injection. Whole migration clean install and exact old ACL/body deltas.
- [ ] Freeze/register/commit only qualified source. Follow with explicit controlled placement for the previous-BB-removed heads-up condition, then both actual Edge paths and real Auth/HTTP/WS/UI/pilot; do not call native-only movement a released feature.

## Native394 frozen checkpoint — 2026-12-02

Freeze394 normalizedSHA256c20bc771608bc6ac06edc60b805e6e3f296a9ae1633cd349ffad1dc56700b0ec. Manifest docs/releases/satellite394-native-qualification.json.390–393 unchanged. Source394 has no CR bytes and full-source clean install matches the functional prototype. Later source requires a new migration.

Native F18committedsame-table move reuses a genuine busted-zero slot. Two real waiters produce one canonical v4 move/history/seat receipt and one immutable movement receipt; entry epoch and affected table epoch advance. Actual old runner and entry commands refuse. Missing-role cached response after real parent wait refuses; exact Floor role restored. New runner/entry epoch plays real hands4/5, conserves100000chips and completes the five-entry result/actualCashierclose/threeactualtickets, retaining the retired zero projection and original busted entry.

Native F20fourpaid20k entries run two real heads-up hands, then two canonical moves merge into one table. The singleton intermediate layout refuses another round. The nowempty source keeps no online seats/bindings; its physical session closes via the actual explicit Floor API and old physical-session context refuses. Wallet/ledger/Satellite table digests are unchanged during moves. Destination round2 has four correct entries/tableEpoch3, but the prior HU blind history cannot unambiguously place a new four-player hand. Engine correctly requires explicit TD placement; F20 is paused with that round pending and no second hand. This is the next required feature, not a playable merge completion claim.

Native F21final receipt-insert fault proves exact rollback of entries/seats/sessions/online seats/bindings/epochs/history/seat receipts/retirement. Two distinct Floor actors/request IDs then produce one effective move and one expected stale result. Found and reproduced legacyv2/v3 cached move proof after role revocation; forward v2/v3/v4 cached and final-success checks now use current role. Actual v2/v4 advisory waits revoke-and-restore correctly; valid unactivated canonical move still succeeds inROLLBACK. Current final source also passes a fresh actual bound canonical move inROLLBACK and archived-result/three-ticket recovery.

Full install preserves1484old owners/ACL with9pinned body deltas and5new functions. Final-install fault and late legacy-parent drift refuse atomically.32private tables haveRLS/no direct roles; one new authenticated API/four private helpers exact grants; retired evidence immutable. Catalog/control/staticpromotion/credential PASS; no validator/priorpin/productionpermission changes. Engine/builder unchanged at393;177tests and fullf37CI remain applicable to those unchanged source files. Earlier missing-column/harness failures retained.

NEXT new395: explicit current-authority TD blind placement for an unstarted pending hand, including HU→multiplayer merge and missing prior BB at HU; one immutable position decision, stale/retry/concurrency tests, server context to both real engine paths, no guessing. Then actual manual/automatic Edge, GoTrue/HTTP/WS/UI/privacy/reconnect/pilot/final-sourcejourneys. Staff200FAIL, provenance/combinedrestore/finalscopeGO/exactwebroles/ownerUAT remainopen. No production operation or ownerUAT; GoalACTIVE.

##395 plan — explicit TD blind confirmation before an unstarted hand

Existing Tracker handleSeatTap/handleSeatNumberTap confirms an explicit BTN and abandons its prior suggestion; raw blinds use actual occupied seats. Reuse that intent pattern. On an ambiguous controlled context, current Floor/owner confirms BTN with a reason; server derives SB/BB from the frozen occupied ring, preserving next-live BB advance when its prior position is known. No adjacent-seat guess, arbitrary client chip/card state or position change after start.

- [ ] RED currentF20HU→4 context/builder and absent get/confirm RPC. Add builder tests for confirmed merge, HU previousBBmissing, sparse/dead button, stale/malformed decision and first-hand/unconfirmed refusal.
- [ ] Add immutable placements_v1 and actor/request receipts with no client table access. Private blind_positions_v1 mirrors recorded-lineage derivation; button_positions_v1 validates explicit BTN/current occupied SB/BB and known BB advance. blind_context_v1 reads the exact pending member/expected hand/epochs and prior recorded hand, returns placementRequired/confirmedPlacement and server-valid choices without cards.
- [ ] Public authenticated op_tournament_get_blind_placement_v1(table) and op_tournament_confirm_blind_placement_v1(table,runtimeEpoch,tableEpoch,roundNo,expectedHandNo,buttonSeat,reason,request) require current Floor/owner before/after waits and replies. Confirm only a genuinely ambiguous unstarted latest member; same-key recovery remains available after start; changed intent/position, stale epochs, wrong actor/tour and late requests refuse. Different actors with same exact decision converge on one immutable placement.
- [ ] Forward start_context signals blind_placement_required until confirmed, still honoring pause/break/clock/arrival gates. Real shared builder consumes exact confirmed decision for the expected hand/round/epochs. New private assert_start_lineage_v2 validates actual state/button/config/events against server-derived or confirmed positions in atomic start; keep old private v1 untouched.
- [ ] Native F20 real confirmation/concurrency/current-role waits, missing/forged state refusal, then actual new hand/three survivors/TD result/Cashierclose/three P1/P2/P3 tickets. Add actual HU previousBBremoved fixture, final-request fault/rollback, complete-source fresh install/ACL/body pins. UI/Auth/HTTP/WS remain separate required acceptance.

## Native395 checkpoint — 2026-12-02

Native confirmation, actual merge/HU continuation, current authority/recovery/fault rollback, full clean install/ACL/late-parent drift and engine tests are qualified in docs/releases/satellite395-native-qualification.json. Frozen normalized SHA256 cc66dee3f44d3f81edc51a2bc706a5a8e1efc3a577aea5d4b1aba0d9cbe25999. Earlier 390–394 remain unchanged. Found real wire loss of existing config.blindPlacement; serializer, public projection and authoritative restore now whitelist five public fields and clone independently. Four RED transport regressions now pass; all186engine/adapter tests in20files PASS, engine typecheck with existing vite/client ambient types and scoped ESLint PASS. Stock engine config still has preexisting ImportMeta.env errors.

F20 resumes its exact original decision and frozen round2 through real rounds2/3/4; pending5 then completes against a covering opponent, actual TD result/Cashierclose/three P1/P2/P3tickets, P3redeemed and Floorreceivedseat. 80000chips conserved, no extra hands. F22threepaid20kentries/one-ticketplan: actual priorBB bust inhand1, waiting context atpendingHU2, one server-valid explicit BTN preserving BBadvance, actualhand2 then automaticHU3.60000chipsconserved. Failed receipts preserved; no reset/replayed financial writes.

Full395 install preserves1489oldowners/ACL,two pinned bodydeltas,sixnewfunctions;34privateRLS/no-direct-role tables and0permits. Finalfault and late start-parentdrift roll back exact catalog. Native SQL subject/roles are not realAuth/HTTP/WS/UI. NEXT integrate BOTH actual manual Edge and automatic runner paths and player action/recovery with current epochs, then actual GoTrue/HTTP/WS/UI/privacy/reconnect/pilot/final-sourcejourneys. Staff200FAIL, provenance/combinedrestore, productionproject/catalog/backup/finalscopeGO/exactwebroles/ownerUAT remainopen. No productionapply/merge/deploy/flag/UAT.

##396 plan — actual Edge/manual and automatic runner integration

Use existing private open_round_v1(actor,...) and controlled context/start/action wrappers; do not rewrite frozen390–395 or relax grants. Add only current consumers needed for actual paths. New service-only bounded job enumeration returns existing current Floor/owner runner leases (no lease creation, renewal or takeover). Both manual start and automatic tick use a shared prepare-tick RPC: validate exact actor/session/runtime/table/lease; original start-request recovery before advancing; open next round through existing private all-table barrier; return clock/arrival/placement wait or exact ready context. Never auto-resume clocks or override TD/result barriers.

Player actions keep expected hand/state/entry/runtime/table/round/runner lease epochs captured by the client. Service-only context lookup binds verified JWT player to exact live entry/hand and current runner, returns secrets only to trusted Edge. Commit uses existing controlled wrapper with server-derived runner identity. Authenticated receipt lookup returns only original actor-bound exact payload receipt after current registration/cohort authorization, including committed bust/completed-hand recovery without replaying a write; no private cards. Legal actions must check current player/table rights before returning only legal menu.

- [ ] Native RED for missing service prepare/jobs/action context and authenticated receipt APIs. CLI scaffold396/collision checks; additive current-authority/epoch contracts, grants and atomic native tests.
- [ ] Shared dealTournamentHand helper consumed by existing online-poker-action explicit tournament_start_hand and runTableRunner tournament jobs. JWT expectedActorId is expectation only; derive caller from auth.getUser. Generic play remains on its existing RPCs and bound guards. Automatic runner does not invent/renew a Floor lease. Sanitize errors and telemetry; no deck/private state returned by starts or cron.
- [ ] Explicit tournament_submit_action/get_tournament_action_receipt/legals in actual Edge use frozen entry expectations, real engine and controlled persistence. Current rights/retry/concurrency/rollback and no-hole-card response checks, not just mocks.
- [ ] Actual manual handler and automatic runner source through native service RPC adapter, then real Deno/GoTrue/HTTP/WS and role UI; native injected transports count as component integration only. Use one fresh final-source full journey and retain failures.

## Native396 checkpoint — actual Edge consumers, 2026-12-02

Frozen source e0cb8ab8b3227adc6a4ad2900f8e6968c9cbe34a91c06b971e6ef25295417aa5; docs/releases/satellite396-native-qualification.json pins source/evidence. The existing private open_round_v1 is reused without impersonation, old migration edits or grant relaxation. Two exact pinned legacy scheduler body deltas exclude controlled tables; all1495oldowners/ACL preserved, six new functions,34privateRLS/no-direct tables. Service jobs use only a current actual Floor/owner lease. Neither cron nor helper claims/renews/takes over a lease. Existing Edge gets explicit strict tournament ops; player snapshots pin entry/runtime/table/round/lease epochs and JWT identity stays getUser-derived. Own receipt read works before global disabled gate and returns no private state.

Actual full online-poker-action source executed through a native SQL-backed SDK with modeled getUser: F22 hand4 manual and hand5 via actual automatic runner core, real engine folds/settlements, legals/own-card projection/lostACK/duplicate/conflict/foreign actor checks,60000chipsconserved. Original start receipt after completion does not advance next round. Tournament-only tick keeps four existing generic due tables unchanged; default generic regressions still pass. Actual cron Edge wrapper tests absent/wrong secret401before DB and tournament-only native dry run without writes. This is not real Deno/GoTrue/PostgREST/HTTP/WS/UI acceptance.

Three actual parent waiters revoke current Floor during prepare/player-context/operator-metadata and deny after wait; exact role restored. Own completed-hand receipt exact payload/foreign actor and public metadata privacy native checks pass. Full-source clean install matches prototype; final install fault and late second-scheduler parent drift roll back exact catalog.206engine/adapter/runner tests in22files,14existing nativecreatehandler tests, engine types with existing vite/client ambient types, scopedESLint and actual Deno2.8 check on both entrypoints pass. Earlier adapter/generation/read-probe failures retained; no fixture reset or financial replays.

NEXT real Auth/HTTP/WS and role UI, including current lease heartbeat/explicit confirmation/player intents/automatic timeouts/reconnect/privacy, followed by final-source full linked journeys/pilot. Staff200FAIL, provenance/combinedrestore/correctproductionproject/catalog/backup/finalscopeGO/exactwebroles/ownerUAT remainopen. No productionapply/Edge/cron/flag/merge/UAT.

##397 plan — logical conflicts must finish over real HTTP

Real Auth/PostgREST/Deno testing reached manualhand6 and proved currentFloor role revocation after an actual REST lock wait. A known-stale entry request then timed out10s and its PostgREST backend continued transaction retries. Explicit business RAISE40001 is interpreted as retryable serialization failure; preserve the failed receipt/hand6 and resume, never reset. New397 changes only13exact-pinned Satellite function definitions: replace explicit logical ERRCODE40001 with PT409. Validate every replaced literal is an ERRCODE assignment, exact occurrence counts and original definitions; all conditions/messages/rights/writes/ACL/owners remain unchanged. Genuine database serialization failures are unaffected. Native catalog/exact-body diff and full fresh install/atomic fault/drift tests plus actual HTTP stale-entry/lease/epoch conflicts and original lostACK continuation are required before freeze.

##397 real Auth/HTTP checkpoint — 2026-12-02

Source397 726ac32225807d0de4d6a20d19c0fcf8919491fac89aaff14002b527fe291461 qualifies13exact pinned function definitions/28explicit logical conflict-code replacements only; full clean install preserves1501oldowners/ACL and all body text except those literals; finalfault/last-parent drift rollbackPASS. Real GoTrue2.198/PostgREST14.10/Deno2.8 now run against guarded native127:5551 through a task-only reverse binary loopback transport. No PostgreSQL listen change. Five real logins/getUser/persisted sessions and real refresh pass. Current role revoked during actual REST parent wait denies despite validJWT; restored exactly. Realmanualhand6 resumed after initial timeout, automatichand7 actualcron and actualactions/ownproof/lostbody/duplicates/stale/foreign/spoof pass with60000chips. Original failed start nonce not retained by harness, so no real start-key recovery claim for it.

397 RED real entry-stale40001 loop/timeouts; after patch five actual REST stale conflicts returnPT409 in48–231ms and Edge409745ms, zero writes, no aborted backendloop. Original failure retained. Three new raw SQL Auth fixtures corrected only missing instance and required GoTrue scalar values; no canonical entry changes. Only host binding wraps Deno.serve; auth, SDK, REST, engine and persistence are real/unchanged source.

NEXT398 REQUIRED confirmed bug: actualmanualhand8 starts withkeyA; differentkeyB getsalready_started samehand8. After actual hand8 completes, replay originalkeyB incorrectly openshand9. Saved real-network-396-v1/start-alias-red-v1.json. F22 nowPAUSED/hand9RUNNING with2alive; preserve and finish it, never reset. Bind every ready or terminal start attempt to its first frozen member under existing actor/request lock. New private immutable attempt table should allow multiple keyed aliases per canonical hand without dropping unique canonical start receipt. Current-authority replay remains gated; existing canonical receipts recover; both helper consumers recognize recovered already-started receipts. Cover concurrentdifferentkeys/ready→start race/lostACK/staleepochs/rolewait/no extrahand after completion. New DB work needs398;390–397 frozen. Then WS/UI/timeout/reconnect/pilot and fullGoal acceptance remain.
