# E05 — Legacy direct PT payment stays inside current club authority

CRITICAL, local/build only; stacked on #1825. Owner/cashier of the dealer's
club or superadmin can record the server-computed PT balance. Accountant,
Dealer Control, employee, unrelated owner and ambient global club_admin cannot.
Current finalized-statement routes already use the canonical statement helper;
they are inspected and retained. This patch covers the separately exposed
legacy `pay_part_time_balance(uuid,text,text,text,text)` RPC.

## Evidence and change

Native baseline d7e35351a46bd499101d2ff86ce95476 accepted global club_admin in
both gates, before and after the policy/dealer mutexes. The native RED test
recorded a foreign synthetic700000 payment instead of rejecting it; the complete
transaction rolled back. Candidate removes exactly those2 disjuncts. Locks,
balance math, rate/overlap rules, settlement protection, idempotent replay,
payment/audit insertion, response and ACL remain byte-equivalent after source
line-ending normalization. No client amount is accepted or added.

Pending migration created by CLI then moved to pending-migrations. Admission
pins target prior/candidate body+definition, owner+ACL, target overload count,
`_pt_wage_balance`, `has_role` and private monthly-overlap helper. LF/CRLF source
installs one candidate body1efed08c53417d133332f4e31f076295, definition
bc7120640b44d071cf2025259dd788d0. All other public/private function catalog
fingerprints remain unchanged. No migration-history write.

## Verification

Private evidence: `D:/Quy-trinh-hud-scale-evidence/payroll-pt-writer-20261130/`.
Native17 PASS: roles/foreign club/no actor; exact700000 owner,300000 cashier,
700000 superadmin; same-key receipt, zero-balance new-key rejection, employee
self-reader sees same700000 receipt/zero balance, one effective A payment.
Functional fixture/payment/audit changes roll back.

Native5 cases use independent real psql connections and observed PostgreSQL
lock waits: two cashiers with different keys record exactly1 payment700000 and
balance0. Owner/cashier withdrawals at policy and dealer mutexes deny all4 calls,
even though global club_admin remains; payments0 and balance700000. Existing
FT payroll/payment fingerprints remain unchanged. Concurrent fixtures retain
unique IDs; never replay constructors on them.

Initial race setup tried transferring A to B's existing owner and the native
one-club-owner trigger rejected it. Failure retained, no bypass. Transfer now
uses a distinct synthetic successor; fresh5-case run passes. Failure cleanup
cancels only the matching waiting test caller before releasing its blocker.

Seven admission drift negatives roll back; CRLF reapply PASS. Independent
read-only source/native audit PASS. Migration catalog, Node syntax and diff
checks PASS. The label-only UI delta also passes its36 cases and lint. Full local
project type/build is not reattempted under the previously recorded host RAM
failure; actual Main compilation and exact-head CI are reported separately.
CI gains additive path triggers; it does not run these private native proofs.

Actual GoTrue/PostgREST API passed: ambient global marker403, owner700000,
same-key same receipt, fresh key rejected at zero balance, employee sees same
payment ID, bank method and reference NO_REAL_TRANSFER. Actual Main/AuthProvider
at `/dealer/salary` displays zero balance and Chuyển khoản700000. Native password
session bootstrap, not password-login UI; actual SDK logout/tab cleanup verified.
Evidence `api-employee-ui.json` binds fixture/API/employee source and observations.

The first API fixture used LOCAL_TEST; the next used bank and exposed a real
employee label defect: UI recognized only bank_transfer and called everything
else cash. Finalized PT UI emits bank, legacy UI emits bank_transfer. The small
employee UI delta recognizes both, recognizes only cash as cash, and shows
missing/unknown as unverified. Existing stored receipts remain untouched.
Five added cases: RED3fail/33pass -> GREEN36/36; component/test lint0 and separate
read-only UI audit PASS. Earlier fixtures and wrong-label observations retained.
Fresh bank fixture `runtime-bf9f38cc` qualifies the corrected actual UI. No
external bank/payment provider is contacted.

## Release/rollback boundary

Draft only. No production apply/deploy/merge/flag/Telegram permission inferred.
Retain this restrictive writer on UI rollback. Restoring ambient club_admin
reopens confirmed foreign payment; on incompatible runtime suspend only the
legacy direct RPC under an owner-reviewed runbook, preserving paid receipts,
employee reads and finalized-statement path.

This is legacy direct PT authority plus employee receipt qualification, not current Cashier
finalized-statement UI, all PT writers, full E05, hosted release or p95 proof.
No change to original request/receipt mismatch behavior is claimed.
