# V09 scheduled-arrival forecast integration

Prepare the missing forecast in the current Dealer Swing workspace and qualify it against the actual server paths. Preserve the complete December5 V01–V16 and original Goal0–6/E01–E10 requirements. Manual forecast reads do not satisfy automatic replanning, actual schedule/check-in/out/rotation/payroll or final production acceptance.

Sole writer: C:/Users/Lenovo/.codex/worktrees/vinpoker-bank-amend, codex/swing-scheduled-integration, base bf00d9db9a1757d7168082235679e3477d9d67f3. Stack the Draft on codex/digest-fnb-print-integration; do not change the existing FNB Draft1896. Old D:/wt/vp-swing-scheduled-arrivals is read-only; restore only required modules from487d3a86b837a6dc6355cbba32c80fe41dba7f1a. No subagents or production critical action.

## Current implementation

- Current parent integrates the manual hook/card and the authenticated read-only scheduled-rotation-forecast endpoint. Preserve fresh actor/club/session checks before/after reads and validate caller-bound response packets. Endpoint verify_jwt stays true. No admission, rotation lock/persist, notification, OT or payroll writer is invoked by the forecast.
- Demand reads canonical active sessions with exact counts, generated FK identities and observed rechecks. Existing announced slots/CHOT, real outgoing dealer identities, reserved pools, qualifications and finite schedule windows remain binding. No fake vacancy participants or attendance IDs are persisted.
- Forecast and actual candidate ranking reuse dealerCandidateScore; actual solver preserves identity/windows for simulated re-entry. Forecast explicitly suppresses diagnostic writes; existing writer default is unchanged. PassR fetches dealer identity/tier/skills required by this solver. These shared changes affect worker bundles and require critical review.
- Future periodic stint durations use the actual Pass3 computeSwingDuration helper: normalized tournament/club fixed duration or its dynamic RPC. Dynamic read errors, invalid values and observed changes fail unavailable. Preserve already-assigned swing_due_at. Ready/empty-fill per-table overrides are a separate execution route; they must not replace periodic timing. A real fixture showed ready20 versus periodic/planner30, so the earlier per-table forecast approach was corrected.
- Current restMs follows PassR's explicit floor15/global minimum and current supply eligibility. Ready fallback uses per-destination rest as compensation; do not turn it into an inferred blanket delay. Full execution/rest/payroll conformance remains open.

## Verification and evidence

Evidence directory: C:/Users/Lenovo/.codex/tmp/vinpoker-v09-forecast-integration-20261209.

- Missing-module and parent-consumer RED retained. Current app parent/hook/card33 cases pass; app typecheck passes. No app changes after those source hashes. Serial TEST builds av and bh exit0 with2336 stable app/config hashes and restored version metadata.
- Periodic timing regression: bo16 failed/17 passed before correction. Final bs34 cases/20 mocked-Auth steps pass across demand/composition/API. The initial bp invocation lacked the API fixture's declared environment permission; scoped bq/bs runs correct the invocation without code/auth weakening. The33-case bs demand/composition scope replaces prior26;131 unchanged core native cases retain their earlier qualification. Distinct current native scope is165, not a single165-case runtime run.
- New endpoint and changed PassR module pass frozen native typechecking. Full process-swing legacy SDK2.39.3 transitive graph remains blocked by missing lock entries. Root deno.lock/package locks untouched; no install, no-check or unfrozen run.
- Isolated AB cloned once from AA. Original17 read-only dealer projection fragments plus original46 canonical nullable-link patch installed only in AB; existing public inventory unchanged. Never replay constructors/native fixtures or financial/Floor intents. FNB all7 functions HELD/captureOFF.
- Actual Main AuthProvider, genuine local GoTrue/PostgREST/Postgres and original Deno handler (only local import/listener binding) verified for a nonglobal assigned controller at1280 and390. Actual403 actor/tenant and401anonymous denials. Floor V3 TEST pair preview/preview is necessary for canonical inventory: with it, Main and forecast match table/session/assignment and render1/1 staffed table. OFF deliberately reads legacy inactive metadata. No RLS/data/status workaround.
- Same immutable future schedule crossed its real server start. bl renders late_unverified and refuses projected admission. bm proves exact assignment/schedule unchanged, future attendance0/rotation rows0. bt repeats Main late/read proof after timing correction and independently verifies actual native demand30/periodic30 versus ready20, immutable due time. Original financial fingerprint unchanged, local scheduled flag restoredOFF, helper listeners stopped. Native setup is not UI schedule publication proof. Screenshots inspected.
- br native run exposed nonexistent min_duration column; the forecast now queries actual catalog columns. Preserve failure evidence. Current compute helper does not consume its min bound; do not expand into unrelated worker minimum-policy changes.

## Remaining gates

1. Review exact diff and affected Edge closure, then commit/push a Draft explicitly marked not release-ready. Preserve all40 original ledger case/status pairs and update only V09 subfields/handoff.
2. Verify periodic dynamic duration against actual native/target SQL and PassR (which still receives static context duration); qualify observed drift and actual assignment receipt. Do not claim dynamic planner/executor conformance from synthetic transport tests.
3. Verify real rest markers and actual execution, including current atomic ready SQL's old break_end body versus source released_at patch. No history rewrite or automatic release to OT.
4. Complete full V09 automatic recalculation/input changes/breaking order/confirmed Floor closure/actual schedule/check-in/out/payroll and workload, then original final64/420/421+V04 and all Goal0–6/E01–E10/V01–V16 requirements.
5. Required base bf00 isolated-e2e failed before tests at owner schema artifact download; all27 base jobs terminal22success/4skip/1failure. No polling/rerun/substitute/bypass. BaseCI does not qualify this source.
6. Prepare exact SHA/migrations/Edge/flags/rollback/backup and scoped production test package before one final CRITICAL release approval. No merge/apply/deploy/provider/message/production flag change is authorized here. No source-only completion claim.
