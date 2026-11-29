# E05 — PT operator read follows current club financial authority

CRITICAL, build/local only. Stacked on the FT UI packet #1824. Owner policy:
`VBacker/09-ACCOUNTING-CONTROL/2026-11-24-KE-HOACH-KE-TOAN-THU-CHI.md`, section3,
permits accountants to view payroll by employee/period, including PT and FT.
No production migration/apply/deploy/flag authorization is inferred.

## Observed behavior and required result

Actual native `public.get_club_pt_wages(uuid)` rejected accountant B but accepted
an ambient global `club_admin` role for A after A financial roles were removed.
The transactional reproducer returned a synthetic PT A name and65000 hourly
rate; rollback/readback confirmed no temporary dealer or global role remained.
The default PT tab also visibly showed `forbidden` for accountant B.

Allow current target-club owner/cashier/accountant or verified superadmin.
Reject Dealer Control alone, ambient global club_admin, unrelated owner,
unrelated accountant, stranger and missing actor. A grant works on the next
request; removing A must reject A while the same actor retains valid B.

The pending replacement changes only the reader's admission predicate. It
retains the response, accrued-minute math, policy boundaries, timestamps,
rounding, helper call and last-payment lookup. It grants no PT writer access
and does not change old salaries, payments, attendance or accrual policies.

## Admission and rollback

Created through `supabase migration new` then moved to pending-migrations.
Exact body/definition/owner/ACL checks accept only the captured prior reader or
this candidate. `_pt_wage_balance(uuid)` and `has_role(uuid,app_role)` must match
the captured definitions/owners/ACLs. Unexpected reader overloads reject.
Source LF/CRLF normalizes at install, giving one canonical candidate body.
CREATE OR REPLACE preserves the existing execute ACL; anonymous remains denied.
Drift requires investigation and a newly reviewed baseline, never bypass.

Rollback keeps the restrictive reader while reverting UI. Restoring the old
ambient-role predicate would reopen the verified cross-club read. If a runtime
dependency becomes incompatible, suspend PT operator read until an owner-reviewed
repair; preserve ledger/attendance/payments and employee self-read.

## Verification checkpoint

Private evidence: `D:/Quy-trinh-hud-scale-evidence/payroll-pt-authority-20261130/`.
Native full captured PG17 schema, no replacement schema or auth helpers.
`native-red-final.log` fails accountant A as expected before the candidate.
`native-green.log`:17 PASS with exact A/B names/rates, role and revocation matrix,
anonymous execute denied, unchanged historical payroll/payment fingerprint and
rolled-back fixture. Existing native runner gains a single `pt-read` mode and
reuses the existing synthetic seed with unique IDs/emails on each run.

`local-apply.json`: reader candidate canonical bodyMD5
`891c5bf50e92d8f30ebb4716489ef1bd`; definitionMD5
`232ecb4469f0cd8ed01d8de31f096ddf`. Other public function definitions/ACLs/owners
fingerprint unchanged. Reapply PASS, migration history not written.
`admission-negative.json`:6 negatives (reader body, balance helper, global-role
helper, execute ACL, owner, overload) reject and roll back; CRLF reapply PASS.

Independent read-only source audit PASS. Native runtime `runtime-c6793510`
compiled actual Main/AuthProvider with native GoTrue password grant and
PostgREST. CUA observed PT A130000, switched to accountant B210000, reopened A,
then withdrew A owner/cashier. API A403/B200; A disappeared and B210000 remained.
An actual password-session actor with only ambient club_admin received403 for
both clubs. Attendance/PT-payment and FT historical fingerprints stayed equal;
actual logout displayed the login form. Evidence: `native-ui-api.json`.

Fixture correction is explicit in `pt-fixture-correction.json`: attendance
initially predated trigger-created rate history, correctly yielding0. Two
historical rate rows were appended for these synthetic dealers, following the
existing statement-test fixture pattern; no existing history was overwritten.
After that correction, native API and CUA showed the stated130000/210000.
This is operator PT read/revoke local runtime proof, not password-login UI,
PT settlement/payment writer, export, full E05 or performance qualification.

CI is extended only with additive path triggers; its compatibility/type/build/
mock-browser checks do not substitute for these private full-schema tests.
No frontend change; unchanged FT UI checks are reused from #1824. No local full
type/build rerun for this SQL/test-only delta. Exact-head CI remains required.
This checkpoint is not full E05, hosted release or p95 qualification.
