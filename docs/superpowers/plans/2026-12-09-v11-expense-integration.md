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
