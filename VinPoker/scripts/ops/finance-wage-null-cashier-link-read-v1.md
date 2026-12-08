# Saved wage source after the nullable cashier link

This pending change follows canonical wage374 and the finance354 nullable
`dealer_pt_wage_payments.cashier_shift_id` column. Its filename is not the apply
order. It is not promoted or approved for production.

The original wage source fingerprint includes every payment column. Adding the
NULL link changes that fingerprint even when the historical payment is unchanged.
The reader first checks the unchanged current candidate. Only on mismatch does it
try the historical encoding, removing exactly this key from dealer PT payment
hashes whose actual link is NULL. Every other source field, split, allocation,
amount, link and snapshot field still participates in the comparison. A non-NULL
link is never removed. Capture logic and saved revisions remain unchanged.

Before controlled apply, verify the exact parent catalog in
`20261208150538_finance_wage_null_cashier_link_read_v1.sql`, the nullable UUID
column, original backup, and absence of concurrent function/permission DDL or
payroll/report capture work. The migration takes NOWAIT locks and refuses schema,
source, owner, ACL, volatility, kind and configuration drift. Required CI and the
final versioned release manifest/owner approval still apply.

The native regression is
`supabase/pending-tests/finance_wage_null_cashier_link_read_v1.sql`.
Run it only on an owned clone of the original K04 fixture with its saved December
500000 VND source and 300000/100000/100000 allocation, plus the declared finance
dependencies. It requires the existing owner/accountant/employee identities and
capture policy. All additions roll back, including modern NULL/non-NULL captures,
bank/cash payment fixtures, the server-selected TEST till, and a deliberately
malformed new derived snapshot. No existing payment or snapshot is updated, and
normal triggers remain enabled. Synthetic native claims do not qualify genuine
Auth or browser behavior.

Before commit, failure rolls back the install atomically. The separately guarded
`supabase/maintenance/finance_wage_null_cashier_link_read_v1.rollback.sql` restores
only the exact preceding reader and refuses any intervening catalog drift. It
does not delete financial facts or saved allocation revisions. Restoring the old
reader restores its NULL-column stale warning. Recovery is a controlled release
action, not an automatic response to a stale report.
