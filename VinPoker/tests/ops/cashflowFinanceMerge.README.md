# Cashier cashflow reader composition — pending423

CRITICAL, source and isolated TEST qualification only. No production approval,
apply, migration receipt adoption, flag activation or release is implied.

The V04 readers preserve customer funding but omit the canonical prize, dealer PT
and club expense cash breakdown. The open-shift reader also returns the saved
`expected_cash`, which is NULL before closing. Pending423 restores the three
server breakdown fields and reads open expected cash from the signed cash ledger.
Closed expected/count/variance remain the values saved at close. `cash_out`
continues to mean cash refunds, including unapplied customer cash returns.

The finance panel displays the optional PT/expense server fields without adding
them to P&L or customer funding. Missing fields remain absent; malformed values
fail the existing report validation.

## Exact parent and rollback

Forward: `supabase/pending-migrations/20270128000423_cashier_funding_finance_cash_breakdown_v1.sql`.
Reverse: `supabase/maintenance/cashier_funding_finance_cash_breakdown_v1.rollback.sql`.
Forward SHA256 is pinned in `scripts/ops/canonical64-source-package.manifest.json`.

Only the two reader definitions change. Exact pg_proc metadata, helper metadata,
relevant schema, private ACL/RLS and postimage checks refuse incompatible parents.
Advisory serialization and a NOWAIT ledger-table lock protect the controlled
transaction; concurrent permission/function DDL must also be excluded by release
operations. No grants, writer definitions or financial history change.

Reverse requires the exact postimage and restores the exact parent readers. This
also restores their known reporting defects. Never run it automatically.

## Native qualification

`cashflowFinanceMerge.native.mjs` accepts only the marked, owned loopback TEST DB
named in its preflight. Set `VINPOKER_NATIVE_CASHFLOW_FINANCE=1` and the explicit
PG connection variables required by that preflight. Run from `VinPoker` with
`node tests/ops/cashflowFinanceMerge.native.mjs --out <new-evidence-file>`.
The evidence path must not already exist. All patch and financial probes roll
back. The runner supports an exact parent or exact installed423 TEST reader pair.

17 cases passed on the composed TEST fixture: existing PT180000 in both readers,
open expected820000, genuine expense10000 with replay/deferred constraints,
genuine close820000, actor/range/anonymous refusal, owner/ACL/schema/helper drift,
duplicate refusal, atomic postimage failure, exact reverse and actual advisory
wait. All405 original business table projections remained unchanged. This fixture
combines the original paid PT facts with real empty V04 dependencies; it does not
prove the full versioned canonical64/corrected421/V04 migration path.

A separate owned V04 clone with received1120000 also preserved its actual nonzero
funding and all preexisting cashflow fields under423 inside rollback. Positive
funding and PT in the same club, positive prize disbursement, final build,
production catalog/backup/review/approval and final web/UAT remain separate gates.

Evidence retained locally under
`C:/Users/Lenovo/.codex/tmp/vinpoker-cashflow-merge-20261209`:
`ac-native-red.json`, `ai-native-green.json`, `aj-funding-state.json`,
`ak-test-install-state.json`. Only the two readers were committed to the owned
TEST DB for receiving-screen checks, without writing a migration receipt.

The current full Main receiving screen also passed after genuine owner GoTrue
login and real PostgREST reads: saved wage180000 and cash PT180000, expense0,
refund0 and the separate real empty funding block. Desktop1280/mobile390 passed
with no horizontal overflow; all original non-Auth facts stayed exact. Only this
owned clone's existing TEST owner's password/session changed for authentication.
`am-app-runtime.json` and the two `am-owner-cashflow*.png` files retain evidence.
No original payment was replayed and no financial write was added for this UI
check. Operator-screen-to-write requalification remains open.

The final panel unit suite passed13 cases. Full app typecheck was stopped when
available machine RAM fell to about4MiB; exit4294967295 is not a typecheck PASS.
Source fingerprints and the version file remained unchanged. Full typecheck and
build must finish before release qualification; no user process was stopped.
