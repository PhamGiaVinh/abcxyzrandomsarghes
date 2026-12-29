# F&B shared print configuration and audit implementation plan

Implement sequentially with Superpowers executing-plans; one writer, no delegation.

**Goal:** Finish V07 with shared per-club/per-point copies, routing and durable print/reprint evidence while preserving paid order and stock records.

**Architecture:** Existing FnbReceiptDialog/readFnbReceipt remain the receipt consumer. Add private server configuration with immutable revisions, then scoped print jobs/events using frozen server order/config snapshots. Never equate browser printing with printer delivery or confirmed paper.

**Spec:** D:/Quy trình/deliverables/VBacker-nghiem-thu-van-hanh-va-ma-nguon-mo-2026-12-05.md, V07. Existing Draft1872 d5a9166dc is the base; this branch is stacked and not main-ready.

## Constraints

- CRITICAL: prepare source, isolated TEST and Draft only. No production apply/merge/Edge/flags until exact approval.
- Preserve current money, paid-line inventory snapshots and source-attribution functions. Additive APIs only; no alteration of old migration files.
- Owner configures; current F&B cashier reads. Real server actor and tenant checks on every request, including retries after revocation.
- Copy identifiers are numbers1–4 in configured order. Names1–60 characters, destination1–80, optional printer label1–120. Labels are routing metadata until a real transport exists.
- Use existing dependencies. No printing library, agent installer, network printer experiment or external code bundle.
- Existing F01 and receipt67 tests remain valid only for their source/dependency scope; no physical-print claim.

## Tasks and current evidence

- [x] Reproduce missing server endpoint with real GoTrue actors and PostgREST: BY red404 PGRST202 retained externally.
- [x] Add pending20261206115947 (CLI generated) shared configuration, CAS revision and append-only history. Concurrent saves from same expected revision: exactly one winner, stale retry no new revision.
- [x] Isolated BY actual owner/cashier/kitchen/outsider/foreign-club/expected-actor/payload/concurrency/role-revocation/history tests pass. Native source helpers do not impersonate human JWTs; all HTTP actors use genuine GoTrue login.
- [x] Run committed rollback-only pending SQL regression with real owned fixture IDs. It is SQL contract coverage, separately labeled from real Auth/API proof.
- [x] Connect shared config to actual dialog: load authoritative config, show missing/error distinctly, owner save with expected revision, conflict forces reread, cashier read-only routing, stable point selection and discard old actor/club/point/reload reads. CA actual UI four-copy save, cashier copy3/4 native browser attempt, config revision change and committed lost-ACK recovery PASS. CB actual held real200 point/reload ordering and scoped receipt role revocation PASS. Persisted labels appear on popup receipt.
- [x] Add backend frozen print job snapshot and immutable events, idempotent nonce, exact lost-ACK lookup, prior-job/selected-copy-bound reprint and actor/tenant proof. Pending20261206123044; CE real Auth/API9 procedural checks PASS, including one dispatch grant and genuine lost-ACK, distinct-nonce original race, role revocation and unchanged business fingerprints. CD adversarial selected-copy FAIL retained and fixed on fresh CE. This does not mark the job UI connected.
- [x] Connect audited browser dispatch and explicit per-copy employee confirmation/failure UI. Actual CI/CIB original3/4 copies, frozen copy3/4 reprint, create/grant/observation lostACK, double-click and real cross-tab Web Lock paths pass. Browser/native attempts and scripted employee reports are not printer ACK or physical paper proof. Old direct-print path removed, no fallback.
- [ ] Test three/four copies, one missing copy, exact selected-copy reprint, late response after role/scope change, concurrent operators, cancellation/price evidence changes before dispatch, and preservation of money/stock.
- [ ] Physical CLB printer/transport UAT remains open until real equipment and approved target exist. Do not simulate hardware PASS.
- [ ] Targeted receipt/component tests, targeted typecheck/build for UI changes; required CI, Draft body with exact SHA/migration, final catalog integration and release gates.

Current UI checks:30 tests across dialog/hook/parser/receipt, targeted tsc PASS. Local build before the final read-order amendment PASS; final source build is required by new FNB shared print configuration CI. CA/B evidence files under existing e09 evidence root. Do not rerun CA order creation: CA retains original cancelled order + one legitimate new paid150k order, stock6. Config pointcounter revision3, pointcounter-by revision3 after CB concurrency fixture. Auth/REST/Vite/browser stopped. The native popup was observed in headless Chromium; no physical paper claim.

## Resume commands and limits

Current own worktree D:/wt/vp-fnb-print-audit; branch codex/fnb-shared-print-audit. node_modules is a junction to existing receipt deps, no installation. Isolated BY DB on owned5588 is clone of completed V06 BV; never replay its one cancelled paid order. Native evidence scripts are under D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/fnb-print-config-by-*. Real service controllers always clean up their owned PIDs.

This document and backend checks do not constitute completed V07. The API/UI/job/hardware/release checkboxes above remain required.

Next job UI contract: docs/superpowers/plans/2026-12-06-fnb-print-job-ui-contract.md. Use server frozen data; never auto-print on a recovered/replayed/false dispatch grant. Native CE stores4jobs/6events, original CA remains2orders/stock6; do not rerun payments or repair old CD bug evidence.
