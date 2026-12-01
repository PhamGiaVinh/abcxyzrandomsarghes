# E08 forecast input replay implementation plan

CRITICAL BUILD, solo writer. Parent frozen Draft1842/b9e75. Goal: a newly issued prospective engine snapshot keeps its exact input and can be reproduced after later source revisions. No financial calculations, stored outputs, hash protocol or production permissions change.

Repro: e08-engine-capture/reconstruction-result.json. Actual saved UI snapshot exactly rebuilt before a transaction-only real native correction; after correction latest-revision filtering drops history and cannot rebuild. Transaction rolled back; original fingerprints match.

Architecture: one nullable JSONB column on existing owner-scoped append-only snapshot; atomically inserted with the snapshot via existing CAPTURE. Versioned payload contains the exact point-in-time history, static target inputs and engine options; no player/receipt details. Replay uses saved payload, code SHA/timing and the existing engine, then verifies all identity hashes and saved outputs. Missing legacy/manual payload is explicitly unavailable; no backfill or eligibility inflation. No new table/RPC/background service.

- [x] Regression red/green: new queue snapshot persists isolated inputs; late mutation cannot alter payload; replay identity/output exact, tampered inputs/output rejected, legacy/manual unavailable.
- [x] Additive migration378 nullable column/shape constraint, no changes to grants/RLS; generated type addition. Existing snapshot update/delete permissions remain denied. Pin catalog hash; guarded native TEST apply/replay and constraint/owner/foreign tests.
- [ ] Actual Main/Auth/nativeREST capture in a fresh derived TEST clone (avoid reissuing already captured queue horizon), then native correction and saved-payload replay. Preserve old data; no claim real out-of-sample model quality.
- [ ] Sequential typecheck/build/targeted tests/lint, read-only audit, Draft PR and current CI. Old migrations and frozen parents unchanged.

Rollback: disable local producer/new deployment, retain payload and immutable snapshots/readers; nullable column may remain. No dropping payload, rewriting outputs or recomputing old snapshots. Production apply/deploy requires final reviewed runbook/owner GO.
Source verification before actual UI:191tests7files PASS; ESLint6 PASS; full `tsc -b` with4096MB PASS; Vite production build1m15s PASS (existing bundle-size/mixed-import warnings). Generated version.json restored. Initial typecheck errors from new required nullable fixture/Zod inference were fixed, then full typecheck rerun successfully. Auditor caught raw DB timestamp offset mismatch and pure-kernel generated-type import; both corrected with regression coverage and re-reviewed PASS.

Native378 `e3749cbb3cab0388b015f423c3589c71cfbad9f8d9457c042bcb1fa479970aa3` applied/replayed ONLY fresh `vinpoker_e08_replay378_20261201` clone. Shape/version/missing/null fields denied; foreign insert denied; authenticated update/delete denied; changed constraint refused. Original saved row fingerprints plus table owner/ACL/RLS unchanged. No application production change. Evidence `e08-input-replay/native378-qualification.json`.

Actual UI capture/replay uses a fresh TEST target3811 and must run after source commit so compile-time identity matches exactly. Pending at this source checkpoint; no E08/global completion claim.