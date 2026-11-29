# E05 — Payroll RPC club and review authority

Mode: CRITICAL. Stacked on R02 `bd565650ba638927d61a24373cb0129678acc94c`.
This is one continuing packet within Goal 0–6/E01–E10, not completion of the program.

The reproduced defect allowed an ambient `club_admin` without membership of A to
approve A's payroll. A separate existing preview gate also allowed Dealer Control
to read financial payroll. Neither marker establishes payroll authority in A.

| Action | Current canonical authority |
| --- | --- |
| Preview, draft save, submit/resubmit | Same-club owner/cashier/accountant, or super admin |
| Approve, reject, lock | Same-club owner, or super admin |
| Prepare payment, mark paid | Same-club owner/cashier, or super admin |
| Reconcile | Same-club owner or super admin, different person from payer |
| Employee statement | Existing caller-linked dealer self read, unchanged |

No payment formula, saved amount, CAS condition, receipt payload hash, payment
reference rule or legacy function EXECUTE permission changes. Accountants do not
gain payment authority. Canonical cashiers need no redundant global cashier role.
Recheck authority after period/advisory/input locks, and before receipt replay or
cancellation following a lock wait. Dealer Control alone adds no payroll preview.

## Scope and controlled admission

New pending migration:
`20261129172208_payroll_club_rpc_authority_v1.sql` (created using Supabase CLI).
Nine function replacements only; all existing ACLs retained. Admission checks
exact definitions, owners and ACLs for 22 helpers/callers/calculators/receipt APIs,
rejects added overloads, and requires the exact R02 five-table storage and private
adjustment-trigger fingerprints. Unknown drift stops the transaction. Pending SQL
is not part of the active migration directory and has not reached production.

Rollback: a failed transaction changes nothing. After successful apply, preserve
stored money/history and forward-fix; restoring global club-admin authority or
permissive table policies would reopen the original defect. A production apply
needs its own current-target preflight, approved package, backup and postchecks.

## Evidence and reproduction

Private local evidence: `D:/Quy-trinh-hud-scale-evidence/payroll-authority-20261127/`.
Database: `vinpoker_payroll_authority_20261127`, independent full captured-schema
clone. Owned PG17 on loopback 5548; original R02 database was not changed.

- `baseline-red.json`: original RPC wrongly permits ambient global club-admin approval.
- `candidate-final-native.json`: native actor/tenant/stage, saved 5M, receipt replay,
  employee self read, duplicate payment and payer separation regressions pass.
- `concurrency-final.json`: seven requests denied after real lock waits followed by
  role/ownership withdrawal; financial/receipt rows unchanged. Two actors preparing
  one obligation produce exactly one payment record for 5,000,000 VND.
- `admission-guards.json`: seven function/ACL/overload/storage drift cases rejected,
  all mutations rolled back; original storage boundary regression passes.
- `api-runtime.json`: 13 real GoTrue password-auth/PostgREST requests exercise
  submit → approve → lock → prepare → paid → reconcile; foreign/global-role denials;
  same JWT loses A while valid B remains. Saved amount stays 5,000,000 VND. No mock
  Auth/RPC functions, no external payment. Own Auth/PostgREST processes stopped.

Native runner (existing full schema + R02 prerequisite + new pending SQL applied
separately on an isolated clone): set PGHOST=127.0.0.1, PGPORT=5548, PGUSER=postgres,
PGDATABASE=vinpoker_payroll_authority_<suffix>, PSQL_BIN to local psql. Run:

```text
node tests/ops/payrollRpcAuthority.local.cjs native
node tests/ops/payrollRpcAuthority.local.cjs concurrent
```

The native mode injects the existing storage test's synthetic fixture and rolls
back. Concurrent mode creates unique synthetic fixtures and retains them; it
requires actual `pg_stat_activity` lock waits. Do not run fixture constructors
again on existing IDs. No secrets or private schema capture belong in Git/PRs.

## Remaining acceptance

This packet proves the native DB and local HTTP API boundary. It does not prove
the payroll UI lifecycle, hosted deployment, live production catalog, receiver
performance percentiles, or the remaining full-program acceptance cases.
Existing UI review-button visibility still needs qualification against current
club authority. No frontend source changes in this packet. Production connector
access and the separate critical release approval remain outstanding.
