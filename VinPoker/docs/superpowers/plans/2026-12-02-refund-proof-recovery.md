# Cashier refund proof recovery implementation plan

**Goal:** Recover the exact server refund outcome after a lost response, worklist removal or reload without creating a second payout.

**Architecture:** Keep the actor/club/tournament-bound refund intent outside selected-row state. The existing refund ID remains the global business idempotency key. Add a caller-bound pay/read RPC that delegates money changes to qualified385 and returns a server-validated, coherent paid proof; no client financial calculation or automatic retry. Cash refunds bind the original till shift. A durable journal precedes every dispatch and survives row removal/reload.

**Spec:** Goal0–6/E01–E10 plan and the observed `refund-main-ui-v2.json` failure; project AGENTS/code.md/SHIP_AND_TEST. CRITICAL source preparation only; no production activation.

**Files:** new migration386 after collision check; `src/lib/cashierRefundIntent.ts` for scope/proof/journal validation; `src/components/cashier/CashierRefundRecovery.tsx` for persistent channel; minimal `TourCashierWorkbench.tsx` integration outside the worklist; focused native/SDK/UI tests and release notes. Reuse existing context deadlines, Web Locks, Supabase client and design tokens. No dependency or broad shared mutation gate changes.

- [ ] Write failing native contracts for caller/club/tour/registration/refund binding, one paid proof, till binding, two Cashiers, late revocation and rollback. Reproduce missing new endpoint before implementation.
- [ ] Scaffold386 using the installed CLI; guard385 definitions and new-object absence. Implement one coherent proof read plus pay/read resolver, with current role checks after waits and whole-function rollback on late denial. Preserve385 money logic and all source history.
- [ ] Write failing journal/proof and UI tests: durable save before send; worklist removes selected row during lost ACK; same business key read/retry; reload read only; actor/club/tour/session change suppresses old data; malformed/denied proof never settles pending intent.
- [ ] Implement a default-OFF refund recovery flag and persistent component outside selected-row/worklist state. Pending recovery does not depend on the registration remaining in the queue. Display actual server outcome if another Cashier won; never assert the caller's proposed split/reference was used without matching proof.
- [ ] Qualify real authenticated PostgreSQL concurrency and actual Main/Ops/Auth/REST/Realtime flow. Use remaining paid A2/A3 fixtures; preserve earlier three paid refunds and failed artifacts. Verify all historical source hashes and CRM1/1/2/4.
- [ ] Run affected checks once on final source, prepare Draft PR and safe rollback/restore scope, record SHA/evidence/remaining cases. Keep Goal open.

The separate dependent Floor package must add a narrow production UI gate and fix Floor reader/lifecycle revocation. Do not enable every Ops money action or claim the current preview-only configuration is production qualification.
