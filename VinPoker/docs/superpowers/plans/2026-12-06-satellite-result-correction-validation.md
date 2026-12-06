# Satellite correction controls — local validation checkpoint

Scope: E09 correction proposal and Cashier finance-hold linking. CRITICAL Draft; no production merge, DB apply, Edge deployment, feature activation or owner UAT. Based on Reception1888 candidate575dbb0 and accepted local392/397/408–413 source lineage, **not** final420/421.

Implemented:

- Minimized code-free correction read with expected actor/club/tournament; role-capability flags reflect existing authoritative role tables.
- Scoped proposal/link APIs fence actual authenticated actor and club before/after original parent APIs. Old result/financial APIs and immutable history preserved.
- TD changed full-rank proposal and reason; Cashier sees affected tickets and selects existing hold or explicitly requests a new hold. Received-seat case stays held. No reversal or automatic reissue action.
- Persistent request nonce/payload, shared Web Lock, scoped storage and exact response validation. Failed acknowledgements retain the request; reload replays the same idempotent request.

Observed checks on 2026-12-06:

| Evidence | Result | Scope |
|---|---|---|
| `node node_modules/vitest/vitest.mjs run tests/onlinePoker/tournamentResultCorrection.test.ts --maxWorkers=1 --minWorkers=1` | 6 tests PASS | DTO/scope, full changed ranks, link subjects, durable nonce/CAS clear, response integrity |
| `node --max-old-space-size=2304 node_modules/typescript/bin/tsc -p tsconfig.satellite-result-corrections.json --noEmit` | exit0 | Affected source/dependencies/tests |
| `node node_modules/vite/bin/vite.js build` | exit0 | Production build; existing chunk/dynamic import and outdated Browserslist warnings |
| BF `correction-controls-bf-setup.json` | 5 scoped checks PASS | Real GoTrue Owner/Floor/Cashier and PostgREST; mismatch/anonymous/role denial, replay, no duplicate financial hold |
| BG `correction-ui-bg-setup.json` | 4 scoped checks PASS | Actual Ops desktop Owner/mobile Cashier; lost committed response then reload/replay; existing-hold link; 390px no horizontal overflow |
| BI `correction-concurrency-bi-setup.json` | 4 scoped checks PASS | Real concurrent same/distinct request keys coalesce to one case/link; wrong club and stale revision denied; original financial/result fingerprint unchanged |
| `correction-controls-bf-rollback.json` | PASS | Guarded wrapper-only rollback on separate clone preserves audit/links/transfers and original API |
| `correction-controls-negative-bj.json` | 3 negative checks PASS | Forward collision/parent drift and rollback wrapper drift rejected; original definitions unchanged |
| BK `correction-ui-bk-setup.json` | 2 journey checks PASS; later role-message assertion FAIL retained | Two Owner tabs share pending intent; sibling replays same nonce and clears both. Cashier link loses committed response/reloads/replays, one effective link and no extra hold/money |
| BL `correction-role-bl-setup.json` | 4 scoped checks PASS | Retained BK fixture; existing real GoTrue session denied403 after owned role-fixture removal; actual browser403 then late authorized200 fulfilled, no correction articles/forms restored; exact role row restored |

Evidence directory on owner machine: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime`. Actual browser calls use owned loopback Auth/REST; external network blocked. No fixture human JWT forged, no new buy-in payments, no historical result replacement. BG screenshot inspected on mobile. BE/BF inherited harness headers are historical boilerplate; named checks and current DB/source input provenance determine scope, not inherited template descriptions.

Rollback intermediate: first rollback audit's Windows psql client exited3221225794 before applying rollback while build was running. Inspected the retained clone and verified all three wrappers remained present; resumed the same clone, persisted before fingerprint, applied guarded rollback once, verified functions absent/audit unchanged. No reset/recreation to conceal failure.

BK's role test failed waiting for the parent result-panel message. BL inspected the actual correction-panel denial message and asserted the meaningful boundary: a new browser403 removes its articles/forms; a previously authorized200 delivered afterwards cannot restore them. No product code changed to make this test green; BK failure remains retained. The role change is an explicit permission fixture DELETE/exact-row restore on an owned clone, not an owner staff-management UI test. This does not qualify all other Cashier panels or global role-change propagation: the screenshot still contains previously loaded data in other panels.

All existing checks on83cdb1076 passed (controlled-play47639571862, collision47639571873, promotion47639571868, PostgreSQL runner47639571893). The controlled-play workflow now also includes the new correction behavior test and targeted TypeScript config; fresh CI is required on the follow-up SHA. Existing checks remain intact. Source/DB behavior is unchanged by the workflow/documentation follow-up.

Still open for this feature: exact final source/catalog integration and current required CI/release approval. Local source hashes must accompany externally stored evidence because original browser runs tested a dirty implementation based on575dbb0; BK/BL tested committed83cdb1076. Runtime services stopped after each run; database fixtures retained. Retained BK now has4proposals/4links/3originalholds/1reversal; never replay its setup wholesale.

Release: pending forward migration `20261206102301_satellite_result_correction_controls_v1.sql` must be applied only after required parent lineage checks and target-specific owner approval. Timestamp is CLI-generated and deliberately kept out of normal migration sequence. Explicit rollback is `supabase/maintenance/rollback_satellite_result_correction_controls_v1.sql`. Initial CI correctly rejected a rollback beside the forward file with the same version; moved rollback into maintenance without changing its SQL or the collision guard. Current deployment remains unchanged. No final release approval requested at this checkpoint.

Broader Goal0–6/E01–E10/V01–V16 remains ACTIVE: final420/421, staff200, genuine played-hand/online archive, WS/background/physical pilot, other department acceptance and authorized production handoff remain open. Preserve all prior qualified evidence within its actual dependency scope.
