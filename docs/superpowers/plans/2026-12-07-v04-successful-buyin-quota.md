# V04 Successful Buy-in Quota Implementation Plan

> For the continuing writer: use `superpowers-workflow` and its executing-plans reference, one task at a time. Keep one writer. This is a design/implementation checkpoint, not runtime acceptance or production approval.

**Goal:** Award prospective free-rake slots only when a buy-in is fully funded, while preserving old price promises, money history, partial receipts and late-bank reconciliation.

**Architecture:** Separate a pre-registration/quote from the final immutable registration. Record money when actually received, then allocate existing receipts to the final buy-in atomically with its quota award. Do not copy received money into a second incoming movement or edit old movements to attach a registration later.

**Tech Stack:** Existing React/TypeScript, Supabase Auth/Edge/Postgres, cashier ledger and controlled pending migrations. No new external service or dependency.

**Spec:** `D:/Quy trình/deliverables/VBacker-nghiem-thu-van-hanh-va-ma-nguon-mo-2026-12-05.md`, V04 and its V05 dependency; retain all Goal0–6/E01–E10/V01–V16 criteria.

## Verified constraints

- Current `cashier_create_app_registration_v1` freezes the discount into `price_snapshot` and increments `free_rake_used` before money is received.
- `cashier_paid_registration_guard_v1` rejects changes to an existing server-priced registration, including while pending. Do not remove that protection to reprice old registrations.
- `cashier_record_cash_buyin_v1` rejects money above the current remaining total. The verified-bank path separates received and applied amounts and exposes surplus. Preserve these legacy contracts.
- Existing till and cashflow reports, refund requests, registration confirmations and revenue producers depend on movements/price snapshots. A quota-only patch is insufficient.
- Preserve legacy pending free-rake promises and their existing quota accounting. Do not release/decrement them by guessing that an unpaid promise is disposable. New behavior is prospective and gated.
- No production DB/Edge/flag activation, historic backfill or runtime PASS inferred from this document.

## Proposed protocol; create and verify every new name before use

The names below are proposed new objects, not claims about the current catalog. Reserve migration names through the installed project workflow and check collisions. Inspect actual column types, CHECK constraints, grants, owners, function hashes and lock order first. Preserve every existing movement purpose; never replace its constraint with a shorter guessed list.

1. A private intent binds club, tournament, player, request identity, source, server quote/version/hash and maximum accepted total. A unique active identity prevents two pending intents or an intent plus an existing active registration for the same player/tournament.
2. The quote shows the full standard fee ceiling and explains that the discount is determined at successful buy-in. No `free_rake_applied=true` promise or slot consumption at this stage. Persist genuine player's acceptance of the exact server quote before funding. An arbitrary caller-provided acceptance boolean or actor ID is not evidence. For an unverified/changed quote, use needs-review/requote; do not fabricate consent or silently raise the cap.
3. Cash/bank receipt commands record one immutable cashier movement at the actual receipt time, linked to the intent. Proposed deposit/change purposes and an intent FK require an additive, guarded migration. The till sees the receipt immediately; an unapplied deposit is a liability, not rake or revenue.
4. Private immutable allocations link portions of existing receipt movements to the final registration. Do not update `registration_id` on a historical receipt, duplicate an incoming movement, or use a synthetic payment to satisfy the old confirmation guard.
5. A private allocator has two real callers: cashier cash-receipt and trusted verified-bank receipt. Under the tournament/intent locks, it derives the payable total from the accepted quote, current eligible quota and server rules. It only awards when available verified funding covers that total. The registration is inserted once with the final immutable price snapshot, allocations and unique quota grant in the same transaction.
6. Existing payment-total reads/confirmation guards must understand those allocations for the new cohort, while retaining unchanged results for legacy registrations. Bind each allocation to one club/player/intent/registration and bound its sum by its original receipt. No client-supplied total, winner or recipient decides money.
7. Actual incoming surplus remains an explicitly unallocated liability. Cash change/return needs its own authorized, idempotent outgoing ledger fact; bank surplus uses reviewed bank reconciliation/refund. Do not silently classify surplus as rake, auto-credit a wallet, claim cash was returned or discard received money.
8. Once the buy-in commits, keep the existing paid→seating path and its failure containment. A paid buy-in may await seats; do not give back/reassign its quota merely because seating or push delivery fails. Reuse the server-owned receipt outbox; do not restore browser notification INSERTs or synchronous push in money commits.

## Concrete arithmetic oracles

Use owned fixtures: buy-in500000, rake50000, service10000; standard ceiling560000 and discounted payable510000. These are test values, not production prices.

| Case | Required outcome |
|---|---|
| Twenty online intentions, no payment | Zero new awards; no rake booked; existing legacy counters unchanged |
| Partial receipt200000 | Drawer/bank receipt recorded once; no quota award or final price/seat invented |
| Funding reaches510000 with a slot | One immutable final registration510000, one grant, received facts conserved |
| Funding510000 with no slot | Keep verified510000 and pending50000; no fictitious full payment, quota or price increase above accepted560000 |
| Received560000 with a slot | Final applied510000; explicit50000 surplus/return liability, not extra rake |
| Two eligible completions at19/20 | Exactly one discount; the other follows its accepted ceiling/funding state; no shared slot |
| Lost reply/retry/same request | Same receipt, allocation, registration and award; no new monetary fact |
| Late verified bank callback | Derive amount/club from trusted stored bank facts; one receipt; route changed/expired consent to review |

## Task 1 — freeze the actual contract and source closure

- [ ] Read `20270115000003_cashier_tour_money_v1.sql`, actual native definitions and later overrides of cash/bank/confirmation/refund/report functions. Compare body hashes with body hashes, not full-definition hashes.
- [ ] Trace `tournament-register/index.ts`, `TournamentRegisterModal.tsx`, receipt/status Edge routes, cashier worklist/lookup and public confirmation paths. Record each consumer of registration ID, reference, `total_pay`, `price_snapshot` and paid sums.
- [ ] Capture only schema/function metadata for relevant tables. Never print push-function bodies or secrets. Do not use the dirty PT421 checkout, rejected overlays or retained denied controller as a shortcut.
- [ ] Write failing native arithmetic/admission/conservation cases against an owned clone. Reuse the known early-consumption finding instead of repeating it as new progress.
- [ ] Finalize the lock order from those actual writers. In particular, verify bank-row versus tournament/intent locking; never introduce a tournament→bank cycle against a legacy bank→tournament path. Recheck actor, club and referenced context after every wait.

## Task 2 — prospective funding and atomic allocation, default OFF

- [ ] Add the smallest additive guarded schema for intents, quote acceptance, receipt association, allocations and unique quota awards. RLS and private grants must follow existing patterns. Preserve old ledger CHECK values and immutable history.
- [ ] Add private conservation/admission helpers only with the actual cash and bank callers in this task. No unused abstraction or API that trusts a client total.
- [ ] Implement receipt-before-allocation accounting and final immutable registration insertion. Support partial funding and explicit surplus as in the table. If an existing report cannot distinguish deposits from revenue, update and test it before enabling the cohort.
- [ ] Add a dedicated prospectively enabled setting. Old active registrations continue through the old contract. When enabled, prevent the old service entrypoint from creating new price promises outside the new intent flow; do not strand old registrations or change their quotes.
- [ ] Test owner/cashier/nonoperator/other club, same-player double click, different request keys, revoked membership during lock wait, bank callback replay, oversubscription and all four conservation balances: received, allocated, returned and still-unallocated.
- [ ] Test quota loss and registration/allocation failure rollback together; a failed financial commit must not consume a slot. A later seating/notification failure must not erase committed payment/award.
- [ ] Commit only after native behavior passes. Do not apply on production or mark V04 complete.

## Task 3 — actual app/cashier and bank routing

- [ ] Update the existing registration Edge route and modal for a versioned intent/quote response; don't pretend an intent ID is a legacy registration ID. Keep legacy response parsing and old receipt access explicit.
- [ ] Show pending funding, exact accepted cap, possible discount and final applied price separately. New quote/consent must be required when its agreed terms change; don't turn a network failure into a new request.
- [ ] Add intent rows to the existing cashier worklist and pass the same identity from customer→cashier→final registration/seat receipt. Retain old registration rows and historical exact-amount handling.
- [ ] Expose received/applied/remaining/surplus correctly. Do not tell staff to collect the old quoted amount after a server decision without showing the current verified result.
- [ ] Update trusted bank routing for the intent reference, with exact-once bank receipt ownership shared with legacy routing. Unverified, late, insufficient or ambiguous transfers stay in the existing reconciliation path; don't manufacture a match.
- [ ] Verify actual genuine Auth/SDK/REST/DB/browser journeys, not only mocks. Reuse stable older card/printing proofs only where their dependencies still match.

## Task 4 — V04 acceptance and V05 handoff

- [ ] Qualify18/20,19/20 and20/20 with actual simultaneous cash/bank callers; include partial payments, receipt loss, retry, change due, bank surplus and legacy promised-free registrations.
- [ ] Reconcile till, bank receipts, deposits/liabilities, applied buy-in, rake/service, change/refund and owner report. Do not clamp or overwrite a history value to make totals agree.
- [ ] Verify customer and cashier displays and the same canonical seat receipt. Notification creation and actual recipient delivery remain separate criteria; a private outbox alone is not delivered notice.
- [ ] Carry source hashes, migration bytes, flags, rollback/hold instructions, actor/tenant evidence and exact final web revision into the ledger. Then V05 may run its100 accounts/tally/inbox latency and late-app-open cases.
- [ ] Compensation holds new-cohort writers while retaining all funding, allocations, awards, accepted quotes and compatible readers. Turning a flag off must not send allocated registrations through readers that ignore their funding. Never automatically restore an incompatible vulnerable body or delete accepted history.

## Completion remains unproven

This plan does not close V04, V05, the full goal, a financial release approval or a production deployment. The next action is Task1's actual source/catalog closure, followed by executable Task2 with both funding callers and meaningful native tests. Do not substitute a counter-only patch, dropping partial receipts, unsupported-bank fallback or a fixture-only happy path for the requested workflow.

## Task 1 checkpoint — actual native source closure

The owned `vinpoker_fnb304_chain_20261207fp` catalog has been captured without invoking money functions. `scripts/ops/v04-successful-buyin-preflight.sql` is an executable **owned-native, read-only** prerequisite:26 function-definition hashes and14 existing movement constraints must match. A negative control changes only a test input expected hash and is rejected; the unchanged source passes with `transaction_read_only=on`. Its success label explicitly says new V04 is not installed. This is not a production contract or new-cohort runtime acceptance.

The extra dependency closure includes cashier till closing/adjustment/issues, Multi-day payout preview/overlay and private Satellite funding/source fences, in addition to the13 primary registration/payment/confirmation/refund/report functions. A change that teaches the cashier about allocations but leaves those consumers unable to recognize the same paid receipt is incomplete. Retain their source fences: any rejection needs the normal versioned contract and new/legacy-cohort tests, not a weakened guard or a hash substitution merely to get PASS.

The current movement purpose CHECK allows only `buyin`, `refund`, `drawer_adjustment`; its shape CHECK requires a registration for `buyin`. Therefore an intent receipt cannot be mislabeled `buyin` or inserted by omitting a registration FK. An additive purpose/shape change must preserve every old allowed case and then prove till, deposit liability, allocation and refund conservation. `applied_amount` is bounded by the actual amount, and movement history stays immutable.

Actual bank authority is stricter than the boolean argument: `p_auto_confirm` is only an admission signal. The current function reads an enabled configured system actor, validates stored `provider='sepay'`, nonnull `api_verified_at`, positive incoming amount, unmatched status, unique active receiving-account club and current cashier authority. It parses the reference from stored transaction fields. New intent routing must preserve these checks and the existing bank-row lock ordering; do not trust an uploaded proof, caller amount, reference text or boolean as verification.

Evidence: external `v04-actual-catalog.json`, `v04-reader-closure.json`, `v04-preflight-input-contract.json`, `v04-preflight-verification.json`. They contain metadata/explicitly selected cashier definitions, never push-function bodies or tokens. Remaining Task1 work is exact consumer/grant/lock integration into the implementation; do not repeat the known early-consumption test or stop at another status-only preflight. Continue to Task2's executable gated schema and both real funding callers, with the reader closure and native conservation tests traveling with the change.

## Manual bank funding checkpoint — backend foundation, UI still open

Pending `20261208050000_successful_buyin_manual_bank_recovery_v2.sql` adds one human-only resolver for a selected **buy-in intent**, not a fabricated registration ID. It does not replace canonical SePay225/226, grant the service router to humans, initiate a bank transfer, or change automatic confirmation settings. The command has ten exact fields: workflow, actor, club, tournament, buy-in intent, original bank transaction, expected amount, request UUID, reason and evidence. The amount is a snapshot comparison; the stored verified incoming transaction supplies the recorded amount.

The resolver reuses the existing money-command journal, actor-bound immutable receipts and club/request mutex. Read cannot overtake an in-flight command. Cancellation tombstones only this uncommitted human command, never the actual bank transfer or independent automatic routing. Lost ACK must recover the same command. A prior bank movement from another command/actor is a rejected match, never a second payment or a claim that the current human wrote it.

Record requires current cashier authority, unique active receiving-account club, verified SePay incoming money, unmatched bank status and the existing V04 accepted-quote/gate/expiry/allocation rules. A missing reference can be explicitly matched with reason/evidence. Another VINQ, malformed/multiple VINQ or any legacy VINREG/REENTRY/FNB prefix stays in review. This includes malformed legacy tokens: a native counterexample showed that the old parser returned NULL for a truncated legacy token, so NULL must not be treated as proof of a missing reference. The failed TEST DB and original movement are retained.

Bank-row → tournament → intent ordering matches the automatic writer. Actor authority is rechecked after waits, and receiving-account scope is checked again after the core writer returns; a changed account scope aborts the whole transaction, including new money and its command receipt. Original bank history and allocation/quota conservation remain in the shared producer.

Scoped evidence under `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v12-digest-ai`: LA missing-RPC RED and malformed-legacy counterexample; LF native genuine GoTrue/SDK/PostgREST manual partial funding, exact recovery, cancel tombstone, invalid actor/tenant/verification/reference cases, manual-versus-service same-bank overlap, final510k/one registration/one waiver/no seat. LM/LH/LI cover actual observed bank/tournament lock waits with live role/account-scope changes. LG missed the short observation window; LJ exposed observer SQL quoting/cleanup defects and was stopped with its owned services cleaned up. Those harness attempts are not runtime PASS. Check their terminal reports and source manifest before carrying them forward; these are synthetic owned provider-verified fixtures, not real provider transport or browser proof.

Remaining manual-path acceptance:

- Implemented candidate read + cashier UI, still pending release: `20261208051000_successful_buyin_bank_candidates_v2.sql`, `BankFundingPanel`, the shared money journal and parent workbench. The reader exposes verified/unmatched/unallocated original rows from exactly one receiving-account CLB, with literal search and pagination; conflicting references remain outside this path. New incoming funding readiness is separate from bank-return permission and needs a verified enabled main worklist. It needs no cash till. Role/session/quote/funding-context changes reset the review.
- Scoped native/browser evidence: LN genuine Auth candidate/tenant/query/gate-OFF read; LO actual100k manual UI commit with lost ACK, same-command reload, pending other-tab exclusion and gate-OFF candidate review. LO then caught a readiness race before410k (zero second movement). The original100k is retained. LP continues that exact history and records410k through the corrected UI, loses ACK after actual commit and recovers the same UUID:510k applied, one registration, one last waiver, zero seats. LR changes only the repeated-active-tour guard after LP, shows the same510k in both quote and canonical waiting-seat worklist at390/1440px, and proves business/bank fingerprints unchanged. The guard-only source bridge is explicit; do not call LP a byte-identical final build or turn synthetic provider rows into real bank transport proof.
- 109 focused tests cover the shared journal, candidate panel, intent workbench and parent. Current source typecheck/build and relevant guards must remain qualified. Repeated active-tour tapping had cleared the main worklist without restarting its effect; RED test and LR browser show the corrected behavior. Automatic candidate polls preserve a reviewed unchanged row, but changed original data removes the selection; failed readiness is visible instead of a silent callback.
- Qualified since this checkpoint: LS true cancel-versus-record overlap and native OFF recovery; LT actual browser lost-record/read-ACK recovery while OFF; LU current20 mixed-entrypoint two-player quota18/19/20 and late receipt-save rollback. See the external ledger checkpoints; retain their synthetic-provider/selective-baseline scope. Final-source actor/session replacement, expanded cross-tab journeys and full canonical chain remain open.
- Prove current final-chain/legacy-cohort compatibility and full monetary reconciliation; the scoped backend checkpoint does not close Task2/3/4, V04, V05, production release or the full goal.

Pending filename correction: manual46000 → `20261208050000` and candidate47000 → `20261208051000` because minute60/70 were invalid. Manual SQL bytes are unchanged; `v04-lo-migration-path-map.json` retains the old-name evidence bridge. All20 pending V04 filenames now have valid timestamps; these are not final promotion versions or permission to apply production.

Do not repeat setup money blindly: LO's first close-shift request timed out at10s and the actual shift remained open with no active writer. The retained test shift was later closed with a longer **setup-only** wait and book balance; physical cash count and close performance remain unqualified. PostgREST schema startup also exceeded the original harness readiness window. Both failures are retained; neither the product's monetary timeout nor its safety guards were relaxed.

## Legacy bank compatibility — canonical225/226 counterexample and forward fence

LV installs unchanged canonical112/225/226, all20 pending V04 migrations, then canonical221/232 on the declared selective FP baseline. This25-file chain applies, but is not an empty/full canonical Supabase installation. Genuine GoTrue customer/service funding commits510k through V04. A genuine cashier then sends an extra100k via actual `cashier_sepay_intent_v1`225 → `manual_confirm_bank_transaction`226. The old writer reports partial100k/remaining410k, creates a legacy buyin movement and marks bank matched. The customer intent receipt still says510k; `private.v04_registration_paid_v1` rejects the mixed history. Preserve LV and both observations: the first harness wrongly expected the customer receipt itself to throw, so its failed assertion is retained rather than labelled a passing run.

New pending `20261208052000_successful_buyin_legacy_bank_fence_v2.sql` is a CLI scaffold reserved after current20. It requires exact canonical226 normalized definition hash and one exact insertion anchor. After the original actor/club checks and bank/registration locks, it rejects an explicit V04 funding marker or private commit with `v04_registration_requires_intent_workflow`. No ledger backfill, history rewrite, new public API, privilege grant or flag change. Everything outside this guard, owner, EXECUTE ACL and search_path is verified identical. Duplicate/wrong-parent applications fail before changing the function. Compensation retains this fence while V04 history exists; never restore the vulnerable old writer over allocated registrations.

LW independently installs the same declared25-file chain plus this new fence. Native genuine cashier wrapper/direct-call tests reject the extra bank100k without movement or bank matching; same-command retry and receipt recovery preserve the rejection; foreign actor is denied. Legacy promise is created through the actual service router while V04 is OFF, consumes the final reserved waiver, and is paid510k through225/226 after switching ON. New customer on that same tournament pays560k through V04, no second waiver. Legacy frozen snapshot and total stay unchanged. Owned Auth/REST services terminate. Evidence: `v04-lv-source-chain.json`, `v04-lv-result.json`, `v04-lw-source-chain.json`, `v04-lw-result.json`, `v04-legacy-bank-fence-checkpoint.json` in the external evidence directory above.

Next: qualify old/new bank-writer overlap and current authority after waits for this narrow fence, then versioned Satellite/Multi-day source contracts. Do not replace their hashes merely to pass. Whole canonical install, final browser/user-session matrix,100app/200staff/full-day, provider/notification/physical tests, final same-revision web UAT and approval remain open. App code is unchanged here; prior UI/unit/build evidence is scoped to unchanged app sources. No production apply/merge/Edge/flag authorization is implied.

## Post-wait authority — observed overlap and second forward fix

LX (owned LW clone) observes both actual REST writers waiting on the same original bank row, with blocker graph linking both to the owned lock. Old225→226 rejects the V04 target; the current V04 producer records that100k once for its own new quote. No legacy movement is added to the paid V04 registration. A second observed bank wait followed by real cashier-membership revocation returns actor_not_allowed; recovery while revoked is denied, bank stays unmatched/zero movement. Restore only the exact original TEST membership row.

LY independently clones LW and exposes a later authority gap in the unchanged legacy priced branch: after the bank/registration locks and first authority check, a partial payment waits on the tournament. Revoke its actual cashier membership during that observed wait, then release the tour. Canonical226 still creates100k legacy buyin/matches bank while current authority is false. Keep LY history and revoked TEST membership as the counterexample; do not repair or rerun it as fresh data.

CLI-scaffolded pending `20261208053000_successful_buyin_legacy_bank_wait_authority_v2.sql` requires exact052000 function hash and one tour-lock anchor. It rechecks current cashier authority immediately after that lock, before legacy movement insertion. LZ is another independent LW clone plus53000: same genuine Auth/SDK/REST tour-wait/revocation now returns actor_not_allowed with zero movement and unmatched bank; revoked recovery is denied. After restoring exactly the original membership, the original command still recovers its immutable rejection; a distinct newly authorized command on the same untouched bank records100k once. Outside the insertion, owner/ACL/search_path and body are identical; wrong-parent/duplicate applications reject without mutation. All owned service handles terminal. No app or historical migration edited.

MA fresh declared FP +112/225/226 +22 pending V04 +221/232 installs27files successfully; this remains selective-baseline qualification, not the full canonical Supabase chain. Evidence: `v04-lx-result.json`, retained `v04-ly-result.json`, `v04-lz-result.json`, `v04-lz-recovery-positive.json`, `v04-legacy-bank-wait-authority-checkpoint.json`, `v04-ma-source-chain.json`. Next work is versioned Satellite/Multi-day contracts and remaining broader criteria, without repeating these unchanged bank/tour-wait cases. Required isolated CI on13ce fails before tests because the pinned owner pre03 schema artifact is unavailable; preserve that gate and do not substitute a post03 baseline.

## Versioned Satellite classifier — scoped native qualification

MD (clone of selective MA) reproduces the missing consumer: genuine Auth/SDK/PostgREST legacy510k and V04 560k payments followed by Floor open/seat confirmations produce two registrations/entries in the same session. Legacy is READY; V04 is NOT_READY/payment_movement_mismatch despite the canonical paid helper reporting560k. The classifier sums only legacy buyin movements. Preserve MD unchanged as RED; MB inventory exhaustion and MC single-owner23505 setup failures remain separate retained artifacts.

Pending 20261208054000_successful_buyin_satellite_classifier_v2.sql (CLI scaffold20261208022710, ordered after053000) adds a private versioned classifier. The unchanged legacy classifier handles historical cohorts. V04 validates commit/intent/registration and allocated movement scope, uses the existing paid helper, and retains original snapshot, refund, entry and seat reconciliation. Gross surplus never contributes to pool/fees. No API role receives EXECUTE, no ledger changes or public consumer promotion occur. Before promotion it can be removed by dropping this new function; preserve history and hold intake during investigation.

ME reruns the same source regression against v1 (RED) and v2 (GREEN): V04 pool500k/fee60k and legacy pool500k/fee10k. MG preserves all12 legacy classifications exactly, rejects wrong-parent and duplicate applications before changes, retains immutable allocation enforcement and unchanged money fingerprint. MF genuine Auth/SDK/PostgREST pays a new unseated560k registration, requests refund, completes560k once and replays: classifier transitions payment_unconfirmed → refund_unsettled → REVERSED/full_refund_reconciled; one outgoing movement and no entry. Services are terminal. Evidence: external v04-satellite-classifier-v2-checkpoint.json, regression source supabase/pending-tests/successful_buyin_satellite_classifier_v2.sql.

This is a private classifier checkpoint, not public Satellite preview, cutoff/award-lock, HTTP/UI or whole V04 acceptance. Next promote actual versioned consumers, include allocation/deposit identity in revision and unmatched/late funding semantics, qualify old/new cohorts and refunds through public screens, then close Multi-day sources. Do not simply change source-fence hashes. Required isolated E2E onbc722 failed at schema-only baseline download; other runtime jobs completed successfully. Keep final catalog/approval/web and all Goal0–6/E01–E10/V01–V16 obligations open.

## Public Satellite source contract — real HTTP preview and lock

Pending 20261208055000_successful_buyin_satellite_source_contract_v2.sql (CLI scaffold20261208023517) promotes the existing public preview ABI to the versioned classifier, preserves actor checks/lock ordering/owner/ACL/search_path and binds immutable V04 deposit/commit/allocation identities to its v2 revision. A private helper is shared by v1 diagnostic and v2 lock previews. No V04 evidence means the entire legacy response and revision remain identical. The movement trigger resolves V04 deposits by their intent, preserving old registration/adjustment behavior. Existing unmarked V04 deposits are interpreted against the explicit cutoff; no history is backfilled. Unallocated or surplus gross money never adds to pool/fees. Retain the contract while V04 locked plans exist; hold intake before remediation, never restore a legacy-only preview over these facts.

MH reproduces NOT_READY/payment_movement_mismatch through the actual public SDK/PostgREST preview after real V04 payment and Floor seat. MI/MJ/MK continue only the journaled state: preview now pool500k/fee60k; another100k remains unallocated and changes revision; real close_buy stamps cutoff; stale preview cannot lock; current preview creates one immutable plan and replay returns it. Release gate initially refuses the new TEST club normally, then its actual local allowlist is configured only in isolated clones and restored exactly. No gate function/stub bypass. MJ incorrectly expected late cash acceptance; product correctly refuses intent_requires_review. MK proves that refusal and a verified synthetic late bank pending_review/unmatched/zero movement, stable locked revision/pool and no extra entry. Provider fixture is not real bank proof. Original MI/MJ failures remain, MK empty singleton setup failure is retained, all services terminal and local temporary gate/settings restored.

ML genuine Auth/SDK/PostgREST creates and seats a legacy cohort and proves the entire public preview response, including revision, identical before/after055000. MM proves wrong-parent/duplicate rejection and preserved owner/ACL/search_path/definer. A separate native rolled-back trigger test stamps late and rejects mismatched intent scope; this is not evidence that public cash/bank producers accept late funds. The public producers correctly hold/refuse them. Source postcheck validates the committed500k/60k snapshot,660k open deposits versus560k allocated and100k liability, with no movement for the late bank. Evidence: external v04-satellite-public-source-checkpoint.json and source supabase/pending-tests/successful_buyin_satellite_source_contract_v2.sql.

Still open: exact receiving browser/role, expanded public refund/authority/cutoff concurrency and bank-provider cases, Multi-day closure, full canonical final install, release approval and owner web. Prior classifier refund proof retains its private scope. Keep every broader V04/V01–V16/Goal0–6/E01–E10 requirement.
