# Reception member profile — CRITICAL preparation

This pending contract edits an existing club member's name, phone and CCCD.
It uses the current reception customer/session gate from the parent role draft;
it grants no cashier rights and does not edit linked app profiles, card IDs,
account links, money, registrations, seats or closed historical transactions.

The read RPC returns the exact member and an opaque server content version.
The update requires a reason and expected version, serializes actor/request
intent and locks the member row. A stale version or changed retry payload fails
with409. Current authority is checked again after waiting. A same-request replay
returns the original receipt without restoring older profile values. The receipt
contains the exact before/after snapshots and normalized intent; empty contact
fields become null. Phone/CCCD formats follow the current CSV import contract;
nonempty phone input must also produce a canonical value. The existing server
`normalize_phone` function updates phone_canonical in the same transaction, so
the existing per-club unique phone constraint remains authoritative. Clearing
the phone clears its canonical value. No existing phone values are recomputed.
CCCD changes do not mark any linked app account as verified.

The audit table has no client grants and rejects UPDATE/DELETE, including normal
SQL from its owner. Failure to insert audit data rolls back the member update.
Receipt recovery is actor/club/member bound and still checks current permission.
No email, push notification or external identity service is invoked.

The native module runs against actual GoTrue sessions and PostgREST on a fresh
owned schema-only TEST clone. It covers21 business cases, including simultaneous
same-request submission, two-actor CAS, retries, foreign clubs, invalid input,
audit write failure, phone identity/duplicate protection, null clearing, old receipt
replay and revoked sessions. Raw evidence lives in
`v03-reception-profile/native-green-f.json`; failed initial
runs are retained. Mock/contract tests are not used as runtime proof.

Recovery checks the exact three RPC bodies/owners then revokes execution grants;
it retains current member data and immutable history. Pending SQL is not promoted
or applied to production. Catalog, final finance420/421 schema compatibility,
hosted ACL parity and an exact approved release remain separate requirements.

The profile editor, read-only history UI, create-new-member workflow, portrait
capture/storage and online registration arrival remain open. This backend alone
does not complete reception/V03 or the full operating acceptance goal.
