# V03 customer shift handoff (CRITICAL draft)

The member lookup card now opens a customer-specific handoff panel. Staff can
create a note for a named receiving shift, mark its priority, claim it, release it
for another shift, and complete their own task. The server owns status, assignee,
revision and audit history. A shift label is descriptive; this feature does not
change attendance, published rosters, payroll or customer pricing.

## Dependencies and rollout

- Existing clubs, club_members, profiles, Auth sessions and cashier/owner roles.
- Exact reviewed pending member-card migration
  `20261206011500_member_card_issuance_v1.sql`, including its current-session and
  current-club actor helper. The new functions reuse that existing authority gate.
- New **unpromoted** `20261206021000_member_handoff_v1.sql`; no active catalog
  allowlist or migration history changed. Reserve/review the final version and
  qualify the actual final schema before promotion. Do not apply by filename.
- Four authenticated RPCs; both tables have RLS and no client DML grants.
- Revoke-only recovery SQL keeps notes/history. No drop/reset/backfill.
- Production requires approval for exact SQL/SHA and the frontend dependency.

## Verification and limits

`memberHandoff.native.mjs` exports `memberHandoffAcceptance` for the existing
owned local Auth/PostgREST/SDK harness. It requires a fresh disposable database,
real GoTrue actors `owner`, `cashier`, `foreign`, two clubs, an existing member,
SQL observer, and `rpc`/`proof` callbacks. Never run on a production account.
The current native builder and raw observations are retained at
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v03-member-handoff/`.
Red proof is missing RPC; current green proof includes races, idempotency,
receipt recovery, wrong customer/club, role/session revocation and audit history.
The reviewed local schema is not financial420/421 or hosted-privilege parity.

`memberHandoff.waitAuthority.native.mjs` adds three actual lock-wait cases.
The owned harness holds a member row, task row or request advisory lock, observes
the RPC backend in `pg_blocking_pids`, then revokes the role or deletes the actual
Auth session before releasing the lock. Create, claim and prior-receipt replay
must return403 with task/revision/event data unchanged. These are customer
handoff proofs; they do not qualify the separate PT421 salary authority package.

Focused UI tests cover read failures/scope, late responses, storage failure,
lost ACK with exact explicit retry, reload recovery and stale-revision rejection.
Requests are journaled in localStorage before sending and protected by a Web Lock
shared by the same actor/club/customer tabs. Opening another tab cannot overwrite
an unknown intent or resend while the original tab owns the lock. After the
originating tab closes, another tab can read the same server receipt without a
new write. Existing per-tab journals remain readable during this draft upgrade.
No automatic write retry occurs on mount. A null recovery read never proves the
original request cannot commit later, so only explicit same-request retry is
offered. A known server PT409 rejection may be cleared after refreshing state.

Real component/AuthProvider/native backend browser checks cover390px/1280px,
including lost ACK, tab closure/read-only recovery and cross-tab locking. This
does not establish full Cashier/App navigation or hosted privilege parity.
Open acceptance: final-schema/native integration; production release and served
revision; long lists beyond the explicitly indicated first100. Clearing browser storage or changing devices can still
lose an unacknowledged client journal. Boss inbox,
photo/CCCD editing and the overall reception workflow retain their separate
acceptance criteria. This package does not claim full V03 completion.
