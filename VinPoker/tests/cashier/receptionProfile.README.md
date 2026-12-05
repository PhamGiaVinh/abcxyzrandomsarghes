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

The `/reception` customer card now mounts an editor and scoped history panel.
It reads the current server version, requires a reason and keeps the original
request in a per-actor/club/member durable journal before sending. Web Locks
coordinate tabs; confirmed failures reload current data without auto-resubmission.
An uncertain receipt read preserves the request. Recovery confirms the old
receipt then reloads current server data; it never displays the old receipt as
the current customer profile. Permission denial removes the sensitive customer
card. The pending journal includes entered contact/CCCD values on this device
until resolved; it contains no bearer token and is cleared after confirmation.

History uses an additional pending read RPC with a30-row immutable keyset page,
an exact club/member cursor and current session/role checks before returning.
Eight native cases cover32 real writes and30+2 history pages, invalid cursors,
tenant/member scope, read-only replay and role revocation. Its separate pinned
recovery revokes only the history RPC. Full package recovery runs both revoke
files and preserves customer/audit data.

The editor has26 matching keys in all six existing locales. Ten editor component
cases cover durable intent, uncertain recovery, storage/lock failures, history
scope, stale edits, mismatched receipts and late customer reads. The full
reception/gate component suite has38 passing cases. The existing cashier scope
CI now includes these paths/tests and retains its complete typecheck/build.
Actual reception-only App browser runs at1280/390 hold a profile response after
commit, close/reopen the context and recover via GET-only receipt lookup with
one write per edit. The parent customer card and current form match the server;
history loads30+tail and verifies actual before/after name and CCCD values.
Evidence: `profile-browser-j.json`, `profile-verified-browser-result.json` and PNGs
in the local v03-reception-profile evidence directory. Vite/synthetic browser
proof is not a production build, physical-device or final-schema qualification.

Additional real two-tab profile runs at1280/390 hold the first response after
commit, verify the shared Web Lock and pending journal, and reject a second
tab's locked recovery without issuing an RPC. Two stale writes return409; an
explicit edit after refreshing succeeds. Both customer cards reload the current
profile. Evidence: `profile-multitab-browser-result.json` / `profile-multitab-k.json`.
Three further native lock-wait cases use actual PostgreSQL member-row holders
and confirm `pg_blocking_pids` before revoking authority. Reception role removal
and deletion of the actual Auth session each prevent an already-waiting edit;
cashier club-role removal prevents an already-waiting profile read. Member and
audit fingerprints remain unchanged. Evidence: `profile-lockwait-l.json`.
The native module accepts the existing harness plus `withMemberLock(callback)`,
which supplies the real holder PID and an awaited release; it never substitutes
a delay or mocked session for the observed blocker.

Create-new-member workflow, portrait capture/storage, online registration arrival
and boss inbox remain open. This slice does not complete reception/V03 or the
full operating acceptance goal. Exact UI-source a7280542d CI verify47582326523
and tracker47582326251 passed, including the profile suite and full typecheck/build.
