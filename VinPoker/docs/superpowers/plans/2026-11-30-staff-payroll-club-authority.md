# Staff payroll club authority — local qualification

CRITICAL / BUILD local. Base: Draft #1723 at
`eaf5a1740afb62bc11d2dd827b6ad4b26081c453`. This packet is independent of the
dealer-payroll #1823–#1828 chain; do not assume either chain is merged or live.
Full Goal 0–6 / E01–E10 remains open.

## Problem and scope

The native baseline's `_staff_salary_authorised(uuid,uuid)` accepted a global
`club_admin` marker without requiring membership of the requested club. The
operator SELECT policies on staff salary runs/periods had the same disjunct.
A synthetic accountant for B retaining that marker could read A's report,
read A's saved rows directly, freeze/submit A, and record A's approved 5M wage.
The initial regression ran inside a rolled-back transaction; no RED payment
was retained.

After the initial two-table fix, a separate real native read still returned
A's 5M rate through `staff.monthly_salary_vnd`. The final packet therefore
also removes the same marker disjunct from `staff_select_operator`. A dedicated
regression failed only that remaining rate-read case before its correction.

Final changes:

- Remove the global marker term from the shared staff salary helper. Retain
  explicit super-admin, same-club owner and same-club accountant.
- Remove that term from exactly three operator SELECT policies: `staff`,
  `staff_salary_runs`, `staff_salary_periods`. Preserve existing scoped cashier
  read, accountant/self and restrictive supplementary policies.
- `useSalaryClubs` grants global discovery only to explicit super-admin. A
  `club_admin` marker uses actual owned/accountant memberships and their roles.
- Do not change any financial writer body, amount calculation, saved record,
  source snapshot, payment intent, method/reference or feature flag.

The exact prospective migration is
`20261129205501_staff_salary_club_authority_v1.sql`, generated with the installed
CLI and moved to pending. Its transaction guards dependency body/definition,
owner/ACL, accountant-helper dependency, helper overloads, RLS and complete
original/candidate policy sets before changing anything. It requires the
reviewed #1723 functions; drift fails rather than accepting a guessed baseline.

## Evidence

Private directory:
`D:/Quy-trinh-hud-scale-evidence/staff-payroll-authority-20261130/`.

- Native final public-RPC/RLS regression: **25 PASS** in a rolled-back fixture.
  Covers foreign marker denial, owner/accountant/explicit SA positives, direct
  salary/rate reads, self access, missing/stranger actors, unauthorized writes,
  valid 5M payment, same-intent receipt and changed-method conflict.
- Nine transactional drift negatives, CRLF install and reapply PASS. Data,
  staff-rate and all public/private function fingerprints remained unchanged
  on final candidate replay. Initial syntax/ordered-policy-admission failures
  aborted atomically; they were corrected, not counted as passing installs.
- Read-only independent source review PASS, including atomicity, dependency
  guard and the final three-policy delta. Missing candidate hashes do not
  create a NULL admission bypass.
- Hook/UI focused run: **86 PASS, one existing optional SKIP**. The two new
  discovery behaviors failed before the one-line branch correction. Test lint
  passed. The existing hook has the exact same eight `no-explicit-any` errors
  on the base and current source; this packet does not claim that file is lint
  clean. Actionlint and migration filename catalog checks passed.

### Native post-wait revocation and two-accountant race

Fixture prefix `e231ac44`, run `e231ac44-0000-4000-8000-000000000081`.
The first actual UI fixture was read-only. After closing its API/UI services,
the native test granted its synthetic employee an accountant membership and
global marker. A separate connection held the month lock and deleted that
membership without committing. The caller passed initial authorization and
was observed waiting. Committing the revocation caused the waiting write to
fail `forbidden`; the exact saved wage tuple and amount remained unchanged.
The global marker remained present.

For the next case, two explicit accountant grants were made to the fixture's
two actors. Separate native PIDs were observed at PgSleep/Lock. Both called
the same original 5M obligation. Exactly one effective paid transition was
recorded; one response was fresh and the other idempotent. This is an actual
two-connection native witness, not a double-click UI claim. The same helper
and financial writer bodies are retained in the final three-table packet;
the later directory policy change does not alter their SECURITY DEFINER
execution. No paid fixture constructor was replayed.

The separately authenticated native `get_my_staff_ft_payslips_v1` reader
returned that exact run, recorded_paid, 5M, bank_transfer. This is SQL transport,
not an employee UI claim. The legacy general `get_my_staff_salary` read is also
retained as an explicitly different reader; it is not the FT receipt proof.

### Actual Main/AuthProvider + GoTrue/PostgREST + accountant workspace

The final three-table rerun uses a new fixture prefix `2e8f5670` and captured
all seven policies across those three tables. No RPC stubs or external payment
provider were used. Actual browser actions used CUA.

- Same actor: A 5M / owner → B 2M / accountant, both on actual `/accountant`.
- Revoke B while B is open: actual API report403/RLS zero rows for B, A remains
  report200/5M. UI removes B's rows/pay action, then its selector only offers A.
  Selecting A restores A's valid 5M view.
- Separate owner B with the global marker: A report403 and direct salary rows
  empty; B report200/2M. Actual UI only shows B, without an A salary selector.
- Operators logged out through the real SDK UI. No financial writer was clicked
  during these UI journeys. Financial digest was unchanged through revocation.

Earlier two-table runtime `runtime-c9e98c07` is retained separately. The final
runtime has its own source/function/policy binding; do not label the earlier
runtime as a three-table test. Temporary no-selection UI can still show the
existing ADMIN badge/generic network wording; data and writes are gated and
choosing the remaining authorized club works. This is a clarity follow-up.

## CI, release and rollback

Existing confirmation CI now includes club discovery regression, test lint,
full project typecheck and build. Existing DB CI applies the reviewed self
reader then this exact candidate and runs the new native authority regression
before existing payment/concurrency checks. Capture provenance/restore guards
remain mandatory; the known expired capture is not replaced or bypassed.
Exact-head CI outcomes are recorded independently, including any failure before
candidate/test execution. Actual local Main compiled/ran; full local project
typecheck/build are not claimed for this packet under host RAM constraints.

Production remains NOT_LIVE. Source and native qualification do not authorize
merge, DB apply, deployment or a critical flag. Release requires exact reviewed
#1723 dependencies and this migration, current metadata/preflight, backup and
controlled approval. Apply/verify narrowed server authority before frontend
discovery. Frontend rollback may retain the narrower backend; keep valid saved
receipts and self readers. If a legitimate role is missing, hold affected actions
and review an explicit scoped rule. Restoring cross-club global access is not
an automatic rollback.

This qualifies the stated local staff-payroll authority journeys only. It does
not close full E05/E10, other staff-management writers, every subscription/export,
hosted/performance acceptance or the overall program. No production ledger,
db push/deploy_db, provider, notification or secret change occurred.
