# V11 expense request integration

One writer, no delegation. Full Goal0–6/E01–E10/V01–V16 remains active.

Baseline: dd54cbba1064e06a6d75bb280c9a44061e782489; branch codex/expense-request-integration. Restore only V11 from qualified source 841ded5df6f035b0f6ce8db9f1482519b962ee80. Existing finance420, reception, FNB, dealer and other flags must remain intact.

Goal: carry a submitted expense through owner review, one canonical actual disbursement, receipt ledger and the current owner report. Approval alone has no ledger effect. Original immutable history, actor/session/tenant boundaries and idempotency remain authoritative on the server.

- [x] Inspect previous V11 portable 18 Auth cases + 7 SQL cases and current missing source. Old runtime is scoped to its old schema, not current finance420.
- [x] Restore qualified page tests first: 7 failures / 17 passes on current source. The earlier 16-pass invocation ran before restoration after a path error and is not RED evidence.
- [x] Restore exact missing request module/migration/tests and only additive local-TEST flag. Migration LF SHA256 a62c8fc2216434e4e32618a449544fcdbb327f620a52b29100de370782bf12f1 matches qualified source. Focused UI/hooks 98 PASS + 2 existing SKIP; owner page 24 PASS (including retained finance420 unclassified-rake test); portable runner configuration 4 PASS. App typecheck started separately, not yet claimed PASS.
- [ ] Inspect current finance420 expense recorder/report dependencies against qualified V11 source. Reuse old evidence only when exact dependencies match; obtain actual current runtime through operator, commit, receiver. Never replay prior fixture constructors.
- [ ] Verify affected UI at 390/1280, serial build, review exact diff; prepare Draft PR with required CI. No production merge/apply/Edge/flag activation before reviewed exact approval package and technical preflight.

No whole-tree old restore, dependency upgrade, production credentials, provider messages or safety-hook bypass. Existing catalog controls remain unchanged. Migration is pending only; production lineage/preflight remains unverified because the connected production metadata read was refused.

Current owned AB database already contains all seven V11 RPC bodies, each exactly matching restored migration. No V11 migration applied in this turn. Native rollback probe through the current recorder/report proves approval books nothing, repeated record intent returns the same expense, cost +50000/net -50000, and request/event/expense fingerprint restored exactly. This uses an existing Auth-created session as native claims; it is not HTTP/browser or durable-commit proof, and current report definition differs from prior264. Final finance420 lineage/runtime and web receiver remain open.

Evidence: C:/Users/Lenovo/.codex/tmp/vinpoker-v11-integration-20261209/{ab-page-red.log,ac-focused-green.log,af-owner-red.log,ag-owner-green.log,ai-exact-rpc-body-comparison.json,ak-native-current-report.json}. The initial catalog-comparison regex expected CREATE OR REPLACE but source uses CREATE FUNCTION; corrected only the comparison parser. The initial probe parser failure is retained separately; no data changed.

Typecheck then identified the missing owner-hook projection of `cost.clubExpenses`. Added an actual hook regression: 1 RED / 37 PASS, restored only the validated optional server field, retained rakeUnclassified, then all 38 hook tests PASS. Combined focused client tests: 160 PASS / 2 existing SKIP. App tsconfig.app.json typecheck exit0 with all source hashes stable. Migration catalog/control PASS. Serial TEST build is running; rendered current-source UI, durable commit and release remain open.

Serial TEST production-mode build finished exit0, all source hashes stable and public/version.json restored. Request flag remains DEV-only (therefore OFF in this build); request workspace runtime must use explicit owned local opt-in. No claim of current rendered-request UI or hosted deployment follows from this build.

## K04 current report and saved allocation

The later checkpoints at vinpoker-v11-integration-20261209/ay-current-checkpoint.json and vinpoker-v11-composed-20261209/aj-current-checkpoint.json qualify actual full Main/Auth/SDK durable expense handoff, recovery, rejection, approved-unspent and the composed owner receiver at1c8aa2248. They supersede the earlier pending-runtime statements above; full V11 and production remain open.

- [x] Verify original K04 source read-only at PG5549. Saved payment4762c97d-322a-4b95-b5e8-9e524d9a08fe remains500000 for100minutes; complete payment fingerprint e949b1640ce634a2ad31c5fece26d37c matches old proof. No constructor or salary writer replay.
- [x] Clone into explicitly owned vinpoker_v11_k04_current_20261209a, marker vinpoker-owned-v11-k04-current-20261209. All401 business tables exactly match source. Keep original read-only.
- [x] Qualify the exact current three read projections in rollback, then install only those existing read definitions on the owned clone for Auth/UI testing. Same owner/ACL, exact guarded old/new definition hashes, no writer/trigger/RLS/role change, no migration receipt. This qualifies read behavior, not a production migration path.
- [x] Current reader preserves FNB200000, COGS90000, saved salary500000 and zero unpaid balance; original extra rake20000 gives total220000/net-370000. Original E06 X200/Y70 is a separate FNB fixture; the retained non-FNB70k case does not substitute for E06_Y.
- [x] Real current employee390 sees the same500000 payment; actual signed accountant reads saved300000/100000/100000 allocation. Current owner sees salary/FNB but has no allocation consumer: real browser RED retained in ai-app-runtime.json. Parent unit RED1/29PASS confirms missing consumer.
- [x] Reuse existing AccountantWageAllocation in owner report only for one unambiguous club and a complete calendar month, with unchanged server net. Partial/multi-club reports do not borrow a whole-month snapshot. Owner page30 + unchanged range/parser15 tests PASS; app typecheck PASS. Initial Windows build exited4294967295 without compiler diagnostic; retained original build.log/build.json. Same full build passed on one serial retry with heap2048 instead of2560, stable source/version restored; cause of first termination remains unclassified.
- [x] Current full Main/AuthProvider/SDK/real Auth/PostgREST/PG owner1280/390 displays saved revision1/groups300000/100000/100000. Same employee sees paid500000/unpaid0 and cannot read whole-club allocation403. Both original and clone retain exact401 business tables and payment fingerprint e949b1640ce634a2ad31c5fece26d37c. Screenshots inspected; services stopped. No payroll constructor/writer, capture or payment replay.

Evidence directory: C:/Users/Lenovo/.codex/tmp/vinpoker-v11-k04-current-20261209. Observation-policy permission remains unanswered and applies only to merged bfea5c72c051caf7981dde0215c2b5d7dc3481a6, never to this critical expense branch. No production release/apply/Edge/flag/provider action.
