# Registration handoff implementation plan

**Goal:** A later receptionist can continue work for the same app registration
without inventing a club member or granting Club Intel access.

**Architecture:** Extend the existing handoff task table with an alternative
V04 intent subject. Keep the existing member APIs and journals unchanged. Add
four scoped registration APIs and reuse the current handoff UI with an explicit
subject type. The V04 intent is stable through waiting, payment and registration;
the note/priority/target-shift label never grants admission or changes payroll.

**Execution:** One writer, direct execution using Superpowers. Owner AGENTS.md
authorizes implementation without routine design approval. No subagents.

**Spec:** V03 in the owner plan dated 05 December; latest unpaid-waiting versus
paid-registered decision. Preserve all Goal0–6/E01–E10/V01–V16 requirements.

## Constraints

- No early `club_members.player_user_id` enrollment or matching by name.
- No existing migration edits, old task/event rewrite, money/quota/seat or
  external notification writes. Current member RPC definitions stay unchanged.
- Pending CRITICAL migration only; final composition/release approval still open.
- New isolated clone of owned BT; never replay existing registration or payments.

## Work and verification

1. Reproduce absent registration handoff API and absent action in result cards.
   Add registration-subject UI tests first: exact scope, separate durable journal,
   lost-ACK GET-only recovery, wrong-subject rejection and permission eviction.
2. Add a CLI-created pending migration. Extend `member_handoff_tasks` with nullable
   `buyin_intent_id` referencing existing private V04 intent; enforce exactly one
   member or intent subject. Preserve old columns/data and table RLS/ACL. Add a
   scoped index and exact parent/catalog/collision guards.
3. Add create/transition/list/get registration APIs, reusing the same tasks,
   events, actor/request advisory lock, row lock, revision/assignee rules and
   actor-only immutable receipt recovery. Resolve the club/intent on server;
   validate current session/role and API HOLD before and after all waits/writes.
   Bound paged reads and scope their cursors. Keep original four APIs unchanged.
4. Parameterize the current `MemberHandoffPanel` for member versus registration
   subjects, retaining exact member RPC/journal compatibility. Mount it for V04
   intent-backed result cards. New registration copy distinguishes this work
   from member history. Pass lost-authority callbacks to clear the Reception desk.
5. Run old and new related tests, app typecheck and serial build. Native verify
   exact guards, transactional rollback, existing rows/functions, immutable
   recovery, wrong actor/club/intent, race/retry, after-wait revocation and HOLD.
6. Genuine Auth/App: same existing paid request, receptionist A creates work;
   simulated lost ACK then read-only recovery gives one task/event. A later
   receptionist B searches the same VINQ, claims/completes exact task. Check
   non-assignee/foreign/revoked denial, one effect and no membership/money changes.
   Keep actual overnight proof from the unchanged source request. Do not claim
   same-name/profile proof while the synthetic customer has no profile.
7. Commit/push only this scope, update Draft1896, source order/recovery, original
   40-row ledger evidence and handoff. No release or full V03 completion claim.

## Review focus

Null member IDs must never reach the old member writer. Historical member event
receipts lack the new nullable column and must still recover. Registration
journals survive the result row changing from waiting intent to paid registration
because their identity stays the original intent UUID. An endpoint HOLD must also
stop these new APIs; adding the column must not weaken old RLS/ACL or immutability.

## Verified scoped result — 2026-12-09

Registration cards now reuse the existing handoff panel with the original buy-in
intent as subject; no member creation or Club Intel entitlement is needed. The
legacy member RPCs, journal shape and historical receipts remain compatible.
A pending migration adds one nullable subject column with an exclusive subject
constraint, four authenticated APIs and a private actor helper. The dedicated
endpoint HOLD preserves every row and the original full39 HOLD also stops the
new workflow. This is source/local qualification, not production release.

Evidence root: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v03-registration-handoff-20261209.

- AA RED retained; AD 35/35 related unit tests pass. AJ app typecheck and AN serial
  full app build pass. Current frontend bytes are bound to those results.
- AM seven native guard/install checks preserve all 380 original business tables,
  1,506 rows and 4,653 old function definitions/metadata. BC reruns the versioned
  native regression with retained runtime tasks: 30 checks pass, outer rollback.
  AU eight HOLD/metadata checks pass. Five new function bodies are pinned.
- AP retains its overall harness failure but its genuine Auth audit-wait
  revocation rollback and two-actor row-lock/claim race pass. AT independently
  passes five scoped App/Auth checks, including fresh real localStorage reload,
  GET-only recovery after lost ACK, tenant/revoked-parent data eviction and HOLD.
  The earlier AQ primary command recovery was explicitly seeded from the exact
  recorded command; fresh AT browser durability is separate actual evidence.
- AZ/BA/BB use a new isolated TEST club and genuine buyer/staff profiles. The
  one-club-per-owner rule rejected the first fixture setup, so a new TEST owner
  was created; the rule was preserved. Same-name unlinked member and app request
  stay distinct. The unpaid request has a real handoff before money is recorded.
  Actual Cashier UI records 510,000 once; one commit/registration/quota/movement,
  no seat entry or member link. The waiting result becomes registered while the
  same intent/task/journal survive. Later receptionist B finishes that task at
  revision 3 with three named actor events.
- BA remains FAIL_RETAINED: four business stages passed, the final task already
  committed before an assertion classified blocked welcome-email/vitals calls
  as failures. BB resumes read-only against those exact effects and passes the
  current buyer receipt and B App view. Neither auxiliary call was forwarded;
  no payment, registration, acceptance or task write was replayed. Earlier
  selector/preflight failures are retained and are not called whole-run passes.

Continuity intent 2b40fb11-82dc-4abb-91db-4b2e9a9f6d34, task
44d7093f-743f-47d1-880c-09cbb4d229a0, registration
7ba5353b-cf4a-4681-8e6c-60e62ee52ae4 are in the owned DB clone only.
Original overnight request 18e2c1d6-f8e6-4a5c-95fa-45b8171bbcd1 and its
510,000 payment stay unchanged; its actual next-day proof remains a separate
qualified lineage. DA and DB helpers are stopped, native owned cluster retained.

Remaining: final canonical64/420/421 plus V04 composition, current required CI
(schema baseline retrieval failed before tests on parent 942), recoverable
release backup/catalog and exact CRITICAL approval, pre-member identity images/
CCCD, owner-to-late-staff inbox and all remaining original acceptance criteria,
production revision/screens and owner UAT. No new production or provider write.
