# Refund386 — durable recovery of a committed refund

CRITICAL candidate on Draft1858. Production application and flag activation are not authorized. Goal0–6/E01–E10 remain open.

The two-second Cashier worklist removes a cancelled registration after its refund commits. Previously this also removed the selected-row refund reader, so a lost payment response could leave the operator without confirmation. The new actor/club journal is saved before dispatch, and its proof reader lives outside the selected row. Poll, focus and reload only read; another payment requires an explicit action using the saved business refund ID and exact original intent.

`resolve_cashier_refund_v2(uuid,jsonb,text)` binds the expected actor to the authenticated caller, validates the exact club/tournament/registration/refund and amount, and returns a coherent persisted movement proof. It delegates payment to the qualified385 function. A competing cashier sees the actual winning proof with `matches_intent=false`. Current authority is checked after real waits. A cash shift changing between intent admission and persistence rolls back the entire split payment, even if the caller commits.

Migration `20270128000386_cashier_refund_proof_recovery_v2.sql`, normalized SHA256 `62aa006ac1c5bb85b7365036d51cde12f5373f42a629986a87269bfc4748f729`. No Edge, new financial table or historical-money rewrite. New frontend flag `VITE_CASHIER_REFUND_PROOF_V2` defaults OFF; flag ON uses only the new resolver and never falls back to the legacy payment RPC. The existing Floor preview gate is not a production rollout configuration and still requires its separate scoped package.

Evidence root: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e08-refund-proof-386`.

- `refund386-native-v2.log`: authenticated paid-proof/read/retry, actor/tenant refusal, exact split and one outflow; rollback-only fixture writes.
- `refund386-concurrency-v1.json`: actual paid-proof lock followed by role withdrawal denies disclosure; refund-row wait followed by role withdrawal makes no outflow; two authenticated cashiers produce one100000 refund and the same winning proof; real closed/opened cash shifts reject the original split intent with no outflow despite caller commit. Other-club authority remains valid.
- `refund386-full-replay-v1.json`: whole forward migration on a fresh385 clone, native suite PASS, exact function definition parity, authenticated EXECUTE only; anon/service_role denied.
- `vitest-v4.log`:88 related tests pass, including the full Cashier parent dropping its selection after a lost ACK, cross-tab journal replacement, hidden-page and actor/club/tour changes, save failure before dispatch and explicit same-intent retry. The subsequent typecheck-only correction removes an unsupported testing-library option; final source verification is still being collected.

`refund386-main-ui-v1.json` qualifies actual Main/Ops with real GoTrue/PostgREST/Realtime, distinct owner/Floor/Cashier sessions and no Auth/client stubs. The server commits a100000 bank refund, the driver deliberately loses its response, and holds the subsequent actual proof read until the worklist has removed the selected registration. The independent card then recovers the exact proof and recovers it again after reload. Exactly one pay request, one outflow, no legacy payment fallback, unchanged incoming/history fingerprints and CRM1/1/2/4. The375px screenshot was inspected. All five failed requests are retained: one intentional lost ACK and four navigation-phase aborts; page errors are zero. This is functional qualification, not a latency workload.

`refund386-main-ui-v2.json` withdraws the current club Cashier membership with the paid proof open: the proof disappears; independent other-club access remains usable without disclosing the original club proof. Restoring the exact membership recovers the same proof using reads only, with no payment request. Membership restoration is protected by a finally block.

Final `tsc -b` with4096MB heap, Vite build58.17s, focused parent regression after its typing correction, affected ESLint, migration catalog/control/static promotion and whitespace checks pass. Version JSON was restored byte for byte. The prior88-test run remains applicable apart from that test-only option removal, which was rerun separately.

`refund386-suspend-resume-v1.json` proves authenticated denial during resolver suspension, exact proof after resumption and no financial delta. `refund386-local-restore-v1.json` proves full local synthetic dump/restore, matching money/refund/entry/seat/arrival/alias/function/ACL fingerprints, and authenticated identical read/payment-retry proof without additional financial changes. This is not a production backup.

Final commit/PR/CI and production verification remain pending. These local results do not qualify the200-sample staff workload or owner UAT.

Safe rollback must disable the frontend flag and suspend authenticated EXECUTE on this new resolver after exact body/ACL checks. Keep qualified385 authority checks and every financial/history row. Do not restore an older vulnerable payment body or remove the journal to hide an unresolved payment. Resumption requires matching reviewed function and separately scoped authorization.
